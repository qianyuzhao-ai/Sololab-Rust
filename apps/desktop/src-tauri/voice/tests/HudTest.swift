// Run from src-tauri in a macOS desktop session:
// d=$(mktemp -d) && cp voice/VoiceOrb.png "$d/"
// swiftc macos/Theme*.swift macos/NotchChrome.swift voice/*.swift voice/tests/HudTest.swift -o "$d/solo-hud" && "$d/solo-hud"
import AppKit
import Metal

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
        let mask = panel.contentView!.layer!.mask as! CAShapeLayer
        let reveal = mask.animation(forKey: "reveal") as? CAKeyframeAnimation
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            precondition(reveal == nil)
        } else {
            let frames = (reveal!.values as! [CGPath]).map(\.boundingBoxOfPath)
            let end = frames.last!
            precondition(end.width == 460 && end.maxY == frame.height)
            precondition(frames.contains { $0.height > end.height && $0.width > end.width })
            precondition(frames.allSatisfy { $0.minY >= 0 && $0.minX >= 0 })
        }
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
        let stopFrame = button("结束录制").frame
        precondition(stopFrame.height >= 40 && button("退出").frame.height >= 40)
        precondition(stopFrame.maxX < button("退出").frame.minX)
        precondition(orb.frame.maxX < scroll.frame.minX)
        let text = String(repeating: "测试长文本。", count: 60) + "最后一行"
        hud.show(.recording(text: text, toggleHint: "⌃ ⌥ D", cancelHint: "Esc"))
        precondition(body.string == text && body.frame.height > scroll.contentSize.height)
        let stop = button("结束录制")
        precondition(stop.frame == stopFrame)
        let point = stop.convert(NSPoint(x: stop.bounds.midX, y: stop.bounds.midY), to: nil)
        precondition(panel.contentView!.hitTest(point) === stop)
        precondition(scroll.documentVisibleRect.minY > 0)
        stop.performClick(nil)
        precondition(stops == 1 && cancels == 0 && !panel.isKeyWindow)
        hud.show(.transcribing)
        precondition(body.string == text)
        // The orb itself breathes during transcription, with no sibling spinner.
        precondition(orb.layer!.sublayers?.count == 1)
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let wave = sphere.sublayers?.compactMap { $0 as? CAMetalLayer }.first
        if MTLCreateSystemDefaultDevice() != nil {
            precondition(wave != nil, "The voice orb shader must compile on Metal devices")
        }
        var scales: [CGFloat] = []
        for _ in 0..<12 {
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
            scales.append(sphere.transform.m11)
            precondition(sphere.transform.m11 == sphere.transform.m22)
        }
        if let wave { precondition(wave.isHidden == reduced) }
        if reduced {
            precondition(scales.allSatisfy { $0 == 1 })
        } else {
            precondition(scales.max()! - scales.min()! > 0.01)
        }
        hud.show(.result(text: text, delivery: .inserted))
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.65))
        precondition(CATransform3DIsIdentity(sphere.transform))
        precondition(wave?.isHidden != false)
        precondition(scroll.documentVisibleRect.minY == 0)
        precondition(panel.frame == frame && board.string(forType: .string) == nil)
        button("复制").performClick(nil)
        precondition(board.string(forType: .string) == text)
        button("退出").performClick(nil)
        precondition(!hud.isVisible && cancels == 0)
        if !reduced {
            precondition(panel.isVisible && panel.ignoresMouseEvents && body.string == text)
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        hud.show(.recording(text: "", toggleHint: "⇧ ⌘ Space", cancelHint: ""))
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.35))
        precondition(panel.isVisible && !panel.ignoresMouseEvents && body.string.contains("⇧ ⌘ Space"))
        precondition(button("退出").attributedTitle.string == "退出")
        button("退出").performClick(nil)
        precondition(cancels == 1 && stops == 1)
        hud.hide()
        hud.show(.recording(text: "", toggleHint: "", cancelHint: ""))
        precondition(body.string.contains("点击「结束录制」"))
        precondition(button("结束录制").attributedTitle.string == "结束录制")
        hud.hide()
        hud.show(.recording(text: "", toggleHint: "⌃ ⌥ ⇧ ⌘ Space", cancelHint: "⇧ ⌘ Escape"))
        precondition(button("结束录制").frame.maxX < button("退出").frame.minX)
        precondition(button("退出").frame.maxX == scroll.frame.maxX)
        hud.hide()
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.4))
        precondition(!panel.isVisible && body.string.isEmpty)
        print("Voice HUD actions, transcript and collapse passed")
    }
}
