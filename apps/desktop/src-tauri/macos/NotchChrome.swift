import AppKit
import QuartzCore

// Shared macOS notch geometry, concave-ear vibrancy mask, obsidian-to-frosted-glass
// surface, and idle hover peek affordance for SoloLab's Usage & Voice notch hub.

enum NotchMetrics {
    static let earWidth: CGFloat = 14
    static let bottomRadius: CGFloat = 24
    static let hoverPeekDrop: CGFloat = 12
    static let defaultTopBand: CGFloat = 32
    static let defaultNotchWidth: CGFloat = 200

    static func activeScreen() -> NSScreen? {
        let mouse = NSEvent.mouseLocation
        return NSScreen.screens.first { $0.frame.contains(mouse) }
            ?? NSScreen.main
            ?? NSScreen.screens.first
    }

    static func topBand(for screen: NSScreen?) -> CGFloat {
        guard let screen else { return defaultTopBand }
        if #available(macOS 12.0, *) {
            let inset = screen.safeAreaInsets.top
            if inset > 0 { return max(defaultTopBand, ceil(inset)) }
        }
        let menuBar = screen.frame.maxY - screen.visibleFrame.maxY
        return max(defaultTopBand, min(38, ceil(menuBar)))
    }

    static func hardwareNotchWidth(for screen: NSScreen?) -> CGFloat {
        guard let screen else { return defaultNotchWidth }
        if #available(macOS 12.0, *),
           let left = screen.auxiliaryTopLeftArea,
           let right = screen.auxiliaryTopRightArea {
            let gap = right.minX - left.maxX
            if gap > 80 && gap < 320 {
                return max(180, min(220, ceil(gap)))
            }
        }
        return defaultNotchWidth
    }

    static func windowLevel() -> NSWindow.Level {
        NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.statusWindow)) + 1)
    }

    /// Top-center bezel-anchored frame (AppKit bottom-left coordinates).
    static func anchoredFrame(size: NSSize, on screen: NSScreen?) -> NSRect {
        guard let frame = screen?.frame else {
            return NSRect(origin: .zero, size: size)
        }
        let w = min(size.width, frame.width)
        let h = min(size.height, frame.height)
        return NSRect(
            x: round(frame.midX - w / 2),
            y: round(frame.maxY - h),
            width: w,
            height: h
        )
    }

    /// Notch silhouette path with concave top-outer ears and rounded bottom corners
    /// in AppKit bottom-left coordinates (maxY = top bezel, minY = bottom edge).
    static func notchPath(in rect: CGRect, ear: CGFloat = earWidth, bottomRadius: CGFloat = bottomRadius) -> CGPath {
        let path = CGMutablePath()
        let left = rect.minX
        let right = rect.maxX
        let bottom = rect.minY
        let top = rect.maxY
        let e = min(ear, rect.width / 4, max(0, rect.height - 4))
        let bodyLeft = left + e
        let bodyRight = right - e
        let r = min(bottomRadius, max(0, (bodyRight - bodyLeft) / 2), max(0, (top - bottom) - e))

        path.move(to: CGPoint(x: left, y: top))
        if e > 0 {
            path.addArc(
                tangent1End: CGPoint(x: bodyLeft, y: top),
                tangent2End: CGPoint(x: bodyLeft, y: top - e),
                radius: e
            )
        }
        path.addLine(to: CGPoint(x: bodyLeft, y: bottom + r))
        if r > 0 {
            path.addArc(
                tangent1End: CGPoint(x: bodyLeft, y: bottom),
                tangent2End: CGPoint(x: bodyLeft + r, y: bottom),
                radius: r
            )
        }
        path.addLine(to: CGPoint(x: bodyRight - r, y: bottom))
        if r > 0 {
            path.addArc(
                tangent1End: CGPoint(x: bodyRight, y: bottom),
                tangent2End: CGPoint(x: bodyRight, y: bottom + r),
                radius: r
            )
        }
        path.addLine(to: CGPoint(x: bodyRight, y: top - e))
        if e > 0 {
            path.addArc(
                tangent1End: CGPoint(x: bodyRight, y: top),
                tangent2End: CGPoint(x: right, y: top),
                radius: e
            )
        }
        path.closeSubpath()
        return path
    }

    static func maskImage(size: CGSize, ear: CGFloat = earWidth, bottomRadius: CGFloat = bottomRadius) -> NSImage {
        let safeSize = CGSize(width: max(1, size.width), height: max(1, size.height))
        let image = NSImage(size: safeSize, flipped: false) { bounds in
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            ctx.setFillColor(NSColor.black.cgColor)
            ctx.addPath(notchPath(in: bounds, ear: ear, bottomRadius: bottomRadius))
            ctx.fillPath()
            return true
        }
        image.isTemplate = false
        return image
    }

    static func obsidianGlassColors(reducedTransparency: Bool) -> ([CGColor], [NSNumber]) {
        if reducedTransparency {
            let solid = NSColor(calibratedRed: 0.04, green: 0.04, blue: 0.05, alpha: 1.0).cgColor
            return ([NSColor.black.cgColor, solid], [0.0, 1.0])
        }
        let colors: [CGColor] = [
            NSColor(calibratedRed: 0.0, green: 0.0, blue: 0.0, alpha: 1.0).cgColor,
            NSColor(calibratedRed: 0.0, green: 0.0, blue: 0.0, alpha: 1.0).cgColor,
            NSColor(calibratedRed: 0.012, green: 0.012, blue: 0.024, alpha: 0.95).cgColor,
            NSColor(calibratedRed: 0.028, green: 0.032, blue: 0.052, alpha: 0.84).cgColor,
            NSColor(calibratedRed: 0.052, green: 0.060, blue: 0.095, alpha: 0.72).cgColor,
            NSColor(calibratedRed: 0.072, green: 0.084, blue: 0.130, alpha: 0.62).cgColor,
        ]
        let stops: [NSNumber] = [0.0, 0.20, 0.36, 0.58, 0.82, 1.0]
        return (colors, stops)
    }
}

