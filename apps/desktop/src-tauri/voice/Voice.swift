import AppKit
import Carbon
import Security

private typealias Callback = @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void
private let voice = Voice()

@_cdecl("voice_install")
func install(_ callback: @escaping @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void) {
    voice.callback = callback
    InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
        var key = EventHotKeyID()
        guard let event, GetEventParameter(event, EventParamName(kEventParamDirectObject),
            EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &key) == noErr,
            key.signature == Voice.signature else { return OSStatus(eventNotHandledErr) }
        if key.id == 1 { voice.toggle() } else { voice.finish("cancel", "") }
        return noErr
    }, 1, [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))], nil, nil)
}

@_cdecl("sololab_voice_is_active")
func sololabVoiceIsActive() -> Bool {
    voice.isActive
}

@_cdecl("voice_action")
func action(_ action: UnsafePointer<CChar>, _ identifier: UnsafePointer<CChar>) -> Int32 {
    let id = String(cString: identifier)
    switch String(cString: action) {
    case "preferences":
        guard let preferences = try? JSONDecoder().decode(VoicePreferences.self, from: Data(id.utf8)),
              preferences.vocabulary.count <= 1000 else { return -5 }
        voice.preferences = preferences
    case "bindings": return voice.bindings(id)
    case "recordShortcut": voice.recordingShortcut = id == "on"
    case "configure": voice.configure()
    case "openPermissions":
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"),
              NSWorkspace.shared.open(url) else { return -3 }
    case "enable":
        voice.enable(true)
        if voice.hotkey == nil { return -2 }
    case "disable": voice.enable(false)
    case "reset":
        voice.recordingShortcut = false
        if voice.stream?.id.isEmpty == false { voice.finish("cancel", "") }
    case "start": voice.start(id, showHud: false)
    case "deliveryPending": return voice.isPending(id) ? 1 : 0
    case "inserted": voice.completeDelivery(id, inserted: true)
    case "copyFallback": voice.completeDelivery(id, inserted: false)
    case "stop": if voice.stream?.id == id { voice.stream?.stop() }
    case "cancel": if voice.stream?.id == id { voice.finish("cancel", "") }
    default: break
    }
    return (voice.hotkey == nil ? 0 : 1) | (UserDefaults.standard.bool(forKey: "dictationConfigured") ? 2 : 0)
}

// Only SoloLab's dedicated, user-entered Gemini key is accessed.
private enum Key {
    static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.sololab.app.dictation",
        kSecAttrAccount as String: "Gemini API"
    ]

    static func save(_ value: String) -> Bool {
        if value.isEmpty {
            let status = SecItemDelete(query as CFDictionary)
            return status == errSecSuccess || status == errSecItemNotFound
        }
        let data = [kSecValueData as String: Data(value.utf8)]
        let result = SecItemUpdate(query as CFDictionary, data as CFDictionary)
        if result == errSecItemNotFound {
            return SecItemAdd(query.merging(data) { _, new in new } as CFDictionary, nil) == errSecSuccess
        }
        return result == errSecSuccess
    }

    static func load() -> String? {
        var request = query
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let bytes = item as? Data else { return nil }
        return String(data: bytes, encoding: .utf8)
    }
}

private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
    return result
}

// Silent check: never stall dictation with a modal prompt. When Accessibility
// permission is granted, we attempt direct insertion; otherwise dictation still
// proceeds and falls back cleanly to the clipboard + top notch HUD.
private func hasAccess(to app: NSRunningApplication) -> Bool {
    var options: [String: Any] = ["AXTrustedCheckOptionPrompt": false]
    #if compiler(>=6.4)
    if #available(macOS 27.3, *), let bundle = app.bundleIdentifier {
        options[kAXTrustedCheckOptionTargetBundleIdentifier as String] = bundle
    }
    #endif
    return AXIsProcessTrustedWithOptions(options as CFDictionary)
}

// Resolve only after transcription. A missing or protected focus never
// prevents a global shortcut from starting a recording.
enum DictationRoute: Equatable {
    case editor, external, clipboard

