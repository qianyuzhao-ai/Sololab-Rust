import AppKit
import QuartzCore

// Downward-extending macOS Notch Voice HUD for global dictation.
// Shares the obsidian-to-frosted-glass NotchSurfaceView material with Usage,
// strictly preempts Usage when active, and renders a restrained liquid-glass
// Siri orb with pure physical scale breathing (synced to ProMotion up to 120Hz).

@_silgen_name("sololab_hide_usage_panel")
private func sololabHideUsagePanel()

enum TranscriptDelivery: Equatable {
    case inserted, copied, manual
}

enum VoiceHudState: Equatable {
    case hidden
    case waking
    case recording(text: String, toggleHint: String, cancelHint: String)
    case transcribing
    case result(text: String, delivery: TranscriptDelivery)
    case error(message: String)
    case warning(message: String)
}

enum OrbMood: Equatable {
    case waking
    case listening
    case speaking
    case transcribing
    case copied
    case error
    case warning
}

// MARK: - Pre-baked Soft Internal Silk Sprites

private func makeRadialGlowImage(r: CGFloat, g: CGFloat, b: CGFloat, alpha: CGFloat = 1.0, size: Int = 128) -> CGImage? {
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }

    let colors: [CGColor] = [
        CGColor(colorSpace: colorSpace, components: [r, g, b, alpha])!,
        CGColor(colorSpace: colorSpace, components: [r, g, b, alpha * 0.50])!,
        CGColor(colorSpace: colorSpace, components: [r, g, b, alpha * 0.12])!,
        CGColor(colorSpace: colorSpace, components: [r, g, b, 0.0])!,
    ]
    let locations: [CGFloat] = [0.0, 0.34, 0.68, 1.0]
    guard let gradient = CGGradient(colorsSpace: colorSpace, colors: colors as CFArray, locations: locations) else {
        return nil
    }
    let center = CGPoint(x: CGFloat(size) / 2.0, y: CGFloat(size) / 2.0)
    ctx.drawRadialGradient(
        gradient,
        startCenter: center,
        startRadius: 0,
        endCenter: center,
        endRadius: CGFloat(size) / 2.0,
        options: .drawsAfterEndLocation
    )
    return ctx.makeImage()
}

private func makeGlassDomeImage(size: Int = 384) -> CGImage? {
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }

    let s = CGFloat(size)
    // Bake the edge refraction and reflected light once, independently of
    // the moving color underneath. Coordinates are normalized to the sphere.
    ctx.scaleBy(x: s, y: s)
    let center = CGPoint(x: 0.5, y: 0.5)
    func light(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat) -> CGColor {
        CGColor(colorSpace: colorSpace, components: [r, g, b, a])!
    }
    let clear = light(1, 1, 1, 0)
    let edge = [clear, light(0, 0, 0.07, 0.30), light(0.56, 0.76, 1, 0.14),
                light(0.20, 0.30, 0.46, 0.06), light(0.83, 0.92, 1, 0.62)]
    if let gradient = CGGradient(colorsSpace: colorSpace, colors: edge as CFArray,
                                 locations: [0, 0.62, 0.89, 0.96, 1]) {
        ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0,
                               endCenter: center, endRadius: 0.5, options: [])
    }
    func reflection(_ from: CGPoint, _ to: CGPoint, _ color: CGColor) {
        ctx.saveGState()
        ctx.clip()
        if let gradient = CGGradient(colorsSpace: colorSpace, colors: [color, clear] as CFArray, locations: [0, 1]) {
            ctx.drawLinearGradient(gradient, start: from, end: to, options: .drawsBeforeStartLocation)
        }
        ctx.restoreGState()
    }
    ctx.move(to: CGPoint(x: 0.06, y: 0.60))
    ctx.addCurve(to: CGPoint(x: 0.91, y: 0.69), control1: CGPoint(x: 0.14, y: 1.05),
                 control2: CGPoint(x: 0.72, y: 1.10))
    ctx.addQuadCurve(to: CGPoint(x: 0.06, y: 0.60), control: CGPoint(x: 0.45, y: 0.38))
    reflection(CGPoint(x: 0.30, y: 0.96), CGPoint(x: 0.39, y: 0.71), light(0.93, 0.97, 1, 0.81))
    ctx.addEllipse(in: CGRect(x: 0.035, y: 0.035, width: 0.93, height: 0.93))
    reflection(CGPoint(x: 0.62, y: 0.035), CGPoint(x: 0.56, y: 0.24), light(0.54, 0.79, 1, 0.56))
    ctx.setLineCap(.round)
    for (angle, length, thickness, opacity) in [(1.95, 0.41, 0.012, 0.85), (2.43, 0.06, 0.014, 0.76),
                                                 (4.67, 0.58, 0.008, 0.60)] {
        ctx.setLineWidth(thickness)
        ctx.setStrokeColor(light(0.94, 0.98, 1, opacity))
        ctx.addArc(center: center, radius: 0.466, startAngle: angle, endAngle: angle + length, clockwise: false)
        ctx.strokePath()
    }

    return ctx.makeImage()
}