// MARK: - Obsidian-to-Frosted-Glass Notch Backdrop View

final class NotchSurfaceView: NSView {
    private let visual = NSVisualEffectView()
    private let gradientLayer = CAGradientLayer()
    private let rimLayer = CAShapeLayer()
    private let rimMask = CAGradientLayer()
    private let surfaceMask = CAShapeLayer()
    private var lastMaskSize: CGSize = .zero
    private var lastBottomRadius: CGFloat = NotchMetrics.bottomRadius

    var earWidth: CGFloat = NotchMetrics.earWidth
    var bottomRadius: CGFloat = NotchMetrics.bottomRadius {
        didSet {
            if abs(oldValue - bottomRadius) > 0.25 {
                needsLayout = true
            }
        }
    }

    var rimTintColor: NSColor? {
        didSet { updateRimColor() }
    }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        // NSVisualEffectView.maskImage clips the blur, but not custom
        // gradient sublayers. Clip the complete surface to the same path.
        layer?.mask = surfaceMask

        visual.state = .active
        visual.blendingMode = .behindWindow
        visual.material = .hudWindow
        visual.appearance = NSAppearance(named: .darkAqua)
        visual.wantsLayer = true
        visual.layer?.masksToBounds = true
        addSubview(visual)

        gradientLayer.startPoint = CGPoint(x: 0.5, y: 1.0) // top in AppKit
        gradientLayer.endPoint = CGPoint(x: 0.5, y: 0.0)   // bottom in AppKit
        visual.layer?.addSublayer(gradientLayer)

        rimLayer.fillColor = NSColor.clear.cgColor
        rimLayer.lineWidth = 1.0
        rimMask.startPoint = CGPoint(x: 0.5, y: 1.0)
        rimMask.endPoint = CGPoint(x: 0.5, y: 0.0)
        rimMask.colors = [
            NSColor.clear.cgColor,
            NSColor.clear.cgColor,
            NSColor.white.withAlphaComponent(0.38).cgColor,
            NSColor.white.cgColor,
        ]
        rimMask.locations = [0.0, 0.24, 0.56, 1.0]
        rimLayer.mask = rimMask
        layer?.addSublayer(rimLayer)

