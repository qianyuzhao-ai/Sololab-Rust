import AppKit
import QuartzCore

// iOS 27 Liquid Glass Siri AI Orb floating HUD for cross-app global dictation.
// Renders GPU-composited iridescent nebula layers synced to the display's native
// refresh rate (up to 120Hz ProMotion) via CADisplayLink.

enum VoiceHudState: Equatable {
    case hidden
    case waking
    case listening(cancelHint: String)
    case preview(text: String)
    case transcribing
    case error(message: String)
    case warning(message: String)
}

enum OrbMood: Equatable {
    case waking
    case listening
    case speaking
    case transcribing
    case error
    case warning
}

// MARK: - Pre-baked Soft Radial Glow Sprite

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
        CGColor(colorSpace: colorSpace, components: [r, g, b, alpha * 0.52])!,
        CGColor(colorSpace: colorSpace, components: [r, g, b, alpha * 0.14])!,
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

private func makeGlassDomeImage(size: Int = 128) -> CGImage? {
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
    // Upper specular dome crescent
    ctx.saveGState()
    let domeRect = CGRect(x: s * 0.12, y: s * 0.54, width: s * 0.76, height: s * 0.42)
    ctx.addEllipse(in: domeRect)
    ctx.clip()
    let domeColors: [CGColor] = [
        CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.80])!,
        CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.18])!,
        CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.0])!,
    ]
    if let g = CGGradient(colorsSpace: colorSpace, colors: domeColors as CFArray, locations: [0, 0.52, 1]) {
        ctx.drawLinearGradient(
            g,
            start: CGPoint(x: s * 0.5, y: domeRect.maxY),
            end: CGPoint(x: s * 0.5, y: domeRect.minY),
            options: []
        )
    }
    ctx.restoreGState()

    // Crisp upper-left specular glint
    ctx.saveGState()
    ctx.translateBy(x: s * 0.34, y: s * 0.80)
    ctx.rotate(by: -0.42)
    ctx.setFillColor(CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.92])!)
    ctx.fillEllipse(in: CGRect(x: -s * 0.11, y: -s * 0.055, width: s * 0.22, height: s * 0.11))
    ctx.restoreGState()

    // Subtle bottom internal caustic bounce
    ctx.saveGState()
    let causticRect = CGRect(x: s * 0.18, y: s * 0.04, width: s * 0.64, height: s * 0.20)
    ctx.addEllipse(in: causticRect)
    ctx.clip()
    let causticColors: [CGColor] = [
        CGColor(colorSpace: colorSpace, components: [0.73, 0.90, 1.0, 0.48])!,
        CGColor(colorSpace: colorSpace, components: [0.73, 0.90, 1.0, 0.0])!,
    ]
    if let g = CGGradient(colorsSpace: colorSpace, colors: causticColors as CFArray, locations: [0, 1]) {
        ctx.drawLinearGradient(
            g,
            start: CGPoint(x: s * 0.5, y: causticRect.minY),
            end: CGPoint(x: s * 0.5, y: causticRect.maxY),
            options: []
        )
    }
    ctx.restoreGState()

    return ctx.makeImage()
}

// MARK: - Siri AI Glass Orb View (ProMotion 120Hz)

private final class SiriOrbView: NSView {
    private let haloLayer = CALayer()
    private let sphereLayer = CALayer()
    private let baseGradient = CAGradientLayer()
    private let blobLayers: [CALayer] = (0..<5).map { _ in CALayer() }
    private let glassOverlay = CALayer()
    private let rimLayer = CAShapeLayer()
    private let orbitLayer = CALayer()
    private let orbitPrimaryArc = CAShapeLayer()
    private let orbitSecondaryArc = CAShapeLayer()
    private let glyphLayer = CAShapeLayer()