// MARK: - Restrained Glass Siri Orb (Pure Physical Scale Breathing, ProMotion 120Hz)

private final class SiriOrbView: NSView {
    private let sphereLayer = CALayer()
    private let baseGradient = CAGradientLayer()
    private let blobLayers: [CALayer] = (0..<4).map { _ in CALayer() }
    private let glassOverlay = CALayer()
    private let rimLayer = CAShapeLayer()
    private let orbitLayer = CALayer()
    private let orbitPrimaryArc = CAShapeLayer()
    private let orbitSecondaryArc = CAShapeLayer()
    private let glyphLayer = CAShapeLayer()

    private let spriteCyan = makeRadialGlowImage(r: 0.09, g: 0.73, b: 0.86, alpha: 0.88)
    private let spriteViolet = makeRadialGlowImage(r: 0.50, g: 0.29, b: 0.91, alpha: 0.90)
    private let spriteMagenta = makeRadialGlowImage(r: 0.87, g: 0.31, b: 0.60, alpha: 0.80)
    private let spriteMint = makeRadialGlowImage(r: 0.36, g: 0.84, b: 0.55, alpha: 0.90)
    private let spriteRuby = makeRadialGlowImage(r: 0.88, g: 0.28, b: 0.39, alpha: 0.90)
    private let spriteAmber = makeRadialGlowImage(r: 0.90, g: 0.66, b: 0.29, alpha: 0.90)
    private let glassDomeImage = makeGlassDomeImage()

