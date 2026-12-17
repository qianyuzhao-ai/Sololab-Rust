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

@_cdecl("voice_action")
func action(_ action: UnsafePointer<CChar>, _ identifier: UnsafePointer<CChar>) -> Int32 {
    let id = String(cString: identifier)
    switch String(cString: action) {
    case "bindings": return voice.bindings(id)
    case "recordShortcut": voice.recordingShortcut = id == "on"
    case "configure": voice.configure()
    case "openPermissions":
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"),
              NSWorkspace.shared.open(url) else { return -3 }
    case "enable":
        voice.enable(true)
        if voice.hotkey == nil { return -2 }
    case "focusComposer": voice.show("请先点击 SoloLab 的聊天输入框", brief: true)
    case "disable": voice.enable(false)
    case "reset":
        voice.recordingShortcut = false
        if voice.stream?.id.isEmpty == false { voice.finish("cancel", "") }
    case "start": voice.start(id, nil)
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

// A registered Carbon shortcut needs no Accessibility grant. Only the
// external write path should prompt, and only for the foreground application.
private func hasAccess(to app: NSRunningApplication) -> Bool {
    var options: [String: Any] = ["AXTrustedCheckOptionPrompt": true]
    #if compiler(>=6.4)
    if #available(macOS 27.3, *), let bundle = app.bundleIdentifier {
        options[kAXTrustedCheckOptionTargetBundleIdentifier as String] = bundle
    }
    #endif
    return AXIsProcessTrustedWithOptions(options as CFDictionary)
}

enum DictationRoute: Equatable {
    case composer, external, blocked(String)

    static func resolve(ownApp: Bool, secure: Bool, allowed: @autoclosure () -> Bool) -> Self {
        if ownApp { return .composer }
        if secure { return .blocked("安全输入已开启，请先退出密码输入框") }
        if !allowed() { return .blocked("未获当前应用授权，请在系统设置中重新添加 SoloLab") }
        return .external
    }
}

private enum FocusError: String, Error {
    case denied = "无法访问当前应用，请在系统设置中检查 SoloLab 授权"
    case missing = "未找到输入焦点，请点击目标输入框后重试"
    case password = "密码输入框不支持听写"
    case unavailable = "当前应用未响应，请重新聚焦输入框后重试"
}

private struct Target {
    let pid: pid_t
    let field: AXUIElement

    init(_ app: NSRunningApplication) throws {
        pid = app.processIdentifier
        var item: CFTypeRef?
        let status = AXUIElementCopyAttributeValue(AXUIElementCreateApplication(pid),
                                                   kAXFocusedUIElementAttribute as CFString, &item)
        if status == .apiDisabled { throw FocusError.denied }
        if status == .cannotComplete { throw FocusError.unavailable }
        guard status == .success, let item, CFGetTypeID(item) == AXUIElementGetTypeID()
        else { throw FocusError.missing }
        field = item as! AXUIElement
        if attribute(field, kAXSubroleAttribute) as? String == kAXSecureTextFieldSubrole {
            throw FocusError.password
        }
    }

    func insert(_ text: String) -> Bool {
        guard !IsSecureEventInputEnabled(), let app = NSWorkspace.shared.frontmostApplication,
              app.processIdentifier == pid, let current = try? Target(app),
              CFEqual(current.field, field) else { return false }
        if AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString, text as CFString) == .success {
            return true
        }
        // Some web editors expose a focus target but no writable AXSelectedText.
        // Post Unicode only to the original app, without replacing the clipboard.
        guard let role = attribute(field, kAXRoleAttribute) as? String,
              [kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole].contains(role) else { return false }
        var units = [UniChar]()
        func flush() {
            guard !units.isEmpty else { return }
            for down in [true, false] {
                let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
                event?.flags = []
                event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
                event?.postToPid(pid)
            }
            units.removeAll()
        }
        for scalar in text.unicodeScalars {
            if units.count + scalar.utf16.count > 20 { flush() }
            units.append(contentsOf: scalar.utf16)
        }
        flush()
        return true
    }
}

// USB physical key names from KeyboardEvent.code mapped to macOS virtual keys.
private struct HotKey: Equatable {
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

    func register(_ id: UInt32) -> EventHotKeyRef? {
        var ref: EventHotKeyRef?
        RegisterEventHotKey(code, modifiers, EventHotKeyID(signature: Voice.signature, id: id),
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
    private var target: Target?
    private var hide: DispatchWorkItem?
    private var configuring = false
    private let label = NSTextField(labelWithString: "")
    private lazy var panel: NSPanel = {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 420, height: 52),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.ignoresMouseEvents = true
        let view = NSVisualEffectView(frame: panel.contentView!.bounds)
        view.state = .active
        view.material = .hudWindow
        view.wantsLayer = true
        view.layer?.cornerRadius = 18
        view.layer?.masksToBounds = true
        label.frame = NSRect(x: 16, y: 16, width: 388, height: 20)
        label.alignment = .center
        label.font = .systemFont(ofSize: 14, weight: .medium)
        label.lineBreakMode = .byTruncatingHead
        view.addSubview(label)
        panel.contentView = view
        return panel
    }()

    func show(_ text: String, brief: Bool = false) {
        hide?.cancel()
        label.stringValue = text
        if let rect = (NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main)?.visibleFrame {
            panel.setFrameOrigin(NSPoint(x: rect.midX - 210, y: rect.minY + 56))
        }
        panel.orderFrontRegardless()
        if brief {
            let work = DispatchWorkItem { self.panel.orderOut(nil) }
            hide = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: work)
        }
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
        guard Key.save(delete ? "" : value) else { show("钥匙串更新失败", brief: true); return }
        UserDefaults.standard.set(!delete, forKey: "dictationConfigured")
        if delete { enable(false) }
    }