    private let spriteCyan = makeRadialGlowImage(r: 0.06, g: 0.78, b: 0.92, alpha: 0.98)
    private let spriteViolet = makeRadialGlowImage(r: 0.52, g: 0.30, b: 0.96, alpha: 0.98)
    private let spriteMagenta = makeRadialGlowImage(r: 0.95, g: 0.32, b: 0.64, alpha: 0.96)
    private let spritePeach = makeRadialGlowImage(r: 0.99, g: 0.60, b: 0.28, alpha: 0.88)
    private let spriteWhite = makeRadialGlowImage(r: 1.0, g: 1.0, b: 1.0, alpha: 0.84)
    private let spriteRuby = makeRadialGlowImage(r: 0.96, g: 0.25, b: 0.37, alpha: 0.98)
    private let spriteAmber = makeRadialGlowImage(r: 0.97, g: 0.62, b: 0.06, alpha: 0.98)
    private let spriteHaloIndigo = makeRadialGlowImage(r: 0.54, g: 0.40, b: 0.98, alpha: 0.62)
    private let spriteHaloCyan = makeRadialGlowImage(r: 0.22, g: 0.74, b: 0.97, alpha: 0.58)
    private let spriteHaloRuby = makeRadialGlowImage(r: 0.96, g: 0.25, b: 0.37, alpha: 0.56)
    private let spriteHaloAmber = makeRadialGlowImage(r: 0.96, g: 0.62, b: 0.05, alpha: 0.54)
    private let glassDomeImage = makeGlassDomeImage()

    private var mood: OrbMood = .waking
    private var targetLevel: CGFloat = 0
    private var smoothLevel: CGFloat = 0
    private var phase: CGFloat = 0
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

        haloLayer.contentsGravity = .resizeAspect
        root.addSublayer(haloLayer)

        sphereLayer.masksToBounds = true
        sphereLayer.shadowOffset = CGSize(width: 0, height: -2)
        sphereLayer.shadowRadius = 7
        sphereLayer.shadowOpacity = 0.34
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
        glyphLayer.shadowColor = NSColor(calibratedRed: 0.25, green: 0.02, blue: 0.06, alpha: 0.55).cgColor
        glyphLayer.shadowOffset = CGSize(width: 0, height: -1)
        glyphLayer.shadowRadius = 2.5
        glyphLayer.shadowOpacity = 1
        glyphLayer.isHidden = true
        sphereLayer.addSublayer(glyphLayer)

        rimLayer.fillColor = NSColor.clear.cgColor
        rimLayer.strokeColor = NSColor.white.withAlphaComponent(0.68).cgColor
        rimLayer.lineWidth = 1.2
        sphereLayer.addSublayer(rimLayer)

        orbitPrimaryArc.fillColor = NSColor.clear.cgColor
        orbitPrimaryArc.strokeColor = NSColor.white.withAlphaComponent(0.92).cgColor
        orbitPrimaryArc.lineWidth = 1.75
        orbitPrimaryArc.lineCap = .round

        orbitSecondaryArc.fillColor = NSColor.clear.cgColor
        orbitSecondaryArc.strokeColor = NSColor(calibratedRed: 0.22, green: 0.74, blue: 0.97, alpha: 0.78).cgColor
        orbitSecondaryArc.lineWidth = 1.4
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

        sphereLayer.frame = sphereFrame
        sphereLayer.cornerRadius = s / 2
        baseGradient.frame = sphereLayer.bounds
        glassOverlay.frame = sphereLayer.bounds

