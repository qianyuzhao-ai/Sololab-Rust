// Run from src-tauri with swiftc macos/Theme*.swift macos/NotchChrome.swift voice/*.swift voice/tests/RouteTest.swift -o /tmp/solo-route && /tmp/solo-route
@_cdecl("sololab_hide_usage_panel")
func sololabHideUsagePanelStub() {}

@main struct RouteTest {
    static func main() {
        var prompts = 0
        func denied() -> Bool { prompts += 1; return false }
        let local = DictationRoute.resolve(ownApp: true, secure: false, allowed: denied())
        precondition(local == .composer && prompts == 0)
        // Secure input never blocks dictation; it routes to clipboard-only delivery.
        let password = DictationRoute.resolve(ownApp: false, secure: true, allowed: denied())
        precondition(password == .external(canInsert: false) && prompts == 0)
        // Missing Accessibility consent also allows recording with clipboard fallback.
        let unauthorized = DictationRoute.resolve(ownApp: false, secure: false, allowed: denied())
        precondition(unauthorized == .external(canInsert: false) && prompts == 1)
        precondition(DictationRoute.resolve(ownApp: false, secure: false, allowed: true) == .external(canInsert: true))
        print("Dictation routing passed")
    }
}