    private var mood: OrbMood = .waking
    private var targetLevel: CGFloat = 0
    private var smoothLevel: CGFloat = 0
    private var phase: CGFloat = 0
    private var breathPhase: CGFloat = 0
    private var orbitAngle: CGFloat = 0
    private var lastTick: CFTimeInterval = 0
    private var animating = false
    private var displayLinkObject: AnyObject?
    private var fallbackTimer: Timer?

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.masksToBounds = false
        setupLayers()
        applyMood(.waking)
    }

    required init?(coder: NSCoder) { fatalError() }

    private func setupLayers() {
        guard let root = layer else { return }

        sphereLayer.masksToBounds = true
        sphereLayer.shadowColor = NSColor.black.cgColor
        sphereLayer.shadowOffset = CGSize(width: 0, height: -2)
        sphereLayer.shadowRadius = 5
        sphereLayer.shadowOpacity = 0.42
        root.addSublayer(sphereLayer)

        baseGradient.type = .radial
        baseGradient.startPoint = CGPoint(x: 0.5, y: 0.5)
        baseGradient.endPoint = CGPoint(x: 1.0, y: 1.0)
        sphereLayer.addSublayer(baseGradient)

        for blob in blobLayers {
            blob.contentsGravity = .resizeAspect
            blob.compositingFilter = "screenBlendMode"
            sphereLayer.addSublayer(blob)
        }

        glassOverlay.contents = glassDomeImage
        glassOverlay.contentsGravity = .resizeAspect
        sphereLayer.addSublayer(glassOverlay)

        glyphLayer.fillColor = NSColor.clear.cgColor
        glyphLayer.strokeColor = NSColor.white.cgColor
        glyphLayer.lineCap = .round
        glyphLayer.lineJoin = .round
        glyphLayer.isHidden = true
        sphereLayer.addSublayer(glyphLayer)

        rimLayer.fillColor = NSColor.clear.cgColor
        rimLayer.strokeColor = NSColor.white.withAlphaComponent(0.38).cgColor
        rimLayer.lineWidth = 0.75
        sphereLayer.addSublayer(rimLayer)

        orbitPrimaryArc.fillColor = NSColor.clear.cgColor
        orbitPrimaryArc.strokeColor = NSColor.white.withAlphaComponent(0.88).cgColor
        orbitPrimaryArc.lineWidth = 1.6
        orbitPrimaryArc.lineCap = .round

        orbitSecondaryArc.fillColor = NSColor.clear.cgColor
        orbitSecondaryArc.strokeColor = NSColor(calibratedRed: 0.48, green: 0.82, blue: 0.96, alpha: 0.65).cgColor
        orbitSecondaryArc.lineWidth = 1.3
        orbitSecondaryArc.lineCap = .round

        orbitLayer.addSublayer(orbitPrimaryArc)
        orbitLayer.addSublayer(orbitSecondaryArc)
        orbitLayer.isHidden = true
        root.addSublayer(orbitLayer)
    }

    override func layout() {
        super.layout()
        CATransaction.begin()
        CATransaction.setDisableActions(true)

        let s = min(bounds.width, bounds.height)
        let origin = CGPoint(x: (bounds.width - s) / 2, y: (bounds.height - s) / 2)
        let sphereFrame = CGRect(origin: origin, size: CGSize(width: s, height: s))

        sphereLayer.transform = CATransform3DIdentity
        sphereLayer.frame = sphereFrame
        sphereLayer.cornerRadius = s / 2
        baseGradient.frame = sphereLayer.bounds
        glassOverlay.frame = sphereLayer.bounds

        let inset = rimLayer.lineWidth / 2
        rimLayer.frame = sphereLayer.bounds
        rimLayer.path = CGPath(ellipseIn: sphereLayer.bounds.insetBy(dx: inset, dy: inset), transform: nil)

        let orbitSize = s + 6
        orbitLayer.frame = CGRect(
            x: sphereFrame.midX - orbitSize / 2,
            y: sphereFrame.midY - orbitSize / 2,
            width: orbitSize,
            height: orbitSize
        )
        let center = CGPoint(x: orbitSize / 2, y: orbitSize / 2)
        let radius = orbitSize / 2 - 1
        let arc1 = CGMutablePath()
        arc1.addArc(center: center, radius: radius, startAngle: 0.2, endAngle: .pi * 0.58, clockwise: false)
        orbitPrimaryArc.frame = orbitLayer.bounds
        orbitPrimaryArc.path = arc1

        let arc2 = CGMutablePath()
        arc2.addArc(center: center, radius: radius, startAngle: .pi * 1.15, endAngle: .pi * 1.55, clockwise: false)
        orbitSecondaryArc.frame = orbitLayer.bounds
        orbitSecondaryArc.path = arc2

        updateGlyphPath(size: s)
        layoutBlobs(size: s)

        CATransaction.commit()
    }

    func setMood(_ next: OrbMood) {
        guard mood != next else { return }
        applyMood(next)
    }

    func setLevel(_ level: Float) {
        targetLevel = CGFloat(max(0, min(1, level)))
    }

    private func applyMood(_ next: OrbMood) {
        mood = next
        CATransaction.begin()
        CATransaction.setDisableActions(true)

        switch next {
        case .waking, .listening, .speaking:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.10, green: 0.12, blue: 0.23, alpha: 0.94).cgColor,
                NSColor(calibratedRed: 0.03, green: 0.04, blue: 0.08, alpha: 0.98).cgColor,
            ]
            setBlobSprites(
                [spriteCyan, spriteViolet, spriteMagenta, spriteCyan],
                opacities: next == .waking ? [0.60, 0.56, 0.42, 0.26] : [0.86, 0.88, 0.78, 0.42]
            )
            orbitLayer.isHidden = true
            glyphLayer.isHidden = true
        case .transcribing:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.09, green: 0.13, blue: 0.24, alpha: 0.94).cgColor,
                NSColor(calibratedRed: 0.04, green: 0.05, blue: 0.11, alpha: 0.98).cgColor,
            ]
            setBlobSprites([spriteCyan, spriteViolet, spriteCyan, spriteViolet], opacities: [0.84, 0.78, 0.55, 0.36])
            orbitLayer.isHidden = false
            glyphLayer.isHidden = true
        case .copied:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.08, green: 0.22, blue: 0.14, alpha: 0.96).cgColor,
                NSColor(calibratedRed: 0.03, green: 0.10, blue: 0.06, alpha: 0.98).cgColor,
            ]
            setBlobSprites([spriteMint, spriteCyan, spriteMint, spriteMint], opacities: [0.78, 0.34, 0.45, 0.22])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = true
        case .error:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.29, green: 0.07, blue: 0.12, alpha: 0.96).cgColor,
                NSColor(calibratedRed: 0.12, green: 0.02, blue: 0.05, alpha: 0.98).cgColor,
            ]
            setBlobSprites([spriteRuby, spriteMagenta, spriteRuby, spriteRuby], opacities: [0.85, 0.52, 0.45, 0.25])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = false
            updateGlyphPath(size: min(bounds.width, bounds.height))
        case .warning:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.29, green: 0.16, blue: 0.03, alpha: 0.96).cgColor,
                NSColor(calibratedRed: 0.12, green: 0.06, blue: 0.02, alpha: 0.98).cgColor,
            ]
            setBlobSprites([spriteAmber, spriteAmber, spriteAmber, spriteAmber], opacities: [0.85, 0.58, 0.42, 0.24])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = false
            updateGlyphPath(size: min(bounds.width, bounds.height))
        }

        CATransaction.commit()
    }

    private func setBlobSprites(_ sprites: [CGImage?], opacities: [Float]) {
        for i in 0..<blobLayers.count {
            blobLayers[i].contents = sprites[i]
            blobLayers[i].opacity = opacities[i]
        }
    }

    private func updateGlyphPath(size s: CGFloat) {
        guard s > 0 else { return }
        glyphLayer.frame = sphereLayer.bounds
        let p = CGMutablePath()
        if mood == .error {
            glyphLayer.lineWidth = max(2.0, s * 0.082)
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.69))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.44))
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.30))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.29))
        } else if mood == .warning {
            glyphLayer.lineWidth = max(1.6, s * 0.062)
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.74))
            p.addLine(to: CGPoint(x: s * 0.29, y: s * 0.65))
            p.addLine(to: CGPoint(x: s * 0.29, y: s * 0.47))
            p.addQuadCurve(to: CGPoint(x: s * 0.5, y: s * 0.24), control: CGPoint(x: s * 0.30, y: s * 0.32))
            p.addQuadCurve(to: CGPoint(x: s * 0.71, y: s * 0.47), control: CGPoint(x: s * 0.70, y: s * 0.32))
            p.addLine(to: CGPoint(x: s * 0.71, y: s * 0.65))
            p.closeSubpath()
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.58))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.44))
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.35))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.345))
        }
        glyphLayer.path = p
    }

    private func layoutBlobs(size s: CGFloat) {
        guard s > 0 else { return }
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let energy: CGFloat
        switch mood {
        case .waking: energy = 0.22
        case .listening: energy = 0.36 + smoothLevel * 0.46
        case .speaking: energy = 0.50 + smoothLevel * 0.58
        case .transcribing: energy = 0.44
        case .copied, .error, .warning: energy = 0.18
        }

        let center = CGPoint(x: s / 2, y: s / 2)
        let configs: [(radiusRatio: CGFloat, orbitRatio: CGFloat, speed: CGFloat, offset: CGFloat)] = [
            (0.86, 0.22, 1.00, 0.0),
            (0.84, 0.20, -1.16, 2.05),
            (0.78, 0.21, 0.88, 4.10),
            (0.68, 0.16, -1.32, 1.15),
        ]

        for (i, cfg) in configs.enumerated() {
            let blob = blobLayers[i]
            let angle = phase * cfg.speed + cfg.offset
            let orb = s * cfg.orbitRatio * (0.76 + energy * 0.32)
            let bx = center.x + cos(angle) * orb
            let by = center.y + sin(angle * 1.12 + cfg.offset) * orb
            let d = s * cfg.radiusRatio * (0.90 + energy * 0.20)
            blob.bounds = CGRect(x: 0, y: 0, width: d, height: d)
            blob.position = CGPoint(x: bx, y: by)
        }

        // Pure physical scale breathing (no outer neon glow)
        let breathScale: CGFloat
        if reduced {
            breathScale = 1.0
        } else {
            let sine = sin(breathPhase)
            switch mood {
            case .waking:
                breathScale = 0.98 + sine * 0.02
            case .listening:
                breathScale = 0.98 + sine * 0.024 + smoothLevel * 0.04
            case .speaking:
                breathScale = 0.98 + sine * 0.032 + smoothLevel * 0.06
            case .transcribing, .copied, .error, .warning:
                breathScale = 1.0
            }
        }
        sphereLayer.transform = CATransform3DMakeScale(breathScale, breathScale, 1.0)

        if mood == .transcribing {
            orbitLayer.transform = CATransform3DMakeRotation(-orbitAngle, 0, 0, 1)
        } else {
            orbitLayer.transform = CATransform3DIdentity
        }
    }

    func startAnimating(on screen: NSScreen?) {
        guard !animating else { return }
        animating = true
        lastTick = CACurrentMediaTime()

        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            layoutBlobs(size: min(bounds.width, bounds.height))
            return
        }

        let maxFps = max(60, screen?.maximumFramesPerSecond ?? 120)
        if #available(macOS 14.0, *) {
            let link = self.displayLink(target: self, selector: #selector(handleDisplayLink(_:)))
            link.preferredFrameRateRange = CAFrameRateRange(
                minimum: 60,
                maximum: Float(maxFps),
                preferred: Float(maxFps)
            )
            link.add(to: .main, forMode: .common)
            displayLinkObject = link
        } else {
            let interval = 1.0 / Double(maxFps)
            let timer = Timer(timeInterval: interval, repeats: true) { [weak self] _ in
                self?.stepFrame(now: CACurrentMediaTime())
            }
            RunLoop.main.add(timer, forMode: .common)
            fallbackTimer = timer
        }
    }

    func stopAnimating() {
        animating = false
        if #available(macOS 14.0, *), let link = displayLinkObject as? CADisplayLink {
            link.invalidate()
        }
        displayLinkObject = nil
        fallbackTimer?.invalidate()
        fallbackTimer = nil
        targetLevel = 0
        smoothLevel = 0
    }

    @available(macOS 14.0, *)
    @objc private func handleDisplayLink(_ link: CADisplayLink) {
        stepFrame(now: link.timestamp)
    }

    private func stepFrame(now: CFTimeInterval) {
        let dt = CGFloat(min(max(now - lastTick, 0.001), 0.05))
        lastTick = now

        let rate: CGFloat = targetLevel > smoothLevel ? 18.0 : 6.5
        smoothLevel += (targetLevel - smoothLevel) * (1.0 - exp(-dt * rate))

        let angularSpeed: CGFloat
        let breathSpeed: CGFloat
        switch mood {
        case .waking:
            angularSpeed = 1.15
            breathSpeed = (.pi * 2) / 2.4
        case .listening:
            angularSpeed = 1.5 + smoothLevel * 2.4
            breathSpeed = (.pi * 2) / 1.9
        case .speaking:
            angularSpeed = 2.1 + smoothLevel * 3.2
            breathSpeed = (.pi * 2) / 1.2
        case .transcribing:
            angularSpeed = 2.4
            breathSpeed = 0
        case .copied, .error, .warning:
            angularSpeed = 0.6
            breathSpeed = 0
        }
        phase += dt * angularSpeed
        breathPhase += dt * breathSpeed
        if mood == .transcribing {
            orbitAngle += dt * 2.5
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layoutBlobs(size: min(bounds.width, bounds.height))
        CATransaction.commit()
    }
}

