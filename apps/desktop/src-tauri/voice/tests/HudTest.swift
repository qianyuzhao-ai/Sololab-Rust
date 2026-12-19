// Run from src-tauri in a macOS desktop session:
// d=$(mktemp -d) && cp voice/VoiceOrb.png "$d/"
// swiftc macos/Theme*.swift macos/NotchChrome.swift voice/*.swift voice/tests/HudTest.swift -o "$d/solo-hud" && "$d/solo-hud"
import AppKit

@_cdecl("sololab_hide_usage_panel")
func sololabHideUsagePanelStub() {}

@main struct HudTest {
    static func main() {
        let app = NSApplication.shared
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        var stops = 0
        var cancels = 0
        let hud = VoiceHud(onStop: { stops += 1 }, onCancel: { cancels += 1 }, pasteboard: board)
        hud.show(.recording(text: "", toggleHint: "⌃ ⌥ D", cancelHint: "Esc"))
        let panel = app.windows.first { $0.contentView is NotchSurfaceView && $0.isVisible }!
        let frame = panel.frame
        let views = panel.contentView!.subviews.flatMap(\.subviews)
        let orb = views.compactMap { $0 as? VoiceOrbView }.first!
        let sphere = orb.layer!.sublayers!.first!
        precondition(sphere.contents != nil && sphere.masksToBounds)
        precondition(sphere.cornerRadius > 0 && sphere.cornerRadius * 2 == sphere.bounds.width)
        precondition(sphere.contentsRect.width < 1 && sphere.contentsRect.midX == 0.5)
        let scroll = views.compactMap { $0 as? NSScrollView }.first!
        let body = scroll.documentView as! NSTextView
        func button(_ title: String) -> NSButton {
            let button = views.compactMap { $0 as? NSButton }.first { $0.title.hasPrefix(title) && !$0.isHidden }!
            precondition(button.frame.minY < scroll.frame.minY && button.frame.maxY <= scroll.frame.minY)
            return button
        }
        precondition(body.string.contains("⌃ ⌥ D"))
        precondition(button("退出").attributedTitle.string.contains("Esc"))
        let text = String(repeating: "测试长文本。", count: 60) + "最后一行"
        hud.show(.recording(text: text, toggleHint: "⌃ ⌥ D", cancelHint: "Esc"))
        precondition(body.string == text && body.frame.height > scroll.contentSize.height)
        let stop = button("结束录制")
        let point = stop.convert(NSPoint(x: stop.bounds.midX, y: stop.bounds.midY), to: nil)
        precondition(panel.contentView!.hitTest(point) === stop)
        precondition(scroll.documentVisibleRect.minY > 0)
        stop.performClick(nil)
        precondition(stops == 1 && cancels == 0 && !panel.isKeyWindow)
        hud.show(.transcribing)
        precondition(body.string == text)
        hud.show(.result(text: text, delivery: .inserted))
        precondition(scroll.documentVisibleRect.minY == 0)
        precondition(panel.frame == frame && board.string(forType: .string) == nil)
        button("复制").performClick(nil)
        precondition(board.string(forType: .string) == text)
        button("退出").performClick(nil)
        precondition(!hud.isVisible && cancels == 0)
        hud.show(.recording(text: "", toggleHint: "⇧ ⌘ Space", cancelHint: ""))
        precondition(button("退出").attributedTitle.string == "退出")
        button("退出").performClick(nil)
        precondition(cancels == 1 && stops == 1)
        hud.hide()
        print("Voice HUD actions and transcript passed")
    }
}