        updateMaterial()
        updateRimColor()
    }

    required init?(coder: NSCoder) { fatalError() }

    // Give the silhouette room to overshoot without stretching the web view
    // or changing hit targets. The top edge stays flush with the display.
    private var padding = CGSize.zero

    func place(in frame: NSRect) {
        guard let window else { return }
        let extra = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
            ? CGSize.zero : CGSize(width: 14, height: 12)
        let outer = NSRect(x: frame.minX - extra.width, y: frame.minY - extra.height,
                           width: frame.width + 2 * extra.width, height: frame.height + extra.height)
        guard padding != extra || window.frame != outer else { return }
        padding = extra
        window.setFrame(outer, display: false)
        needsLayout = true
        layoutSubtreeIfNeeded()
    }

    private var bodyRect: CGRect {
        CGRect(x: padding.width, y: padding.height,
               width: bounds.width - 2 * padding.width, height: bounds.height - padding.height)
    }

    private func rimPath(in rect: CGRect, radius: CGFloat) -> CGPath {
        let inset = CGRect(x: rect.minX + 0.5, y: rect.minY + 0.5,
                           width: rect.width - 1, height: rect.height - 0.5)
        return NotchMetrics.notchPath(in: inset, ear: earWidth, bottomRadius: max(0, radius - 0.5))
    }

    private var transitionID = 0
    private var contentLayer: CALayer? { subviews.first { $0 !== visual }?.layer }

    private func clearTransition() {
        surfaceMask.removeAnimation(forKey: "reveal")
        rimLayer.removeAnimation(forKey: "reveal")
        contentLayer?.removeAnimation(forKey: "contentFade")
    }

    func collapse(completion: @escaping () -> Void) {
        guard let window, window.isVisible,
              !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            clearTransition()
            window?.orderOut(nil)
            completion()
            return
        }

        transitionID += 1
        let id = transitionID
        window.ignoresMouseEvents = true
        let width = NotchMetrics.hardwareNotchWidth(for: window.screen) + 2 * earWidth
        let height = NotchMetrics.topBand(for: window.screen)
        let target = CGRect(x: bounds.midX - width / 2, y: bounds.maxY - height,
                            width: width, height: height)
        let mask = NotchMetrics.notchPath(in: target, ear: earWidth, bottomRadius: 12)
        let rim = rimPath(in: target, radius: 12)

        CATransaction.begin()
        CATransaction.setCompletionBlock { [weak self] in
            guard let self, self.transitionID == id else { return }
            self.window?.orderOut(nil)
            self.clearTransition()
            completion()
        }
        for (layer, path) in [(surfaceMask, mask), (rimLayer, rim)] {
            let close = CABasicAnimation(keyPath: "path")
            close.fromValue = layer.presentation()?.path ?? layer.path
            close.toValue = path
            close.duration = 0.24
            close.timingFunction = CAMediaTimingFunction(controlPoints: 0.42, 0, 0.18, 1)
            close.fillMode = .forwards
            close.isRemovedOnCompletion = false
            layer.add(close, forKey: "reveal")
        }
        if let content = contentLayer {
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = content.presentation()?.opacity ?? content.opacity
            fade.toValue = 0
            fade.duration = 0.09
            fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
            fade.fillMode = .forwards
            fade.isRemovedOnCompletion = false
            content.add(fade, forKey: "contentFade")
        }
        CATransaction.commit()
    }

    func reveal(from initialPath: CGPath) {
        layoutSubtreeIfNeeded()
        transitionID += 1
        let reversing = window?.ignoresMouseEvents == true && window?.isVisible == true
        let start = reversing ? surfaceMask.presentation()?.path ?? initialPath : initialPath
        let opacity = reversing ? contentLayer?.presentation()?.opacity ?? 0 : 0
        window?.ignoresMouseEvents = false
        clearTransition()
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
              let finalMask = surfaceMask.path, let finalRim = rimLayer.path else { return }

        // Analytic underdamped step response. Width leads depth slightly;
        // sample both on one timeline so the rim follows the mask exactly.
        let duration = 0.44
        let steps = Int(ceil(duration * 120))
        let origin = start.boundingBoxOfPath
        let end = bodyRect
        var paths = [start]
        var rims = [rimPath(in: origin, radius: 12)]
        for i in 1..<steps {
            let t = duration * Double(i) / Double(steps)
            let x = Self.spring(t, frequency: 26, damping: 0.72)
            let y = Self.spring(t, frequency: 23, damping: 0.68)
            let width = origin.width + (end.width - origin.width) * x
            let height = origin.height + (end.height - origin.height) * y
            let rect = CGRect(x: end.midX - width / 2, y: end.maxY - height,
                              width: width, height: height)
            let radius = 12 + (bottomRadius - 12) * y
            paths.append(NotchMetrics.notchPath(in: rect, ear: earWidth, bottomRadius: radius))
            rims.append(rimPath(in: rect, radius: radius))
        }
        paths.append(finalMask)
        rims.append(finalRim)
        for (layer, frames) in [(surfaceMask, paths), (rimLayer, rims)] {
            let reveal = CAKeyframeAnimation(keyPath: "path")
            reveal.values = frames
            reveal.duration = duration
            reveal.timingFunction = CAMediaTimingFunction(name: .linear)
            layer.add(reveal, forKey: "reveal")
        }

        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = opacity
        fade.toValue = 1
        fade.beginTime = CACurrentMediaTime() + (reversing ? 0 : 0.075)
        fade.fillMode = .backwards
        fade.duration = SoloLabTheme.discloseDuration
        fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
        contentLayer?.add(fade, forKey: "contentFade")
    }

    private static func spring(_ t: Double, frequency: Double, damping: Double) -> CGFloat {
        let decay = damping * frequency
        let omega = frequency * sqrt(1 - damping * damping)
        return 1 - exp(-decay * t) * (cos(omega * t) + decay / omega * sin(omega * t))
    }

    func updateMaterial() {
        let opaque = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency
        let (colors, stops) = NotchMetrics.obsidianGlassColors(reducedTransparency: opaque)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        gradientLayer.colors = colors
        gradientLayer.locations = stops
        CATransaction.commit()
    }

    private func updateRimColor() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        rimLayer.strokeColor = (rimTintColor ?? NSColor.white.withAlphaComponent(0.22)).cgColor
        CATransaction.commit()
    }

    override func layout() {
        super.layout()
        let b = bounds
        guard b.width > 2, b.height > 2 else { return }

        CATransaction.begin()
        CATransaction.setDisableActions(true)

        visual.frame = b
        gradientLayer.frame = b

        let path = NotchMetrics.notchPath(in: bodyRect, ear: earWidth, bottomRadius: bottomRadius)
        if lastMaskSize != b.size || lastBottomRadius != bottomRadius {
            visual.maskImage = NotchMetrics.maskImage(size: b.size, ear: earWidth, bottomRadius: bottomRadius)
            lastMaskSize = b.size
            lastBottomRadius = bottomRadius
        }

        surfaceMask.frame = b
        surfaceMask.path = path
        for subview in subviews where subview !== visual {
            subview.frame = bodyRect
            subview.wantsLayer = true
        }

        // Keep rim above child content
        rimLayer.removeFromSuperlayer()
        layer?.addSublayer(rimLayer)
        rimLayer.frame = b
        rimMask.frame = b
        rimLayer.path = rimPath(in: bodyRect, radius: bottomRadius)

        CATransaction.commit()
    }
}

