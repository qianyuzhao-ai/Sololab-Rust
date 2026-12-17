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
    if UserDefaults.standard.bool(forKey: "dictationHotkey") { voice.enable(true) }
}

@_cdecl("voice_action")
func action(_ action: UnsafePointer<CChar>, _ identifier: UnsafePointer<CChar>) -> Int32 {
    let id = String(cString: identifier)
    switch String(cString: action) {
    case "configure": voice.configure()
    case "openPermissions":
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"),
              NSWorkspace.shared.open(url) else { return -3 }
    case "enable":
        if !AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary) { return -1 }
        voice.enable(true)
        if voice.hotkey == nil { return -2 }
    case "disable": voice.enable(false)
    case "reset":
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

private struct Target {
    let pid: pid_t
    let field: AXUIElement
    init?() {
        guard !IsSecureEventInputEnabled(), let app = NSWorkspace.shared.frontmostApplication,
              let item = attribute(AXUIElementCreateApplication(app.processIdentifier), kAXFocusedUIElementAttribute),
              CFGetTypeID(item) == AXUIElementGetTypeID() else { return nil }
        pid = app.processIdentifier
        field = item as! AXUIElement
        guard attribute(field, kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole else { return nil }
    }

    func insert(_ text: String) -> Bool {
        guard let current = Target(), current.pid == pid, CFEqual(current.field, field) else { return false }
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

    func enable(_ enabled: Bool) {
        if let hotkey { UnregisterEventHotKey(hotkey); self.hotkey = nil }
        if enabled {
            RegisterEventHotKey(UInt32(kVK_ANSI_D), UInt32(controlKey | optionKey),
                EventHotKeyID(signature: Self.signature, id: 1), GetApplicationEventTarget(), 0, &hotkey)
        } else if target != nil { finish("cancel", "") }
        UserDefaults.standard.set(hotkey != nil, forKey: "dictationHotkey")
    }

    func toggle() {
        if let stream { stream.stop(); return }
        guard AXIsProcessTrusted(), let target = Target() else {
            show("请检查辅助功能权限，并聚焦普通输入框", brief: true); return
        }
        start("", target)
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
        RegisterEventHotKey(UInt32(kVK_Escape), 0, EventHotKeyID(signature: Self.signature, id: 2),
                            GetApplicationEventTarget(), 0, &escape)
        session.update = { [weak session] phase, text in
            guard let session, self.stream === session else { return }
            switch phase {
            case "recording", "transcribing":
                if destination == nil && text.isEmpty { self.callback?(id, phase, "") }
                self.show(phase == "transcribing" ? "正在转写…" :
                    (text.isEmpty ? "●  正在听写     Esc 取消" : "●  " + text))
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