    static func resolve(pid: pid_t?, secure: Bool, allowed: @autoclosure () -> Bool) -> Self {
        guard let pid, !secure else { return .clipboard }
        if pid == getpid() { return .editor }
        return allowed() ? .external : .clipboard
    }
}

func copyTranscript(_ text: String, to pasteboard: NSPasteboard = .general) -> Bool {
    pasteboard.clearContents()
    return pasteboard.setString(text, forType: .string)
}

private func elementPid(_ element: AXUIElement) -> pid_t? {
    var pid: pid_t = 0
    return AXUIElementGetPid(element, &pid) == .success ? pid : nil
}

private func axElement(_ ref: CFTypeRef?) -> AXUIElement? {
    guard let ref, CFGetTypeID(ref) == AXUIElementGetTypeID() else { return nil }
    return (ref as! AXUIElement)
}

private func insertIntoFocusedField(_ text: String, app: NSRunningApplication) -> Bool {
    let pid = app.processIdentifier
    let application = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(application, 0.25)
    var focused = axElement(attribute(application, kAXFocusedUIElementAttribute))
    if focused == nil {
        let system = AXUIElementCreateSystemWide()
        focused = axElement(attribute(system, kAXFocusedUIElementAttribute))
    }
    guard let field = focused, elementPid(field) == pid,
          attribute(field, kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
          !IsSecureEventInputEnabled(), NSWorkspace.shared.frontmostApplication?.processIdentifier == pid
    else { return false }

    // Only a successful selection replacement confirms insertion. Sending
    // synthetic keys to an opaque app/window could silently lose the text.
    return AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString,
                                        text as CFString) == .success
}

// USB physical key names from KeyboardEvent.code mapped to macOS virtual keys.
struct HotKey: Equatable {
    let code: UInt32
    let modifiers: UInt32
    static let codes: [String: UInt32] = [
        "KeyA": 0, "KeyS": 1, "KeyD": 2, "KeyF": 3, "KeyH": 4, "KeyG": 5,
        "KeyZ": 6, "KeyX": 7, "KeyC": 8, "KeyV": 9, "KeyB": 11, "KeyQ": 12,
        "KeyW": 13, "KeyE": 14, "KeyR": 15, "KeyY": 16, "KeyT": 17,
        "Digit1": 18, "Digit2": 19, "Digit3": 20, "Digit4": 21, "Digit6": 22,
        "Digit5": 23, "Equal": 24, "Digit9": 25, "Digit7": 26, "Minus": 27,
        "Digit8": 28, "Digit0": 29, "BracketRight": 30, "KeyO": 31, "KeyU": 32,
        "BracketLeft": 33, "KeyI": 34, "KeyP": 35, "Enter": 36, "KeyL": 37,
        "KeyJ": 38, "Quote": 39, "KeyK": 40, "Semicolon": 41, "Backslash": 42,
        "Comma": 43, "Slash": 44, "KeyN": 45, "KeyM": 46, "Period": 47,
        "Tab": 48, "Space": 49, "Backquote": 50, "Backspace": 51, "Escape": 53,
        "F17": 64, "F18": 79, "F19": 80, "F20": 90, "F5": 96, "F6": 97,
        "F7": 98, "F3": 99, "F8": 100, "F9": 101, "F11": 103, "F13": 105,
        "F16": 106, "F14": 107, "F10": 109, "F12": 111, "F15": 113, "Home": 115,
        "PageUp": 116, "Delete": 117, "F4": 118, "End": 119, "F2": 120,
        "PageDown": 121, "F1": 122, "ArrowLeft": 123, "ArrowRight": 124,
        "ArrowDown": 125, "ArrowUp": 126
    ]

    init?(_ combo: String) {
        var parts = combo.components(separatedBy: "+")
        guard let key = parts.popLast(), let code = Self.codes[key] else { return nil }
        var mask = 0
        for part in parts {
            switch part {
            case "Control": mask |= controlKey
            case "Alt": mask |= optionKey
            case "Shift": mask |= shiftKey
            case "Meta": mask |= cmdKey
            default: return nil
            }
        }
        self.code = code
        modifiers = UInt32(mask)
    }