// MARK: - Idle Notch Proximity Hover Peek

typealias OpenUsageCallback = @convention(c) () -> Void

final class NotchPeekController {
    static let shared = NotchPeekController()

    private var panel: NSPanel?
    private var peekView: NotchPeekView?
    private var onOpenUsage: OpenUsageCallback?
    weak var usageSurface: NotchSurfaceView?
    private var usageVisible = false
    private var voiceVisible = false

    func install(callback: @escaping OpenUsageCallback) {
        onOpenUsage = callback
        setupPanelIfNeeded()
        reposition()
        NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.reposition()
        }
        updateVisibility()
    }

    func setUsageVisible(_ visible: Bool) {
        guard usageVisible != visible else { return }
        usageVisible = visible
        if !visible, let surface = usageSurface {
            surface.collapse { [weak self] in self?.updateVisibility() }
            return
        }
        if let surface = usageSurface, let frame = surface.window?.frame, let peekView {
            // Rust sets the unpadded, screen-clamped frame before each open.
            surface.place(in: frame)
            surface.reveal(from: peekView.currentPath(in: surface.bounds))
        }
        updateVisibility()
    }

    func setVoiceVisible(_ visible: Bool) {
        voiceVisible = visible
        updateVisibility()
    }

    private func setupPanelIfNeeded() {
        guard panel == nil else { return }
        let p = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 248, height: 52),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        // isFloatingPanel resets the level. Set it first or AppKit pushes
        // the peek below the menu bar when ordering the window on screen.
        p.isFloatingPanel = true
        p.level = NotchMetrics.windowLevel()
        p.animationBehavior = .none
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = false
        p.hidesOnDeactivate = false

        let view = NotchPeekView(frame: NSRect(x: 0, y: 0, width: 248, height: 52))
        view.onClick = { [weak self] in
            self?.onOpenUsage?()
        }
        p.contentView = view
        panel = p
        peekView = view
    }

    private func reposition() {
        guard let panel, let peekView, let screen = NotchMetrics.activeScreen() else { return }
        let topBand = NotchMetrics.topBand(for: screen)
        let notchW = NotchMetrics.hardwareNotchWidth(for: screen)
        let width = notchW + 18 + 2 * NotchMetrics.earWidth
        let height = topBand + NotchMetrics.hoverPeekDrop + 10
        peekView.topBand = topBand
        peekView.notchWidth = notchW
        panel.setFrame(NotchMetrics.anchoredFrame(size: NSSize(width: width, height: height), on: screen), display: true)
        peekView.needsLayout = true
    }

    private func updateVisibility() {
        guard let panel, let peekView else { return }
        let shouldArm = !usageVisible && !voiceVisible
        if shouldArm {
            reposition()
            peekView.setHovered(false, animated: false)
            panel.orderFrontRegardless()
        } else {
            peekView.setHovered(false, animated: false)
            panel.orderOut(nil)
        }
    }
}

