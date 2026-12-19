import AppKit
import QuartzCore

// Downward-extending macOS Notch Voice HUD for global dictation.
// Shares the obsidian-to-frosted-glass NotchSurfaceView material with Usage,
// strictly preempts Usage when active, and renders a restrained liquid-glass
// Siri orb with pure physical scale breathing (synced to ProMotion up to 120Hz).

@_silgen_name("sololab_hide_usage_panel")
private func sololabHideUsagePanel()

enum VoiceHudState: Equatable {
    case hidden
    case waking
    case listening(cancelHint: String)
    case preview(text: String)
    case transcribing
    case copied(text: String)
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
    // Subtle upper specular dome crescent
    ctx.saveGState()
    let domeRect = CGRect(x: s * 0.14, y: s * 0.56, width: s * 0.72, height: s * 0.38)
    ctx.addEllipse(in: domeRect)
    ctx.clip()
    let domeColors: [CGColor] = [
        CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.64])!,
        CGColor(colorSpace: colorSpace, components: [1, 1, 1, 0.14])!,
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

    // Crisp subtle bottom internal bounce
    ctx.saveGState()
    let causticRect = CGRect(x: s * 0.20, y: s * 0.05, width: s * 0.60, height: s * 0.18)
    ctx.addEllipse(in: causticRect)
    ctx.clip()
    let causticColors: [CGColor] = [
        CGColor(colorSpace: colorSpace, components: [0.68, 0.86, 1.0, 0.32])!,
        CGColor(colorSpace: colorSpace, components: [0.68, 0.86, 1.0, 0.0])!,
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
        rimLayer.lineWidth = 1.0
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
            glyphLayer.isHidden = false
            updateGlyphPath(size: min(bounds.width, bounds.height))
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
        if mood == .copied {
            glyphLayer.lineWidth = max(2.0, s * 0.08)
            p.move(to: CGPoint(x: s * 0.30, y: s * 0.50))
            p.addLine(to: CGPoint(x: s * 0.44, y: s * 0.36))
            p.addLine(to: CGPoint(x: s * 0.72, y: s * 0.64))
        } else if mood == .error {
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
                breathScale = 0.99 + sine * 0.05
            case .listening:
                breathScale = 0.995 + sine * 0.095 + smoothLevel * 0.08
            case .speaking:
                breathScale = 1.01 + sine * 0.15 + smoothLevel * 0.14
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

final class VoiceHud {
    private let panel: NSPanel
    private let surface: NotchSurfaceView
    private let contentLayer = NSView()
    private let orbView = SiriOrbView(frame: NSRect(x: 0, y: 0, width: 30, height: 30))
    private let primaryLabel = NSTextField(labelWithString: "")
    private let statusPill = NSView()
    private let statusPillLabel = NSTextField(labelWithString: "已复制到剪贴板")
    private let timerLabel = NSTextField(labelWithString: "00:00")
    private let dividerView = NSView()
    private let escChip = NSView()
    private let escLabel = NSTextField(labelWithString: "Esc")
    private let copyButton = NSButton(title: "复制", target: nil, action: nil)
    private let closeButton = NSButton(title: "×", target: nil, action: nil)

    private var state: VoiceHudState = .hidden
    private var copiedText: String = ""
    private var currentTopBand: CGFloat = NotchMetrics.defaultTopBand
    private var recordingStart: CFAbsoluteTime?
    private var clockTimer: Timer?
    private var hideWork: DispatchWorkItem?

    var isVisible: Bool { state != .hidden }

    init() {
        let initialRect = NSRect(x: 0, y: 0, width: 276, height: 84)
        panel = NSPanel(
            contentRect: initialRect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = NotchMetrics.windowLevel()
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true

        surface = NotchSurfaceView(frame: NSRect(origin: .zero, size: initialRect.size))
        surface.earWidth = NotchMetrics.earWidth
        surface.bottomRadius = NotchMetrics.bottomRadius
        panel.contentView = surface

        setupViews()
    }

    private func setupViews() {
        contentLayer.wantsLayer = true
        contentLayer.layer?.masksToBounds = false
        surface.addSubview(contentLayer)

        contentLayer.addSubview(orbView)

        primaryLabel.font = .systemFont(ofSize: SoloLabTheme.fontUI, weight: .medium)
        primaryLabel.textColor = SoloLabTheme.dark.textPrimary
        primaryLabel.lineBreakMode = .byTruncatingHead
        primaryLabel.maximumNumberOfLines = 1
        primaryLabel.usesSingleLineMode = true
        contentLayer.addSubview(primaryLabel)

        statusPill.wantsLayer = true
        statusPill.layer?.cornerRadius = 9
        statusPill.layer?.backgroundColor = SoloLabTheme.dark.statusSuccess.withAlphaComponent(0.18).cgColor
        statusPillLabel.font = .systemFont(ofSize: 10.5, weight: .semibold)
        statusPillLabel.textColor = SoloLabTheme.dark.statusSuccess
        statusPillLabel.alignment = .center
        statusPill.addSubview(statusPillLabel)
        statusPill.isHidden = true
        contentLayer.addSubview(statusPill)

        timerLabel.font = .monospacedDigitSystemFont(ofSize: SoloLabTheme.fontCaption, weight: .regular)
        timerLabel.textColor = SoloLabTheme.dark.textSecondary
        timerLabel.alignment = .right
        contentLayer.addSubview(timerLabel)

        dividerView.wantsLayer = true
        dividerView.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.16).cgColor
        contentLayer.addSubview(dividerView)

        escChip.wantsLayer = true
        escChip.layer?.cornerRadius = 6
        escChip.layer?.borderWidth = 0.75
        escChip.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.08).cgColor
        escChip.layer?.borderColor = NSColor.white.withAlphaComponent(0.18).cgColor
        escLabel.font = .monospacedSystemFont(ofSize: 10.5, weight: .medium)
        escLabel.textColor = NSColor.white.withAlphaComponent(0.82)
        escLabel.alignment = .center
        escChip.addSubview(escLabel)
        contentLayer.addSubview(escChip)

        copyButton.isBordered = false
        copyButton.wantsLayer = true
        copyButton.layer?.cornerRadius = 7
        copyButton.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.14).cgColor
        copyButton.font = .systemFont(ofSize: 11.5, weight: .medium)
        copyButton.contentTintColor = .white
        copyButton.target = self
        copyButton.action = #selector(handleCopyClicked)
        copyButton.isHidden = true
        contentLayer.addSubview(copyButton)

        closeButton.isBordered = false
        closeButton.wantsLayer = true
        closeButton.layer?.cornerRadius = 7
        closeButton.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.08).cgColor
        closeButton.font = .systemFont(ofSize: 13, weight: .medium)
        closeButton.contentTintColor = NSColor.white.withAlphaComponent(0.76)
        closeButton.target = self
        closeButton.action = #selector(handleCloseClicked)
        closeButton.isHidden = true
        contentLayer.addSubview(closeButton)
    }

    @objc private func handleCopyClicked() {
        guard !copiedText.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(copiedText, forType: .string)
        statusPillLabel.stringValue = "已复制 ✓"
        copyButton.title = "已复制"
        scheduleAutoHide(after: 2.2)
    }

    @objc private func handleCloseClicked() {
        hide()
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

        // Strict mutual exclusion: Usage info is never shown during voice input.
        sololabHideUsagePanel()
        NotchPeekController.shared.setVoiceVisible(true)

        let wasHidden = (state == .hidden)
        state = next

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
        case .transcribing, .copied, .error, .warning, .hidden:
            stopClock()
        }

        let screen = NotchMetrics.activeScreen()
        currentTopBand = NotchMetrics.topBand(for: screen)
        surface.updateMaterial()
        applyContent(for: next)

        let targetSize = measureSize(for: next)
        let targetFrame = NotchMetrics.anchoredFrame(size: targetSize, on: screen)
        let reduced = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion

        if wasHidden {
            let startHeight = currentTopBand + 6
            let startFrame = NotchMetrics.anchoredFrame(
                size: NSSize(width: targetSize.width, height: startHeight),
                on: screen
            )
            panel.setFrame(reduced ? targetFrame : startFrame, display: false)
            layoutSubviews(for: next, in: NSRect(origin: .zero, size: targetSize))
            panel.alphaValue = reduced ? 1 : 0.01
            panel.orderFrontRegardless()
            orbView.startAnimating(on: screen)

            if !reduced {
                NSAnimationContext.runAnimationGroup { ctx in
                    ctx.duration = 0.24
                    ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1.0, 0.36, 1.0)
                    panel.animator().alphaValue = 1
                    panel.animator().setFrame(targetFrame, display: true)
                }
            }
        } else {
            let duration: TimeInterval = reduced ? 0 : 0.22
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = duration
                ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1.0, 0.36, 1.0)
                panel.animator().setFrame(targetFrame, display: true)
            }
            layoutSubviews(for: next, in: NSRect(origin: .zero, size: targetSize))
            orbView.startAnimating(on: screen)
        }

        if case .copied = next {
            scheduleAutoHide(after: 6.5)
        } else if brief {
            scheduleAutoHide(after: 4.0)
        }
    }

    private func scheduleAutoHide(after seconds: TimeInterval) {
        hideWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.hide()
        }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    func hide() {
        hideWork?.cancel()
        hideWork = nil
        stopClock()
        recordingStart = nil
        copiedText = ""
        state = .hidden
        panel.ignoresMouseEvents = true
        orbView.stopAnimating()
        panel.orderOut(nil)
        NotchPeekController.shared.setVoiceVisible(false)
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

    private func applyContent(for state: VoiceHudState) {
        let theme = SoloLabTheme.dark
        panel.ignoresMouseEvents = true
        surface.rimTintColor = nil
        primaryLabel.textColor = theme.textPrimary
        primaryLabel.toolTip = nil
        statusPill.isHidden = true
        copyButton.isHidden = true
        closeButton.isHidden = true
        timerLabel.isHidden = true
        dividerView.isHidden = true
        escChip.isHidden = true

        switch state {
        case .waking:
            orbView.setMood(.waking)
            primaryLabel.stringValue = "唤醒麦克风…"
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false

        case .listening(let hint):
            orbView.setMood(.listening)
            primaryLabel.stringValue = "正在聆听"
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false
            timerLabel.isHidden = false
            let showEsc = !hint.isEmpty
            dividerView.isHidden = false
            escChip.isHidden = !showEsc
            escLabel.stringValue = hint

        case .preview(let text):
            orbView.setMood(.speaking)
            primaryLabel.stringValue = singleLineText(text)
            primaryLabel.lineBreakMode = .byTruncatingHead
            primaryLabel.isHidden = false
            timerLabel.isHidden = false
            dividerView.isHidden = false
            escChip.isHidden = false
            escLabel.stringValue = "Esc"

        case .transcribing:
            orbView.setMood(.transcribing)
            primaryLabel.stringValue = "正在转写…"
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false

        case .copied(let text):
            copiedText = text
            panel.ignoresMouseEvents = false
            orbView.setMood(.copied)
            surface.rimTintColor = theme.statusSuccess.withAlphaComponent(0.45)
            primaryLabel.stringValue = singleLineText(text)
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.toolTip = text
            primaryLabel.isHidden = false
            statusPillLabel.stringValue = "已入剪贴板"
            statusPill.isHidden = false
            copyButton.title = "复制"
            copyButton.isHidden = false
            closeButton.isHidden = false

        case .error(let message):
            orbView.setMood(.error)
            surface.rimTintColor = theme.statusError.withAlphaComponent(0.50)
            primaryLabel.textColor = theme.statusError
            primaryLabel.stringValue = message
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false

        case .warning(let message):
            orbView.setMood(.warning)
            surface.rimTintColor = theme.statusWarning.withAlphaComponent(0.50)
            primaryLabel.textColor = theme.statusWarning
            primaryLabel.stringValue = message
            primaryLabel.lineBreakMode = .byTruncatingTail
            primaryLabel.isHidden = false

        case .hidden:
            break
        }
    }

    private func singleLineText(_ text: String) -> String {
        text.replacingOccurrences(of: "\r\n", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "\r", with: " ")
    }

    private func measureTextWidth(_ text: String, font: NSFont) -> CGFloat {
        ceil((text as NSString).size(withAttributes: [.font: font]).width) + 6
    }

    private func measureSize(for state: VoiceHudState) -> NSSize {
        let ears = NotchMetrics.earWidth * 2
        let font = primaryLabel.font ?? .systemFont(ofSize: SoloLabTheme.fontUI, weight: .medium)
        let bayHeight: CGFloat = 54

        switch state {
        case .waking:
            return NSSize(width: 248 + ears, height: currentTopBand + bayHeight)

        case .listening(let hint):
            let textW = measureTextWidth("正在聆听", font: font)
            let escW: CGFloat = hint.isEmpty ? 0 : (10 + max(34, measureTextWidth(hint, font: escLabel.font!) + 12))
            let bodyW = max(320, 20 + 30 + 12 + textW + 18 + 1 + 10 + 38 + escW + 20)
            return NSSize(width: bodyW + ears, height: currentTopBand + bayHeight)

        case .preview(let text):
            let textW = measureTextWidth(singleLineText(text), font: font)
            let bodyW = max(360, min(504, 20 + 30 + 12 + textW + 16 + 1 + 10 + 38 + 10 + 34 + 20))
            return NSSize(width: bodyW + ears, height: currentTopBand + bayHeight)

        case .transcribing:
            let textW = measureTextWidth("正在转写…", font: font)
            let bodyW = max(256, 20 + 30 + 12 + textW + 24)
            return NSSize(width: bodyW + ears, height: currentTopBand + bayHeight)

        case .copied(let text):
            let textW = measureTextWidth(singleLineText(text), font: font)
            let bodyW = max(412, min(548, 20 + 28 + 12 + textW + 14 + 66 + 8 + 48 + 6 + 24 + 18))
            return NSSize(width: bodyW + ears, height: currentTopBand + 58)

        case .error(let msg), .warning(let msg):
            let textW = min(440, measureTextWidth(msg, font: font))
            let bodyW = max(296, 20 + 30 + 12 + textW + 24)
            return NSSize(width: bodyW + ears, height: currentTopBand + bayHeight)

        case .hidden:
            return NSSize(width: 248 + ears, height: currentTopBand + bayHeight)
        }
    }

    private func layoutSubviews(for state: VoiceHudState, in bounds: NSRect) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)

        surface.frame = bounds
        contentLayer.frame = bounds

        let ear = NotchMetrics.earWidth
        let bayLeft = ear + 18
        let bayRight = bounds.width - ear - 18
        let bayHeight = bounds.height - currentTopBand
        let bayMidY = round(bayHeight / 2)

        switch state {
        case .waking, .transcribing:
            let orbS: CGFloat = 30
            let textW = measureTextWidth(primaryLabel.stringValue, font: primaryLabel.font!)
            let groupW = orbS + 11 + textW
            let startX = round((bounds.width - groupW) / 2)
            orbView.frame = NSRect(x: startX, y: bayMidY - orbS / 2, width: orbS, height: orbS)
            primaryLabel.frame = NSRect(x: orbView.frame.maxX + 11, y: bayMidY - 10, width: textW, height: 20)

        case .listening(let hint):
            let orbS: CGFloat = 30
            orbView.frame = NSRect(x: bayLeft, y: bayMidY - orbS / 2, width: orbS, height: orbS)

            let showEsc = !hint.isEmpty
            let escW: CGFloat = showEsc ? max(32, measureTextWidth(hint, font: escLabel.font!) + 12) : 0
            var cursorRight = bayRight

            if showEsc {
                let chipH: CGFloat = 20
                escChip.frame = NSRect(x: cursorRight - escW, y: bayMidY - chipH / 2, width: escW, height: chipH)
                escLabel.frame = NSRect(x: 0, y: 2.5, width: escW, height: 15)
                cursorRight = escChip.frame.minX - 8
            }

            let timerW: CGFloat = 38
            timerLabel.frame = NSRect(x: cursorRight - timerW, y: bayMidY - 8, width: timerW, height: 16)
            dividerView.frame = NSRect(x: timerLabel.frame.minX - 10, y: bayMidY - 7, width: 1, height: 14)

            let textX = orbView.frame.maxX + 12
            primaryLabel.frame = NSRect(
                x: textX,
                y: bayMidY - 10,
                width: max(40, dividerView.frame.minX - textX - 10),
                height: 20
            )

        case .preview:
            let orbS: CGFloat = 30
            orbView.frame = NSRect(x: bayLeft, y: bayMidY - orbS / 2, width: orbS, height: orbS)

            let escW: CGFloat = 34
            let chipH: CGFloat = 20
            escChip.frame = NSRect(x: bayRight - escW, y: bayMidY - chipH / 2, width: escW, height: chipH)
            escLabel.frame = NSRect(x: 0, y: 2.5, width: escW, height: 15)

            let timerW: CGFloat = 38
            timerLabel.frame = NSRect(x: escChip.frame.minX - 8 - timerW, y: bayMidY - 8, width: timerW, height: 16)
            dividerView.frame = NSRect(x: timerLabel.frame.minX - 10, y: bayMidY - 7, width: 1, height: 14)

            let textX = orbView.frame.maxX + 12
            primaryLabel.frame = NSRect(
                x: textX,
                y: bayMidY - 10,
                width: max(60, dividerView.frame.minX - textX - 10),
                height: 20
            )

        case .copied:
            let orbS: CGFloat = 28
            orbView.frame = NSRect(x: bayLeft, y: bayMidY - orbS / 2, width: orbS, height: orbS)

            let closeW: CGFloat = 24
            let btnH: CGFloat = 24
            closeButton.frame = NSRect(x: bayRight - closeW, y: bayMidY - btnH / 2, width: closeW, height: btnH)

            let copyW: CGFloat = 46
            copyButton.frame = NSRect(x: closeButton.frame.minX - 6 - copyW, y: bayMidY - btnH / 2, width: copyW, height: btnH)

            let pillW: CGFloat = 66
            let pillH: CGFloat = 18
            statusPill.frame = NSRect(x: copyButton.frame.minX - 8 - pillW, y: bayMidY - pillH / 2, width: pillW, height: pillH)
            statusPillLabel.frame = NSRect(x: 0, y: 2, width: pillW, height: 14)

            let textX = orbView.frame.maxX + 11
            primaryLabel.frame = NSRect(
                x: textX,
                y: bayMidY - 10,
                width: max(60, statusPill.frame.minX - textX - 10),
                height: 20
            )

        case .error, .warning:
            let orbS: CGFloat = 28
            orbView.frame = NSRect(x: bayLeft, y: bayMidY - orbS / 2, width: orbS, height: orbS)
            let textX = orbView.frame.maxX + 11
            primaryLabel.frame = NSRect(
                x: textX,
                y: bayMidY - 10,
                width: max(40, bayRight - textX),
                height: 20
            )

        case .hidden:
            break
        }

        CATransaction.commit()
    }
}
