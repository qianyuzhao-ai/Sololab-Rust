// Run from src-tauri with swiftc voice/*.swift voice/tests/RouteTest.swift -o /tmp/solo-route && /tmp/solo-route
@main struct RouteTest {
    static func main() {
        var prompts = 0
        func denied() -> Bool { prompts += 1; return false }
        let local = DictationRoute.resolve(ownApp: true, secure: false, allowed: denied())
        precondition(local == .composer && prompts == 0)
        let password = DictationRoute.resolve(ownApp: false, secure: true, allowed: denied())
        guard case .blocked = password else { fatalError("Secure input must not start dictation") }
        precondition(prompts == 0)
        let unauthorized = DictationRoute.resolve(ownApp: false, secure: false, allowed: denied())
        guard case .blocked = unauthorized else { fatalError("External target requires consent") }
        precondition(prompts == 1 && password != unauthorized)
        precondition(DictationRoute.resolve(ownApp: false, secure: false, allowed: true) == .external)
        print("Dictation routing passed")
    }
}