private final class NotchPeekView: NSView {
    var topBand: CGFloat = NotchMetrics.defaultTopBand
    var notchWidth: CGFloat = NotchMetrics.defaultNotchWidth
    var onClick: (() -> Void)?

    private let shapeLayer = CAShapeLayer()
    private let rimLayer = CAShapeLayer()
    private let chevronLayer = CAShapeLayer()
    private var tracking: NSTrackingArea?
    private var hovered = false

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.masksToBounds = false

        shapeLayer.fillColor = NSColor.black.cgColor
        shapeLayer.opacity = 0
        layer?.addSublayer(shapeLayer)

        rimLayer.fillColor = NSColor.clear.cgColor
        rimLayer.strokeColor = NSColor.white.withAlphaComponent(0.18).cgColor
        rimLayer.lineWidth = 1.0
        rimLayer.opacity = 0
        layer?.addSublayer(rimLayer)

        chevronLayer.fillColor = NSColor.clear.cgColor
        chevronLayer.strokeColor = NSColor.white.withAlphaComponent(0.72).cgColor
        chevronLayer.lineWidth = 1.75
        chevronLayer.lineCap = .round
        chevronLayer.lineJoin = .round
        chevronLayer.opacity = 0
        layer?.addSublayer(chevronLayer)
    }

    required init?(coder: NSCoder) { fatalError() }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) {
        setHovered(true, animated: true)
    }

    override func mouseExited(with event: NSEvent) {
        setHovered(false, animated: true)
    }

    override func mouseUp(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        if bounds.contains(pt) {
            onClick?()
        }
    }

    override func layout() {
        super.layout()
        updateGeometry(animated: false)
    }

    func setHovered(_ next: Bool, animated: Bool) {
        guard hovered != next || !animated else { return }
        hovered = next
        updateGeometry(animated: animated)
    }

    func currentPath(in target: CGRect) -> CGPath {
        // Preserve the exact on-screen outline even for a click mid-hover.
        var offset = CGAffineTransform(translationX: target.midX - bounds.midX,
                                       y: target.maxY - bounds.maxY)
        let path = shapeLayer.presentation()?.path ?? shapeLayer.path
        return path?.copy(using: &offset) ?? NotchMetrics.notchPath(in: target)
    }

    private func updateGeometry(animated: Bool) {
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let drop: CGFloat = hovered ? NotchMetrics.hoverPeekDrop : 0
        let bodyW = notchWidth + (hovered ? 18 : 0) + NotchMetrics.earWidth * 2
        let h = topBand + drop
        let rect = CGRect(
            x: round((bounds.width - bodyW) / 2),
            y: bounds.height - h,
            width: bodyW,
            height: h
        )
        let path = NotchMetrics.notchPath(in: rect, ear: NotchMetrics.earWidth, bottomRadius: hovered ? 16 : 12)

        // Centered downward chevron right beneath the hardware notch band
        let cx = bounds.midX
        let cy = rect.minY + 6.5
        let chevron = CGMutablePath()
        chevron.move(to: CGPoint(x: cx - 4.5, y: cy + 2.0))
        chevron.addLine(to: CGPoint(x: cx, y: cy - 2.0))
        chevron.addLine(to: CGPoint(x: cx + 4.5, y: cy + 2.0))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for (layer, nextPath) in [(shapeLayer, path), (rimLayer, path), (chevronLayer, chevron)] {
            let current = layer.presentation() ?? layer
            if animated && !reduced, let previous = current.path {
                // CAShapeLayer.path needs an explicit animation.
                let morph = CABasicAnimation(keyPath: "path")
                morph.fromValue = previous
                morph.toValue = nextPath
                let fade = CABasicAnimation(keyPath: "opacity")
                fade.fromValue = current.opacity
                fade.toValue = hovered ? 1 : 0
                let group = CAAnimationGroup()
                group.animations = [morph, fade]
                group.duration = SoloLabTheme.discloseDuration
                group.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1, 0.36, 1)
                layer.add(group, forKey: "peek")
            } else {
                layer.removeAnimation(forKey: "peek")
            }
            layer.path = nextPath
            layer.opacity = hovered ? 1 : 0
        }
        CATransaction.commit()

        chevronLayer.removeAnimation(forKey: "nudge")
        if hovered && !reduced {
            let anim = CABasicAnimation(keyPath: "transform.translation.y")
            anim.fromValue = 0.8
            anim.toValue = -1.6
            anim.duration = 0.75
            anim.autoreverses = true
            anim.repeatCount = .infinity
            anim.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            chevronLayer.add(anim, forKey: "nudge")
        }
    }
}