        let haloExpand = s * 1.48
        haloLayer.frame = CGRect(
            x: sphereFrame.midX - haloExpand / 2,
            y: sphereFrame.midY - haloExpand / 2,
            width: haloExpand,
            height: haloExpand
        )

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
        case .waking:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.13, green: 0.16, blue: 0.28, alpha: 0.88).cgColor,
                NSColor(calibratedRed: 0.06, green: 0.08, blue: 0.16, alpha: 0.96).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.38, green: 0.65, blue: 0.98, alpha: 1).cgColor
            haloLayer.contents = spriteHaloCyan
            haloLayer.opacity = 0.45
            setBlobSprites([spriteCyan, spriteViolet, spriteWhite, spriteCyan, spriteViolet],
                           opacities: [0.65, 0.55, 0.50, 0.30, 0.22])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = true
        case .listening:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.10, green: 0.12, blue: 0.26, alpha: 0.86).cgColor,
                NSColor(calibratedRed: 0.05, green: 0.06, blue: 0.14, alpha: 0.96).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.51, green: 0.55, blue: 0.97, alpha: 1).cgColor
            haloLayer.contents = spriteHaloIndigo
            haloLayer.opacity = 0.62
            setBlobSprites([spriteCyan, spriteViolet, spriteMagenta, spritePeach, spriteWhite],
                           opacities: [0.88, 0.90, 0.80, 0.48, 0.55])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = true
        case .speaking:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.10, green: 0.11, blue: 0.24, alpha: 0.84).cgColor,
                NSColor(calibratedRed: 0.05, green: 0.06, blue: 0.13, alpha: 0.96).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.66, green: 0.33, blue: 0.97, alpha: 1).cgColor
            haloLayer.contents = spriteHaloIndigo
            haloLayer.opacity = 0.78
            setBlobSprites([spriteCyan, spriteViolet, spriteMagenta, spritePeach, spriteWhite],
                           opacities: [0.98, 0.96, 0.94, 0.82, 0.72])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = true
        case .transcribing:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.09, green: 0.14, blue: 0.26, alpha: 0.88).cgColor,
                NSColor(calibratedRed: 0.05, green: 0.07, blue: 0.15, alpha: 0.96).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.22, green: 0.74, blue: 0.97, alpha: 1).cgColor
            haloLayer.contents = spriteHaloCyan
            haloLayer.opacity = 0.68
            setBlobSprites([spriteCyan, spriteViolet, spriteWhite, spriteCyan, spriteWhite],
                           opacities: [0.92, 0.86, 0.78, 0.65, 0.50])
            orbitLayer.isHidden = false
            glyphLayer.isHidden = true
        case .error:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.26, green: 0.06, blue: 0.11, alpha: 0.92).cgColor,
                NSColor(calibratedRed: 0.12, green: 0.03, blue: 0.06, alpha: 0.98).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.96, green: 0.25, blue: 0.37, alpha: 1).cgColor
            haloLayer.contents = spriteHaloRuby
            haloLayer.opacity = 0.72
            setBlobSprites([spriteRuby, spriteMagenta, spritePeach, spriteRuby, spriteWhite],
                           opacities: [0.96, 0.72, 0.54, 0.55, 0.26])
            orbitLayer.isHidden = true
            glyphLayer.isHidden = false
            updateGlyphPath(size: min(bounds.width, bounds.height))
        case .warning:
            baseGradient.colors = [
                NSColor(calibratedRed: 0.24, green: 0.13, blue: 0.04, alpha: 0.92).cgColor,
                NSColor(calibratedRed: 0.12, green: 0.06, blue: 0.02, alpha: 0.98).cgColor,
            ]
            sphereLayer.shadowColor = NSColor(calibratedRed: 0.96, green: 0.62, blue: 0.05, alpha: 1).cgColor
            haloLayer.contents = spriteHaloAmber
            haloLayer.opacity = 0.70
            setBlobSprites([spriteAmber, spritePeach, spriteAmber, spritePeach, spriteWhite],
                           opacities: [0.96, 0.82, 0.60, 0.45, 0.28])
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
            glyphLayer.lineWidth = max(2.2, s * 0.085)
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.69))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.44))
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.30))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.29))
        } else if mood == .warning {
            glyphLayer.lineWidth = max(1.7, s * 0.062)
            // Shield outline + inner exclamation
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.76))
            p.addLine(to: CGPoint(x: s * 0.29, y: s * 0.67))
            p.addLine(to: CGPoint(x: s * 0.29, y: s * 0.48))
            p.addQuadCurve(to: CGPoint(x: s * 0.5, y: s * 0.24), control: CGPoint(x: s * 0.30, y: s * 0.32))
            p.addQuadCurve(to: CGPoint(x: s * 0.71, y: s * 0.48), control: CGPoint(x: s * 0.70, y: s * 0.32))
            p.addLine(to: CGPoint(x: s * 0.71, y: s * 0.67))
            p.closeSubpath()
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.60))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.45))
            p.move(to: CGPoint(x: s * 0.5, y: s * 0.36))
            p.addLine(to: CGPoint(x: s * 0.5, y: s * 0.355))
        }
        glyphLayer.path = p
    }

    private func layoutBlobs(size s: CGFloat) {
        guard s > 0 else { return }
        let energy: CGFloat
        switch mood {
        case .waking: energy = 0.20
        case .listening: energy = 0.42 + smoothLevel * 0.58
        case .speaking: energy = 0.55 + smoothLevel * 0.65
        case .transcribing: energy = 0.52
        case .error, .warning: energy = 0.25
        }

        let center = CGPoint(x: s / 2, y: s / 2)
        let configs: [(radiusRatio: CGFloat, orbitRatio: CGFloat, speed: CGFloat, offset: CGFloat)] = [
            (0.92, 0.26, 1.00, 0.0),
            (0.90, 0.24, -1.18, 2.05),
            (0.84, 0.25, 0.86, 4.10),
            (0.76, 0.22, -1.42, 1.15),
            (0.62, 0.14, 1.65, 3.20),
        ]

        for (i, cfg) in configs.enumerated() {
            let blob = blobLayers[i]
            let angle = phase * cfg.speed + cfg.offset
            let orb = s * cfg.orbitRatio * (0.75 + energy * 0.38)
            let bx = center.x + cos(angle) * orb
            let by = center.y + sin(angle * 1.15 + cfg.offset) * orb
            let d = s * cfg.radiusRatio * (0.88 + energy * 0.28)
            blob.bounds = CGRect(x: 0, y: 0, width: d, height: d)
            blob.position = CGPoint(x: bx, y: by)
        }

        // Subtle sphere & halo breathing with real-time RMS
        let breathScale = (mood == .listening || mood == .speaking) ? (1.0 + smoothLevel * 0.075) : 1.0
        sphereLayer.transform = CATransform3DMakeScale(breathScale, breathScale, 1.0)
        let haloScale = 1.0 + smoothLevel * 0.24
        haloLayer.transform = CATransform3DMakeScale(haloScale, haloScale, 1.0)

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

        // Fast attack, organic decay — frame-rate independent (60Hz / 120Hz ProMotion)
        let rate: CGFloat = targetLevel > smoothLevel ? 18.0 : 6.5
        smoothLevel += (targetLevel - smoothLevel) * (1.0 - exp(-dt * rate))

        let angularSpeed: CGFloat
        switch mood {
        case .waking: angularSpeed = 1.25
        case .listening: angularSpeed = 1.6 + smoothLevel * 3.4
        case .speaking: angularSpeed = 2.0 + smoothLevel * 4.2
        case .transcribing: angularSpeed = 2.6
        case .error, .warning: angularSpeed = 0.7
        }
        phase += dt * angularSpeed
        if mood == .transcribing {
            orbitAngle += dt * 2.5
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layoutBlobs(size: min(bounds.width, bounds.height))
        CATransaction.commit()
    }
}

