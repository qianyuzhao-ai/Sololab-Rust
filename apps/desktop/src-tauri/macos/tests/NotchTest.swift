// Run in a macOS desktop session from src-tauri:
// swiftc macos/{Theme.generated,NotchChrome}.swift macos/tests/NotchTest.swift -o /tmp/solo-notch && /tmp/solo-notch
import AppKit

@main struct NotchTest {
    static func main() {
        let app = NSApplication.shared
        let screen = NotchMetrics.activeScreen()!
        let size = NSSize(width: 776, height: 242)
        let panel = NSPanel(
            contentRect: NotchMetrics.anchoredFrame(size: size, on: screen),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false
        )
        let content = NSView(frame: NSRect(origin: .zero, size: size))
        sololabNotchWrapUsage(Unmanaged.passUnretained(panel).toOpaque(),
                              Unmanaged.passUnretained(content).toOpaque())
        // Voice uses the same surface without an explicit usage reveal.
        // The gradient must stay clipped as the transcript changes width.
        let voice = NotchSurfaceView(frame: NSRect(x: 0, y: 0, width: 276, height: 86))
        for size in [NSSize(width: 292, height: 86), NSSize(width: 440, height: 90)] {
            voice.setFrameSize(size)
            voice.layoutSubtreeIfNeeded()
            let clip = (voice.layer!.mask as! CAShapeLayer).path!
            precondition(clip.contains(CGPoint(x: size.width / 2, y: 10)))
            precondition(!clip.contains(CGPoint(x: 16, y: 2)))
            precondition(!clip.contains(CGPoint(x: size.width - 16, y: 2)))
            precondition(abs(clip.boundingBoxOfPath.width - size.width) < 0.01)
        }

        sololabNotchInstallPeek({})
        let peek = app.windows.first { $0 !== panel && $0 is NSPanel && $0.isVisible }!
        // AppKit applies the menu-bar constraint at orderFront, after setFrame.
        precondition(peek.frame.maxY == screen.frame.maxY)
        precondition(abs(peek.frame.midX - screen.frame.midX) <= 0.5)
        precondition(peek.level == panel.level)
        precondition(peek.animationBehavior == .none && panel.animationBehavior == .none)

        peek.contentView!.mouseEntered(with: NSEvent())
        sololabNotchSetUsageVisible(true)
        let surface = panel.contentView!
        let mask = surface.layer!.mask as! CAShapeLayer
        let reveal = mask.animation(forKey: "reveal") as? CABasicAnimation
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            precondition(reveal == nil)
        } else {
            let start = (reveal!.fromValue as! CGPath).boundingBoxOfPath
            precondition(start.width <= peek.frame.width && start.height <= peek.frame.height)
            precondition(abs(start.midX - surface.bounds.midX) <= 0.5)
            precondition(start.maxY == surface.bounds.maxY)
        }
        let end = mask.path!.boundingBoxOfPath
        precondition(abs(end.width - size.width) < 0.01 && abs(end.height - size.height) < 0.01)
        precondition(end.maxY == surface.bounds.maxY)
        print("Notch position and reveal passed")
    }
}
