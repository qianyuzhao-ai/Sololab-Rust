// Run from src-tauri with swiftc macos/Theme*.swift macos/NotchChrome.swift voice/*.swift voice/tests/RouteTest.swift -o /tmp/solo-route && /tmp/solo-route
import AppKit

@_cdecl("sololab_hide_usage_panel")
func sololabHideUsagePanelStub() {}

@main struct RouteTest {
    static func main() {
        var checks = 0
        func denied() -> Bool { checks += 1; return false }
        let external = getpid() + 1
        precondition(DictationRoute.resolve(pid: nil, secure: false, allowed: denied()) == .clipboard)
        precondition(DictationRoute.resolve(pid: getpid(), secure: false, allowed: denied()) == .editor)
        for pid in [getpid(), external] {
            precondition(DictationRoute.resolve(pid: pid, secure: true, allowed: denied()) == .clipboard)
        }
        precondition(checks == 0)
        precondition(DictationRoute.resolve(pid: external, secure: false, allowed: denied()) == .clipboard)
        precondition(checks == 1)
        precondition(DictationRoute.resolve(pid: external, secure: false, allowed: true) == .external)
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        let transcript = String(repeating: "完整转写 🎙️\n", count: 100)
        precondition(copyTranscript(transcript, to: board))
        precondition(board.string(forType: .string) == transcript)
        print("Dictation routing and clipboard passed")
    }
}