// MARK: - Downward-Extending Notch Voice HUD Controller

private final class VoiceButton: NSButton {
    private let primary: Bool

    init(primary: Bool) {
        self.primary = primary
        super.init(frame: .zero)
        isBordered = false
        setButtonType(.momentaryChange)
        refusesFirstResponder = true
    }

    required init?(coder: NSCoder) { fatalError() }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    func configure(_ label: String, shortcut: String = "") {
        title = label
        let color = primary ? SoloLabTheme.dark.onAction : SoloLabTheme.dark.textPrimary
        let text = NSMutableAttributedString(string: label, attributes: [
            .font: NSFont.systemFont(ofSize: SoloLabTheme.fontUI, weight: .semibold),
            .foregroundColor: color
        ])
        if !shortcut.isEmpty {
            text.append(NSAttributedString(string: "  " + shortcut, attributes: [
                .font: NSFont.systemFont(ofSize: SoloLabTheme.fontMeta, weight: .medium),
                .foregroundColor: color.withAlphaComponent(0.75)
            ]))
        }
        attributedTitle = text
        setAccessibilityLabel(shortcut.isEmpty ? label : "\(label)，\(shortcut)")
    }

    override func draw(_ dirtyRect: NSRect) {
        let shape = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 16, yRadius: 16)
        let color = primary ? SoloLabTheme.dark.action : NSColor.white
        let opacity: CGFloat = primary ? (isHighlighted ? 0.72 : 0.97) : (isHighlighted ? 0.24 : 0.13)
        NSGradient(starting: color.withAlphaComponent(opacity),
                   ending: color.withAlphaComponent(opacity * 0.68))?.draw(in: shape, angle: 90)
        NSColor.white.withAlphaComponent(primary ? 0.46 : 0.20).setStroke()
        shape.lineWidth = 0.75
        shape.stroke()
        let label = attributedTitle
        let size = label.size()
        let scale = min(1, (bounds.width - 12) / max(size.width, 1))
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current?.cgContext.translateBy(x: bounds.midX, y: bounds.midY)
        NSGraphicsContext.current?.cgContext.scaleBy(x: scale, y: scale)
        label.draw(at: NSPoint(x: round(-size.width / 2), y: round(-size.height / 2)))
        NSGraphicsContext.restoreGraphicsState()
    }
}