// MARK: - C FFI Bridge for Rust (usage_tray.rs)

@_cdecl("sololab_notch_wrap_usage")
func sololabNotchWrapUsage(_ windowPtr: UnsafeMutableRawPointer, _ webviewPtr: UnsafeMutableRawPointer) {
    let window = Unmanaged<NSWindow>.fromOpaque(windowPtr).takeUnretainedValue()
    let webview = Unmanaged<NSView>.fromOpaque(webviewPtr).takeUnretainedValue()

    let container = NotchSurfaceView(frame: window.contentRect(forFrameRect: window.frame))
    container.earWidth = NotchMetrics.earWidth
    container.bottomRadius = NotchMetrics.bottomRadius
    webview.frame = container.bounds
    container.addSubview(webview)
    window.contentView = container
    window.level = NotchMetrics.windowLevel()
    window.animationBehavior = .none
    NotchPeekController.shared.usageSurface = container
}

@_cdecl("sololab_notch_install_peek")
func sololabNotchInstallPeek(_ callback: @escaping @convention(c) () -> Void) {
    NotchPeekController.shared.install(callback: callback)
}

@_cdecl("sololab_notch_set_usage_visible")
func sololabNotchSetUsageVisible(_ visible: Bool) {
    NotchPeekController.shared.setUsageVisible(visible)
}
