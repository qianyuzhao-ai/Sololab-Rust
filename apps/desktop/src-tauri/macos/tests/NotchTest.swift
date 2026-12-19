// Run in a macOS desktop session from src-tauri:
// swiftc macos/{Theme.generated,NotchChrome}.swift macos/tests/NotchTest.swift -o /tmp/solo-notch && /tmp/solo-notch
import AppKit

@main struct NotchTest {
    private static var clicks = 0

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

        sololabNotchInstallPeek { NotchTest.clicks += 1 }
        let peek = app.windows.first { $0 !== panel && $0 is NSPanel && $0.isVisible }!
        // AppKit applies the menu-bar constraint at orderFront, after setFrame.
        precondition(peek.frame.maxY == screen.frame.maxY)
        precondition(abs(peek.frame.midX - screen.frame.midX) <= 0.5)
        precondition(peek.level == panel.level)
        precondition(peek.animationBehavior == .none && panel.animationBehavior == .none)

        let view = peek.contentView!
        view.layoutSubtreeIfNeeded()
        let charm = view.layer!.sublayers!.first { $0.name == "notchCharm" }!
        func mouse(_ type: NSEvent.EventType, _ location: NSPoint) -> NSEvent {
            NSEvent.mouseEvent(with: type, location: location, modifierFlags: [], timestamp: 0,
                               windowNumber: peek.windowNumber, context: nil, eventNumber: 0,
                               clickCount: 1, pressure: 0)!
        }
        let strip = NSPoint(x: view.bounds.midX, y: view.bounds.maxY - 8)
        let outside = NSPoint(x: 12, y: 12)
        view.mouseMoved(with: mouse(.mouseMoved, outside))
        precondition(charm.opacity == 0)
        view.mouseEntered(with: mouse(.mouseMoved, strip))
        precondition(charm.opacity == 1)
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        precondition((charm.animation(forKey: "swing") == nil) == reduced)
        let face = NSPoint(x: charm.position.x, y: charm.position.y - 25)
        view.mouseMoved(with: mouse(.mouseMoved, face))
        precondition(charm.opacity == 1)
        view.mouseMoved(with: mouse(.mouseMoved, outside))
        precondition(charm.opacity == 0 && clicks == 0)
        view.mouseMoved(with: mouse(.mouseMoved, strip))
        precondition(face.x > strip.x && charm.position.x < strip.x)
        view.mouseExited(with: mouse(.mouseMoved, outside))

        for direction: CGFloat in [-1, 1] {
            let entry = NSPoint(x: strip.x + direction * 80, y: strip.y)
            view.mouseEntered(with: mouse(.mouseMoved, entry))
            let offset = charm.position.x - strip.x
            precondition(offset * direction < 0 && abs(offset) > abs(face.x - strip.x))
            let anchor = charm.position
            let opposite = NSPoint(x: strip.x - direction * 60, y: strip.y)
            view.mouseMoved(with: mouse(.mouseMoved, opposite))
            precondition(charm.position == anchor)
            view.mouseMoved(with: mouse(.mouseMoved, entry))
            let halfway = NSPoint(x: (entry.x + anchor.x) / 2, y: anchor.y - 18)
            view.mouseMoved(with: mouse(.mouseMoved, halfway))
            precondition(charm.opacity == 1 && charm.position == anchor)
            view.mouseExited(with: mouse(.mouseMoved, outside))
        }

        view.mouseMoved(with: mouse(.mouseMoved, strip))
        precondition(charm.position.x == face.x)
        view.mouseDown(with: mouse(.leftMouseDown, face))
        precondition((charm.animation(forKey: "pull") == nil) == reduced)
        view.mouseUp(with: mouse(.leftMouseUp, face))
        precondition(clicks == 1)
        view.mouseDown(with: mouse(.leftMouseDown, strip))
        view.mouseUp(with: mouse(.leftMouseUp, strip))
        precondition(clicks == 2)
        sololabNotchSetUsageVisible(true)
        let surface = panel.contentView!
        let mask = surface.layer!.mask as! CAShapeLayer
        let reveal = mask.animation(forKey: "reveal") as? CAKeyframeAnimation
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            precondition(reveal == nil)
        } else {
            let frames = (reveal!.values as! [CGPath]).map(\.boundingBoxOfPath)
            let start = frames.first!
            let peak = frames.map(\.height).max()!
            precondition(peak > size.height + 5 && peak <= surface.bounds.height)
            precondition(frames.map(\.width).max()! > size.width)
            for frame in frames {
                precondition(abs(frame.midX - surface.bounds.midX) < 0.01)
                precondition(abs(frame.maxY - surface.bounds.maxY) < 0.01)
                precondition(frame.minX >= 0 && frame.minY >= 0)
            }
            precondition(frames.last! == mask.path!.boundingBoxOfPath)
            precondition(start.width <= peek.frame.width && start.height <= peek.frame.height)
            precondition(abs(start.midX - surface.bounds.midX) <= 0.5)
            precondition(start.maxY == surface.bounds.maxY)
        }
        let end = mask.path!.boundingBoxOfPath
        precondition(abs(end.width - size.width) < 0.01 && abs(end.height - size.height) < 0.01)
        precondition(end.maxY == surface.bounds.maxY)
        precondition(content.frame.size == size)
        precondition(abs(content.frame.minX - end.minX) < 0.01)
        precondition(abs(content.frame.minY - end.minY) < 0.01)
        precondition(panel.convertToScreen(content.frame) == NotchMetrics.anchoredFrame(size: size, on: screen))
        sololabNotchSetUsageVisible(false)
        panel.setFrame(NotchMetrics.anchoredFrame(size: size, on: screen), display: false)
        sololabNotchSetUsageVisible(true)
        precondition(panel.convertToScreen(content.frame) == NotchMetrics.anchoredFrame(size: size, on: screen))
        panel.orderFrontRegardless()
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.5))
        sololabNotchSetUsageVisible(false)
        if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            precondition(panel.isVisible && panel.ignoresMouseEvents)
            let close = mask.animation(forKey: "reveal") as! CABasicAnimation
            let target = (close.toValue as! CGPath).boundingBoxOfPath
            precondition(target.maxY == surface.bounds.maxY && target.height == NotchMetrics.topBand(for: panel.screen))
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.12))
            let partial = mask.presentation()!.path!.boundingBoxOfPath
            precondition(partial.height < end.height && partial.height > target.height)
            // A new toggle reverses the animation before the old completion runs.
            panel.setFrame(NotchMetrics.anchoredFrame(size: size, on: screen), display: false)
            sololabNotchSetUsageVisible(true)
            let reopened = mask.animation(forKey: "reveal") as! CAKeyframeAnimation
            let first = (reopened.values as! [CGPath])[0].boundingBoxOfPath
            precondition(abs(first.height - partial.height) < 10)
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.35))
            precondition(panel.isVisible && !panel.ignoresMouseEvents)
            sololabNotchSetUsageVisible(false)
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.4))
        }
        precondition(!panel.isVisible && peek.isVisible)
        print("Notch position, reveal, reversal and collapse passed")
    }
}