    func register(_ id: UInt32, signature: OSType = Voice.signature) -> EventHotKeyRef? {
        var ref: EventHotKeyRef?
        RegisterEventHotKey(code, modifiers, EventHotKeyID(signature: signature, id: id),
                            GetApplicationEventTarget(), 0, &ref)
        return ref
    }
}

private final class Voice: NSObject {
    static let signature: OSType = 0x534F4C56
    var callback: Callback?
    var hotkey: EventHotKeyRef?
    private var escape: EventHotKeyRef?
    var stream: Stream?
    private var pendingDelivery: (id: String, text: String)?
    private var showHud = false
    private var configuring = false
    private lazy var hud: VoiceHud = VoiceHud(
        onStop: { [weak self] in self?.stream?.stop() },
        onCancel: { [weak self] in
            guard let self else { return }
            if self.stream != nil {
                self.finish("cancel", "")
            } else {
                // Transcription has finished and the editor is acknowledging delivery.
                self.pendingDelivery = nil
                self.hud.hide()
            }
        }
    )

    var isActive: Bool { stream != nil || hud.isVisible }

    func showError(_ text: String, brief: Bool = false) {
        hud.show(.error(message: text), brief: brief)
    }

    func showWarning(_ text: String, brief: Bool = false) {
        hud.show(.warning(message: text), brief: brief)
    }

    private func isWarningMessage(_ text: String) -> Bool {
        text.contains("授权") || text.contains("密码") || text.contains("焦点") || text.contains("没有识别到") || text.contains("点击")
    }