    var recordingShortcut = false
    private var trigger = HotKey("Control+Alt+KeyD")!
    private var cancelKey = HotKey("Escape")!
    private var cancelHint = "Esc"

    func bindings(_ json: String) -> Int32 {
        guard stream == nil else { return -4 }
        guard let data = try? JSONDecoder().decode([String: String].self, from: Data(json.utf8)),
              let next = HotKey(data["toggle"] ?? ""), let cancel = HotKey(data["cancel"] ?? ""),
              next != cancel else { return -2 }
        // Register before releasing the previous shortcut so conflicts are reversible.
        if UserDefaults.standard.bool(forKey: "dictationHotkey"), next != trigger || hotkey == nil {
            guard let replacement = next.register(1) else {
                if hotkey == nil {
                    // Preserve the saved choice on startup, even if another app
                    // claimed it while SoloLab was closed.
                    trigger = next
                    cancelKey = cancel
                    cancelHint = data["hint"] ?? ""
                    UserDefaults.standard.set(false, forKey: "dictationHotkey")
                    show("听写快捷键被占用，请在设置中更换", brief: true)
                }
                return -2
            }
            if let hotkey { UnregisterEventHotKey(hotkey) }
            hotkey = replacement
        }
        trigger = next
        cancelKey = cancel
        cancelHint = data["hint"] ?? ""
        return 0
    }

    func enable(_ enabled: Bool) {
        if enabled {
            if hotkey == nil { hotkey = trigger.register(1) }
        } else {
            if let hotkey { UnregisterEventHotKey(hotkey); self.hotkey = nil }
            if target != nil { finish("cancel", "") }
        }
        UserDefaults.standard.set(hotkey != nil, forKey: "dictationHotkey")
    }

    func toggle() {
        if recordingShortcut {
            callback?("", "shortcut", "")
            return
        }
        if let stream { stream.stop(); return }
        guard !configuring, let app = NSWorkspace.shared.frontmostApplication else { return }
        switch DictationRoute.resolve(ownApp: app.processIdentifier == getpid(),
                                      secure: IsSecureEventInputEnabled(), allowed: hasAccess(to: app)) {
        case .composer:
            callback?("", "composerShortcut", "")
        case .blocked(let message):
            show(message, brief: true)
        case .external:
            do { start("", try Target(app)) }
            catch { show((error as? FocusError ?? .missing).rawValue, brief: true) }
        }
    }

    func start(_ id: String, _ destination: Target?) {
        guard stream == nil, !configuring else {
            callback?(id, "error", "已有听写会话"); return
        }
        guard let key = Key.load() else {
            let message = "请在 SoloLab 设置 → 语音输入中配置 Gemini 密钥"
            if destination == nil { callback?(id, "error", message) } else { show(message, brief: true) }
            return
        }
        target = destination
        let session = Stream(id: id, key: key)
        stream = session
        escape = cancelKey.register(2)
        if escape == nil && destination != nil {
            finish("error", "取消听写快捷键被占用，请在设置中更换")
            return
        }
        session.update = { [weak session] phase, text in
            guard let session, self.stream === session else { return }
            switch phase {
            case "recording", "transcribing":
                if destination == nil && text.isEmpty { self.callback?(id, phase, "") }
                let hint = self.escape == nil ? "" : "     \(self.cancelHint) 取消"
                self.show(phase == "transcribing" ? "正在转写…" :
                    (text.isEmpty ? "●  正在听写" + hint : "●  " + text))
            default: self.finish(phase, text)
            }
        }
        show("正在启动麦克风…")
        session.start()
    }

    func finish(_ phase: String, _ text: String) {
        guard let session = stream else { return }
        let destination = target
        target = nil
        stream = nil
        session.close()
        if let escape { UnregisterEventHotKey(escape); self.escape = nil }
        panel.orderOut(nil)
        if let destination {
            if phase == "error" { show(text, brief: true) }
            if phase == "final" && !destination.insert(text) {
                let alert = NSAlert()
                alert.messageText = "输入焦点已改变或不支持写入"
                alert.informativeText = text
                alert.addButton(withTitle: "复制文字")
                alert.addButton(withTitle: "放弃")
                if alert.runModal() == .alertFirstButtonReturn {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(text, forType: .string)
                }
            }
        } else { callback?(session.id, phase, text) }
    }
}