// MARK: - Liquid Glass Floating HUD Controller

final class VoiceHud {
    private let panel: NSPanel
    private let glassContainer: NSView
    private let legacyBackdrop: NSVisualEffectView?
    private let tintLayer = CAGradientLayer()
    private let borderLayer = CAShapeLayer()
    private let orbView = SiriOrbView(frame: NSRect(x: 0, y: 0, width: 38, height: 38))
    private let primaryLabel = NSTextField(labelWithString: "")
    private let timerLabel = NSTextField(labelWithString: "00:00")
    private let dividerView = NSView()
    private let escChip = NSView()
    private let escLabel = NSTextField(labelWithString: "Esc")

    private var state: VoiceHudState = .hidden
    private var recordingStart: CFAbsoluteTime?
    private var clockTimer: Timer?
    private var hideWork: DispatchWorkItem?
    private var currentDark = false

    init() {
        panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 58, height: 58),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.ignoresMouseEvents = true

        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            let glass = NSGlassEffectView(frame: NSRect(x: 0, y: 0, width: 58, height: 58))
            glass.cornerRadius = 29
            glassContainer = glass
            legacyBackdrop = nil
        } else {
            let visual = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: 58, height: 58))
            glassContainer = visual
            legacyBackdrop = visual
        }
        #else
        let visual = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: 58, height: 58))
        glassContainer = visual
        legacyBackdrop = visual
        #endif

        setupViews()
    }

    private func setupViews() {
        let root = NSView(frame: NSRect(x: 0, y: 0, width: 58, height: 58))
        root.wantsLayer = true
        root.layer?.masksToBounds = false
        panel.contentView = root

        let inner = NSView(frame: root.bounds)
        inner.wantsLayer = true
        inner.layer?.masksToBounds = false

        if let visual = legacyBackdrop {
            visual.state = .active
            visual.blendingMode = .behindWindow
            visual.material = .hudWindow
            visual.wantsLayer = true
            visual.layer?.masksToBounds = true
            root.addSubview(visual)

            tintLayer.startPoint = CGPoint(x: 0.5, y: 1.0)
            tintLayer.endPoint = CGPoint(x: 0.5, y: 0.0)
            visual.layer?.addSublayer(tintLayer)

            borderLayer.fillColor = NSColor.clear.cgColor
            borderLayer.lineWidth = 1.25
            visual.layer?.addSublayer(borderLayer)

            root.addSubview(inner)
        } else {
            #if compiler(>=6.2)
            if #available(macOS 26.0, *), let glass = glassContainer as? NSGlassEffectView {
                glass.contentView = inner
                root.addSubview(glass)
            }
            #endif
        }

        inner.addSubview(orbView)

        primaryLabel.font = .systemFont(ofSize: 13.5, weight: .medium)
        primaryLabel.lineBreakMode = .byTruncatingHead
        primaryLabel.maximumNumberOfLines = 1
        primaryLabel.usesSingleLineMode = true
        inner.addSubview(primaryLabel)

        timerLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        timerLabel.alignment = .right
        inner.addSubview(timerLabel)

        dividerView.wantsLayer = true
        inner.addSubview(dividerView)

        escChip.wantsLayer = true
        escChip.layer?.cornerRadius = 9
        escChip.layer?.borderWidth = 0.75
        escLabel.font = .systemFont(ofSize: 10.5, weight: .medium)
        escLabel.alignment = .center
        escChip.addSubview(escLabel)
        inner.addSubview(escChip)
    }

    func setLevel(_ level: Float) {
        orbView.setLevel(level)
    }

    func show(_ next: VoiceHudState, brief: Bool = false) {
        hideWork?.cancel()
        hideWork = nil

        if next == .hidden {
            hide()
            return
        }

        let wasHidden = (state == .hidden)
        state = next

        // Start or stop elapsed recording timer cleanly
        switch next {
        case .listening, .preview:
            if recordingStart == nil {
                recordingStart = CFAbsoluteTimeGetCurrent()
                updateTimerText()
                startClock()
            }
        case .waking:
            recordingStart = nil
            stopClock()
        case .transcribing, .error, .warning, .hidden:
            stopClock()
        }

        let screen = activeScreen()
        currentDark = isDarkAppearance()
        applyThemeAndContent(for: next, dark: currentDark)

        let targetSize = measureSize(for: next)
        let targetFrame = anchoredFrame(size: targetSize, on: screen)

        if wasHidden {
            panel.setFrame(targetFrame, display: false)
            layoutSubviews(for: next, in: NSRect(origin: .zero, size: targetSize))
            panel.alphaValue = 0
            panel.orderFrontRegardless()
            orbView.startAnimating(on: screen)
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0.08 : 0.18
                ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1.0, 0.36, 1.0)
                panel.animator().alphaValue = 1
            }
        } else {
            let duration: TimeInterval = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0.08 : 0.22
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = duration
                ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1.0, 0.36, 1.0)
                panel.animator().setFrame(targetFrame, display: true)
            }
            layoutSubviews(for: next, in: NSRect(origin: .zero, size: targetSize))
            orbView.startAnimating(on: screen)
        }

        if brief {
            let work = DispatchWorkItem { [weak self] in
                self?.hide()
            }
            hideWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 4.0, execute: work)
        }
    }

    func hide() {
        hideWork?.cancel()
        hideWork = nil
        stopClock()
        recordingStart = nil
        state = .hidden
        orbView.stopAnimating()
        panel.orderOut(nil)
    }

    private func startClock() {
        guard clockTimer == nil else { return }
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            self?.updateTimerText()
        }
        RunLoop.main.add(timer, forMode: .common)
        clockTimer = timer
    }

    private func stopClock() {
        clockTimer?.invalidate()
        clockTimer = nil
    }

    private func updateTimerText() {
        guard let start = recordingStart else { return }
        let elapsed = max(0, Int(CFAbsoluteTimeGetCurrent() - start))
        timerLabel.stringValue = String(format: "%02d:%02d", elapsed / 60, elapsed % 60)
    }

    private func activeScreen() -> NSScreen? {
        NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main
    }

    private func isDarkAppearance() -> Bool {
        let match = NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua])
        return match == .darkAqua
    }

    private func applyThemeAndContent(for state: VoiceHudState, dark: Bool) {
        if let visual = legacyBackdrop {
            visual.material = dark ? .hudWindow : .popover
            visual.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            if dark {
                tintLayer.colors = [
                    NSColor(calibratedRed: 0.16, green: 0.18, blue: 0.25, alpha: 0.62).cgColor,
                    NSColor(calibratedRed: 0.08, green: 0.09, blue: 0.13, alpha: 0.74).cgColor,
                ]
            } else {
                tintLayer.colors = [
                    NSColor(calibratedRed: 1.0, green: 1.0, blue: 1.0, alpha: 0.64).cgColor,
                    NSColor(calibratedRed: 0.94, green: 0.96, blue: 0.99, alpha: 0.52).cgColor,
                ]
            }
        } else {
            #if compiler(>=6.2)
            if #available(macOS 26.0, *), let glass = glassContainer as? NSGlassEffectView {
                switch state {
                case .error:
                    glass.tintColor = NSColor(calibratedRed: 0.96, green: 0.25, blue: 0.37, alpha: 0.18)
                case .warning:
                    glass.tintColor = NSColor(calibratedRed: 0.96, green: 0.62, blue: 0.05, alpha: 0.18)
                default:
                    glass.tintColor = nil
                }
            }
            #endif
        }

        let primaryColor = dark
            ? NSColor.white.withAlphaComponent(0.95)
            : NSColor(calibratedRed: 0.08, green: 0.09, blue: 0.12, alpha: 0.94)
        let mutedColor = dark
            ? NSColor.white.withAlphaComponent(0.58)
            : NSColor(calibratedRed: 0.29, green: 0.33, blue: 0.39, alpha: 0.72)

        primaryLabel.textColor = primaryColor
        timerLabel.textColor = mutedColor
        dividerView.layer?.backgroundColor = (dark ? NSColor.white.withAlphaComponent(0.16) : NSColor.black.withAlphaComponent(0.11)).cgColor
        escChip.layer?.backgroundColor = (dark ? NSColor.white.withAlphaComponent(0.10) : NSColor.black.withAlphaComponent(0.06)).cgColor
        escChip.layer?.borderColor = (dark ? NSColor.white.withAlphaComponent(0.16) : NSColor.black.withAlphaComponent(0.08)).cgColor
        escLabel.textColor = mutedColor

        switch state {
        case .waking:
            orbView.setMood(.waking)
            borderLayer.strokeColor = (dark ? NSColor.white.withAlphaComponent(0.28) : NSColor.white.withAlphaComponent(0.92)).cgColor
            primaryLabel.isHidden = true
            timerLabel.isHidden = true
            dividerView.isHidden = true
            escChip.isHidden = true

        case .listening(let hint):
            orbView.setMood(.listening)
            borderLayer.strokeColor = (dark ? NSColor.white.withAlphaComponent(0.26) : NSColor.white.withAlphaComponent(0.90)).cgColor
            primaryLabel.stringValue = "正在聆听"
            primaryLabel.maximumNumberOfLines = 1
            primaryLabel.usesSingleLineMode = true
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false
            timerLabel.isHidden = false
            let showEsc = !hint.isEmpty
            dividerView.isHidden = !showEsc
            escChip.isHidden = !showEsc
            escLabel.stringValue = hint

        case .preview(let text):
            orbView.setMood(.speaking)
            borderLayer.strokeColor = (dark ? NSColor.white.withAlphaComponent(0.28) : NSColor.white.withAlphaComponent(0.92)).cgColor
            primaryLabel.stringValue = text
            primaryLabel.isHidden = false
            timerLabel.isHidden = false
            dividerView.isHidden = false
            escChip.isHidden = true

        case .transcribing:
            orbView.setMood(.transcribing)
            borderLayer.strokeColor = (dark ? NSColor.white.withAlphaComponent(0.28) : NSColor.white.withAlphaComponent(0.92)).cgColor
            primaryLabel.stringValue = "正在转写…"
            primaryLabel.maximumNumberOfLines = 1
            primaryLabel.usesSingleLineMode = true
            primaryLabel.isHidden = false
            timerLabel.isHidden = true
            dividerView.isHidden = true
            escChip.isHidden = true

        case .error(let message):
            orbView.setMood(.error)
            borderLayer.strokeColor = NSColor(calibratedRed: 0.96, green: 0.25, blue: 0.37, alpha: dark ? 0.48 : 0.38).cgColor
            primaryLabel.stringValue = message
            primaryLabel.maximumNumberOfLines = 1
            primaryLabel.usesSingleLineMode = true
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false
            timerLabel.isHidden = true
            dividerView.isHidden = true
            escChip.isHidden = true

        case .warning(let message):
            orbView.setMood(.warning)
            borderLayer.strokeColor = NSColor(calibratedRed: 0.96, green: 0.62, blue: 0.05, alpha: dark ? 0.48 : 0.38).cgColor
            primaryLabel.stringValue = message
            primaryLabel.maximumNumberOfLines = 1
            primaryLabel.usesSingleLineMode = true
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false
            timerLabel.isHidden = true
            dividerView.isHidden = true
            escChip.isHidden = true

        case .hidden:
            break
        }
    }

    private func measureTextWidth(_ text: String, font: NSFont) -> CGFloat {
        ceil((text as NSString).size(withAttributes: [.font: font]).width) + 6
    }

    private func measureSize(for state: VoiceHudState) -> NSSize {
        let font = primaryLabel.font ?? .systemFont(ofSize: 13.5, weight: .medium)
        switch state {
        case .waking:
            return NSSize(width: 58, height: 58)

        case .listening(let hint):
            let textW = measureTextWidth("正在聆听", font: font)
            let escW: CGFloat = hint.isEmpty ? 0 : (11 + 1 + 10 + max(30, measureTextWidth(hint, font: escLabel.font!) + 14))
            // left 9 + orb 34 + gap 10 + text + gap 10 + timer 38 + esc + right 12
            let width = max(176, 9 + 34 + 10 + textW + 10 + 38 + escW + 12)
            return NSSize(width: width, height: 48)

        case .preview(let text):
            let singleW = measureTextWidth(text, font: font)
            let maxSingleTextW: CGFloat = 310
            if singleW <= maxSingleTextW {
                primaryLabel.maximumNumberOfLines = 1
                primaryLabel.usesSingleLineMode = true
                primaryLabel.lineBreakMode = .byTruncatingHead
                let w = max(248, min(444, 9 + 34 + 11 + singleW + 12 + 1 + 10 + 38 + 16))
                return NSSize(width: w, height: 50)
            } else {
                primaryLabel.maximumNumberOfLines = 2
                primaryLabel.usesSingleLineMode = false
                primaryLabel.lineBreakMode = .byTruncatingHead
                return NSSize(width: 456, height: 68)
            }

        case .transcribing:
            let textW = measureTextWidth("正在转写…", font: font)
            return NSSize(width: max(156, 9 + 32 + 11 + textW + 18), height: 48)

        case .error(let msg), .warning(let msg):
            let textW = min(420, measureTextWidth(msg, font: font))
            return NSSize(width: max(196, 9 + 32 + 11 + textW + 20), height: 48)

        case .hidden:
            return NSSize(width: 58, height: 58)
        }
    }

    private func anchoredFrame(size: NSSize, on screen: NSScreen?) -> NSRect {
        guard let visible = screen?.visibleFrame else {
            return NSRect(origin: .zero, size: size)
        }
        return NSRect(
            x: round(visible.midX - size.width / 2),
            y: round(visible.minY + 42),
            width: size.width,
            height: size.height
        )
    }

    private func layoutSubviews(for state: VoiceHudState, in bounds: NSRect) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)

        let radius: CGFloat = bounds.height > 58 ? 24 : bounds.height / 2
        glassContainer.frame = bounds
        if let visual = legacyBackdrop {
            visual.layer?.cornerRadius = radius
            tintLayer.frame = visual.bounds
            let inset = borderLayer.lineWidth / 2
            borderLayer.frame = visual.bounds
            borderLayer.path = CGPath(
                roundedRect: visual.bounds.insetBy(dx: inset, dy: inset),
                cornerWidth: max(0, radius - inset),
                cornerHeight: max(0, radius - inset),
                transform: nil
            )
            orbView.superview?.frame = bounds
        } else {
            #if compiler(>=6.2)
            if #available(macOS 26.0, *), let glass = glassContainer as? NSGlassEffectView {
                glass.cornerRadius = radius
                glass.contentView?.frame = glass.bounds
            }
            #endif
        }

        switch state {
        case .waking:
            let s: CGFloat = 38
            orbView.frame = NSRect(x: (bounds.width - s) / 2, y: (bounds.height - s) / 2, width: s, height: s)

        case .listening(let hint):
            let orbS: CGFloat = 34
            orbView.frame = NSRect(x: 9, y: (bounds.height - orbS) / 2, width: orbS, height: orbS)

            let textY = round((bounds.height - 19) / 2)
            let showEsc = !hint.isEmpty
            let escW: CGFloat = showEsc ? max(30, measureTextWidth(hint, font: escLabel.font!) + 14) : 0
            let rightEdge = bounds.width - 12

            if showEsc {
                let chipH: CGFloat = 19
                escChip.frame = NSRect(x: rightEdge - escW, y: round((bounds.height - chipH) / 2), width: escW, height: chipH)
                escLabel.frame = NSRect(x: 0, y: 2, width: escW, height: 15)
                dividerView.frame = NSRect(x: escChip.frame.minX - 10, y: round((bounds.height - 14) / 2), width: 1, height: 14)
                timerLabel.frame = NSRect(x: dividerView.frame.minX - 48, y: round((bounds.height - 16) / 2), width: 38, height: 16)
            } else {
                timerLabel.frame = NSRect(x: rightEdge - 38, y: round((bounds.height - 16) / 2), width: 38, height: 16)
            }

            let textX = orbView.frame.maxX + 10
            primaryLabel.frame = NSRect(x: textX, y: textY, width: max(40, timerLabel.frame.minX - textX - 8), height: 19)

        case .preview:
            let orbS: CGFloat = 34
            orbView.frame = NSRect(x: 9, y: round((bounds.height - orbS) / 2), width: orbS, height: orbS)

            let timerW: CGFloat = 38
            timerLabel.frame = NSRect(x: bounds.width - 16 - timerW, y: round((bounds.height - 16) / 2), width: timerW, height: 16)
            dividerView.frame = NSRect(x: timerLabel.frame.minX - 10, y: round((bounds.height - 15) / 2), width: 1, height: 15)

            let textX = orbView.frame.maxX + 11
            let textW = max(60, dividerView.frame.minX - textX - 11)
            let textH: CGFloat = bounds.height > 58 ? 40 : 20
            primaryLabel.frame = NSRect(x: textX, y: round((bounds.height - textH) / 2), width: textW, height: textH)

        case .transcribing, .error, .warning:
            let orbS: CGFloat = 32
            orbView.frame = NSRect(x: 9, y: round((bounds.height - orbS) / 2), width: orbS, height: orbS)
            let textX = orbView.frame.maxX + 11
            primaryLabel.frame = NSRect(x: textX, y: round((bounds.height - 19) / 2), width: max(40, bounds.width - textX - 16), height: 19)

        case .hidden:
            break
        }

        CATransaction.commit()
    }
}