    func configure() {
        guard stream == nil, !configuring else { return }
        configuring = true
        defer { configuring = false }
        let alert = NSAlert()
        alert.messageText = "配置 Gemini API Key"
        alert.informativeText = "输入 Google AI Studio 密钥，仅保存到此 Mac 的登录钥匙串。"
        let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 330, height: 24))
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        alert.addButton(withTitle: "保存")
        alert.addButton(withTitle: "取消")
        if UserDefaults.standard.bool(forKey: "dictationConfigured") {
            alert.addButton(withTitle: "删除密钥").hasDestructiveAction = true
        }
        let response = alert.runModal()
        let value = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let delete = response == .alertThirdButtonReturn
        guard delete || (response == .alertFirstButtonReturn && !value.isEmpty) else { return }
        guard Key.save(delete ? "" : value) else { showError("钥匙串更新失败", brief: true); return }
        UserDefaults.standard.set(!delete, forKey: "dictationConfigured")
        if delete { enable(false) }
    }

    var preferences = VoicePreferences()
    var recordingShortcut = false
    private var trigger = HotKey("Control+Alt+KeyD")!
    private var cancelKey = HotKey("Escape")!
    private var toggleHint = "⌃ ⌥ D"
    private var cancelHint = "Esc"

    func bindings(_ json: String) -> Int32 {
        guard stream == nil else { return -4 }
        guard let data = try? JSONDecoder().decode([String: String].self, from: Data(json.utf8)),
              let next = HotKey(data["toggle"] ?? ""), let cancel = HotKey(data["cancel"] ?? ""),
              next != cancel else { return -2 }
        func applyBindings() {
            trigger = next
            cancelKey = cancel
            toggleHint = data["toggleHint"] ?? data["toggle"] ?? ""
            cancelHint = data["hint"] ?? ""
        }
        // Register before releasing the previous shortcut so conflicts are reversible.
        if UserDefaults.standard.bool(forKey: "dictationHotkey"), next != trigger || hotkey == nil {
            guard let replacement = next.register(1) else {
                if hotkey == nil {
                    // Preserve the saved choice on startup, even if another app
                    // claimed it while SoloLab was closed.
                    applyBindings()
                    UserDefaults.standard.set(false, forKey: "dictationHotkey")
                    showWarning("听写快捷键被占用，请在设置中更换", brief: true)
                }
                return -2
            }
            if let hotkey { UnregisterEventHotKey(hotkey) }
            hotkey = replacement
        }
        applyBindings()
        return 0
    }

    func enable(_ enabled: Bool) {
        if enabled {
            if hotkey == nil { hotkey = trigger.register(1) }
        } else {
            if let hotkey { UnregisterEventHotKey(hotkey); self.hotkey = nil }
            if showHud { finish("cancel", "") }
        }
        UserDefaults.standard.set(hotkey != nil, forKey: "dictationHotkey")
    }

    func toggle() {
        if recordingShortcut {
            callback?("", "shortcut", "")
            return
        }
        if let stream { stream.stop(); return }
        guard !configuring else { return }
        start("", showHud: true)
    }

    func start(_ id: String, showHud: Bool) {
        guard stream == nil, !configuring else {
            if showHud { showWarning("已有听写会话", brief: true) }
            callback?(id, "error", "已有听写会话")
            return
        }
        if let pending = pendingDelivery { completeDelivery(pending.id, inserted: false) }
        guard let key = Key.load() else {
            let message = "请在 SoloLab 设置 → 语音输入中配置 Gemini 密钥"
            if showHud { showWarning(message, brief: true) }
            if !showHud { callback?(id, "error", message) }
            return
        }
        self.showHud = showHud
        let session = Stream(id: id, key: key, preferences: preferences)
        stream = session
        escape = cancelKey.register(2)
        session.onLevel = { [weak self, weak session] level in
            guard let self, let session, self.stream === session else { return }
            if self.showHud {
                self.hud.setLevel(level)
            } else {
                self.callback?(id, "level", String(format: "%.3f", level))
            }
        }
        session.update = { [weak self, weak session] phase, text in
            guard let self, let session, self.stream === session else { return }
            switch phase {
            case "recording", "transcribing":
                if self.showHud {
                    let hint = self.escape == nil ? "" : self.cancelHint
                    if phase == "transcribing" {
                        self.hud.show(.transcribing)
                    } else {
                        self.hud.show(.recording(text: text, toggleHint: self.toggleHint, cancelHint: hint))
                    }
                } else {
                    self.callback?(id, phase, text)
                }
            default: self.finish(phase, text)
            }
        }
        if showHud {
            hud.show(.waking)
        } else {
            callback?(id, "starting", "")
        }
        session.start()
    }

    private func deliver(_ text: String) {
        let app = NSWorkspace.shared.frontmostApplication
        switch DictationRoute.resolve(pid: app?.processIdentifier, secure: IsSecureEventInputEnabled(),
                                      allowed: app.map(hasAccess(to:)) ?? false) {
        case .editor:
            // The webview may be reloading or suspended. Keep the native
            // transcript until it confirms insertion or the deadline expires.
            let id = UUID().uuidString
            pendingDelivery = (id, text)
            callback?(id, "insertTranscript", text)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                self?.completeDelivery(id, inserted: false)
            }
        case .external:
            if let app, insertIntoFocusedField(text, app: app) {
                hud.show(.result(text: text, delivery: .inserted))
            } else {
                promptCopyFallback(text)
            }
        case .clipboard:
            promptCopyFallback(text)
        }
    }

    func isPending(_ id: String) -> Bool {
        pendingDelivery?.id == id && NSApp.isActive && !IsSecureEventInputEnabled()
    }

    func completeDelivery(_ id: String, inserted: Bool) {
        guard let pending = pendingDelivery, pending.id == id else { return }
        pendingDelivery = nil
        if inserted {
            hud.show(.result(text: pending.text, delivery: .inserted))
        } else {
            promptCopyFallback(pending.text)
        }
    }

    private func promptCopyFallback(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            hud.hide()
            return
        }
        hud.show(.result(text: trimmed, delivery: copyTranscript(trimmed) ? .copied : .manual))
    }

    func finish(_ phase: String, _ text: String) {
        guard let session = stream else { return }
        let usedHud = showHud
        showHud = false
        stream = nil
        session.close()
        if let escape { UnregisterEventHotKey(escape); self.escape = nil }

        if !usedHud {
            callback?(session.id, phase, text)
            return
        }
        if phase == "final" {
            deliver(text)
            return
        }

        if phase == "error" {
            if isWarningMessage(text) {
                showWarning(text, brief: true)
            } else {
                showError(text, brief: true)
            }
        } else {
            hud.hide()
        }
    }
}