final class VoiceHud {
    private let panel: NSPanel
    private let surface: NotchSurfaceView
    private let content = NSView()
    private let orb = SiriOrbView(frame: .zero)
    private let heading = NSTextField(labelWithString: "")
    private let timerLabel = NSTextField(labelWithString: "00:00")
    private let scroll = NSScrollView()
    private let transcript = NSTextView()
    private let primary = VoiceButton(primary: true)
    private let exit = VoiceButton(primary: false)
    private let pasteboard: NSPasteboard
    private let onStop: () -> Void
    private let onCancel: () -> Void

    private var state: VoiceHudState = .hidden
    private var recordingStart: CFAbsoluteTime?
    private var clockTimer: Timer?
    private var hideWork: DispatchWorkItem?

    var isVisible: Bool { state != .hidden }

    init(onStop: @escaping () -> Void, onCancel: @escaping () -> Void, pasteboard: NSPasteboard = .general) {
        self.pasteboard = pasteboard
        self.onStop = onStop
        self.onCancel = onCancel
        let initial = NSRect(x: 0, y: 0, width: 460, height: 206)
        panel = NSPanel(contentRect: initial, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.level = NotchMetrics.windowLevel()
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.animationBehavior = .none
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.appearance = NSAppearance(named: .darkAqua)
        surface = NotchSurfaceView(frame: initial)
        panel.contentView = surface
        content.wantsLayer = true
        surface.addSubview(content)
        content.addSubview(orb)

        heading.font = .systemFont(ofSize: SoloLabTheme.fontUI, weight: .semibold)
        heading.textColor = SoloLabTheme.dark.textPrimary
        timerLabel.font = .monospacedDigitSystemFont(ofSize: SoloLabTheme.fontCaption, weight: .medium)
        timerLabel.textColor = SoloLabTheme.dark.textSecondary
        timerLabel.alignment = .right
        content.addSubview(heading)
        content.addSubview(timerLabel)

        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.verticalScroller?.controlSize = .small
        scroll.scrollerStyle = .overlay
        scroll.autohidesScrollers = true
        transcript.drawsBackground = false
        transcript.isEditable = false
        transcript.isSelectable = false
        transcript.isVerticallyResizable = true
        transcript.textContainer?.lineFragmentPadding = 0
        transcript.textContainer?.widthTracksTextView = true
        transcript.font = .systemFont(ofSize: SoloLabTheme.fontBody)
        let style = NSMutableParagraphStyle()
        style.lineSpacing = 3
        transcript.defaultParagraphStyle = style
        scroll.documentView = transcript
        content.addSubview(scroll)

        primary.target = self
        primary.action = #selector(performPrimary)
        exit.target = self
        exit.action = #selector(performExit)
        content.addSubview(primary)
        content.addSubview(exit)
    }

    @objc private func performPrimary() {
        switch state {
        case .recording:
            onStop()
        case .result(let text, _):
            if copyTranscript(text, to: pasteboard) {
                heading.stringValue = "已复制到剪贴板"
                primary.configure("已复制")
                orb.setMood(.copied)
                scheduleAutoHide(after: 2.2)
            } else {
                hideWork?.cancel()
                heading.stringValue = "复制失败，请重试"
            }
        default: break
        }
    }

    @objc private func performExit() {
        switch state {
        case .waking, .recording, .transcribing: onCancel()
        default: hide()
        }
    }

    func setLevel(_ level: Float) { orb.setLevel(level) }

    func show(_ next: VoiceHudState, brief: Bool = false) {
        hideWork?.cancel()
        guard next != .hidden else { hide(); return }
        if case .recording(_, let toggle, let cancel) = state,
           case .recording(let text, toggle, cancel) = next {
            // Partial transcripts should not interrupt an in-progress button press.
            state = next
            updateRecording(text: text, shortcut: toggle)
            return
        }
        let opening = !isVisible
        if opening {
            sololabHideUsagePanel()
            NotchPeekController.shared.setVoiceVisible(true)
        }
        let screen = opening ? NotchMetrics.activeScreen() : panel.screen
        let band = NotchMetrics.topBand(for: screen)
        // Reserve space for custom shortcuts without moving either action
        // as partial transcripts arrive.
        let size = NSSize(width: 460, height: band + 174)
        let frame = NotchMetrics.anchoredFrame(size: size, on: screen)
        if panel.frame != frame {
            panel.setFrame(frame, display: false)
        }
        if opening { surface.updateMaterial() }
        updateContent(next, width: frame.width)
        state = next
        if opening {
            let width = NotchMetrics.hardwareNotchWidth(for: screen) + 2 * NotchMetrics.earWidth
            let start = NSRect(x: (frame.width - width) / 2, y: frame.height - band, width: width, height: band)
            surface.reveal(from: NotchMetrics.notchPath(in: start, bottomRadius: 12))
            panel.orderFrontRegardless()
            orb.startAnimating(on: screen)
        }
        if case .result(_, let delivery) = next, delivery != .manual {
            scheduleAutoHide(after: 12)
        } else if brief {
            scheduleAutoHide(after: 4)
        }
    }

    private func scheduleAutoHide(after seconds: TimeInterval) {
        hideWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            if self.panel.frame.contains(NSEvent.mouseLocation) {
                self.scheduleAutoHide(after: 2)
            } else {
                self.hide()
            }
        }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    func hide() {
        hideWork?.cancel()
        stopClock()
        state = .hidden
        transcript.string = ""
        orb.stopAnimating()
        panel.orderOut(nil)
        NotchPeekController.shared.setVoiceVisible(false)
    }

    private func stopClock() {
        clockTimer?.invalidate()
        clockTimer = nil
        recordingStart = nil
    }

    private func updateTimerText() {
        guard let start = recordingStart else { return }
        let elapsed = max(0, Int(CFAbsoluteTimeGetCurrent() - start))
        timerLabel.stringValue = String(format: "%02d:%02d", elapsed / 60, elapsed % 60)
    }

    private func updateContent(_ next: VoiceHudState, width: CGFloat) {
        var body = ""
        var followEnd = false
        primary.isHidden = true
        exit.configure("退出")
        exit.toolTip = "关闭面板"
        if case .recording = next {
            if recordingStart == nil {
                recordingStart = CFAbsoluteTimeGetCurrent()
                updateTimerText()
                let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in self?.updateTimerText() }
                RunLoop.main.add(timer, forMode: .common)
                clockTimer = timer
            }
        } else {
            stopClock()
        }
        timerLabel.isHidden = recordingStart == nil

        switch next {
        case .waking:
            heading.stringValue = "正在准备"
            body = "正在唤醒麦克风…"
            orb.setMood(.waking)
        case .recording(_, let toggle, let cancel):
            heading.stringValue = "正在聆听"
            primary.isHidden = false
            primary.configure("结束录制", shortcut: toggle)
            exit.configure("退出", shortcut: cancel)
            exit.toolTip = "取消录音，不保留转写内容"
        case .transcribing:
            heading.stringValue = "正在转写"
            if case .recording(let partial, _, _) = state, !partial.isEmpty {
                body = partial
            } else {
                body = "正在整理录音…"
            }
            orb.setMood(.transcribing)
            followEnd = true
        case .result(let text, let delivery):
            heading.stringValue = delivery == .inserted ? "已填入输入框" :
                (delivery == .copied ? "已复制到剪贴板" : "转写完成，请手动复制")
            body = text
            orb.setMood(.copied)
            primary.isHidden = false
            primary.configure("复制")
        case .error(let message):
            heading.stringValue = "听写失败"
            body = message
            orb.setMood(.error)
        case .warning(let message):
            heading.stringValue = "听写提示"
            body = message
            orb.setMood(.warning)
        case .hidden: return
        }

        let left = NotchMetrics.earWidth + 22
        let right = width - left
        let column = min(248, width - 2 * left - 118)
        let x = right - column
        let diameter = min(126, x - left - 20)
        orb.frame = NSRect(x: left + (x - left - diameter - 12) / 2, y: (174 - diameter) / 2,
                           width: diameter, height: diameter)
        heading.frame = NSRect(x: x, y: 131, width: column - 50, height: 20)
        timerLabel.frame = NSRect(x: right - 48, y: 132, width: 48, height: 18)
        scroll.frame = NSRect(x: x, y: 64, width: column, height: 60)
        if case .recording(let text, let toggle, _) = next {
            updateRecording(text: text, shortcut: toggle)
        } else {
            displayText(body, followEnd: followEnd)
        }

        let gap: CGFloat = 10
        let available = column - gap
        let primaryWidth = ceil(primary.attributedTitle.size().width) + 20
        let exitWidth = ceil(exit.attributedTitle.size().width) + 20
        let preferred = min(available - exitWidth, round(available * 0.58))
        let buttonWidth = primary.isHidden ? 0 : min(available * 0.65, max(primaryWidth, preferred))
        primary.frame = NSRect(x: x, y: 20, width: buttonWidth, height: 33)
        exit.frame = NSRect(x: primary.isHidden ? x : x + buttonWidth + gap, y: 20,
                            width: primary.isHidden ? column : available - buttonWidth, height: 33)
    }

    private func updateRecording(text: String, shortcut: String) {
        orb.setMood(text.isEmpty ? .listening : .speaking)
        let body = text.isEmpty ? "再按 \(shortcut) 结束录制并转写。" : text
        displayText(body, followEnd: !text.isEmpty, muted: text.isEmpty)
    }

    private func displayText(_ body: String, followEnd: Bool, muted: Bool = false) {
        transcript.frame.size = scroll.contentSize
        transcript.string = body
        transcript.textColor = muted ? SoloLabTheme.dark.textSecondary : SoloLabTheme.dark.textPrimary
        transcript.sizeToFit()
        transcript.scrollRangeToVisible(NSRange(location: followEnd ? body.utf16.count : 0, length: 0))
    }
}
