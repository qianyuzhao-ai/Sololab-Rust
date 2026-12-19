import AppKit
import QuartzCore
import MetalKit

// Downward-extending macOS Notch Voice HUD for global dictation.
// Shares the obsidian-to-frosted-glass NotchSurfaceView material with Usage,
// strictly preempts Usage when active, and renders a restrained liquid-glass
// orb with audio-responsive breathing and refraction.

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

// MARK: - Voice orb

// Sample the original glass artwork with a travelling wave. The falloff
// pins the optical rim, so only the light inside the sphere bends.
private final class OrbWave {
    private static let source = """
    #include <metal_stdlib>
    using namespace metal;

    struct Vertex { float4 position [[position]]; float2 uv; };

    vertex Vertex orbVertex(uint id [[vertex_id]]) {
        float2 uv = float2((id << 1) & 2, id & 2);
        return {float4(uv * float2(2, -2) + float2(-1, 1), 0, 1), uv};
    }

    fragment float4 wave(Vertex in [[stage_in]], texture2d<float> artwork [[texture(0)]],
                         constant float4 &params [[buffer(0)]]) {
        constexpr sampler linearFilter(coord::normalized, address::clamp_to_edge, filter::linear);
        float2 uv = in.uv;
        float x = uv.x - 0.5;
        float phase = params.x;
        float edge = 1.0 - smoothstep(0.26, 0.48, distance(uv, float2(0.5)));
        float pulse = 0.76 * sin(9.5 * x - phase) + 0.24 * sin(16.0 * x - 1.43 * phase + 0.8);
        uv.y -= params.y * pulse * edge;
        return artwork.sample(linearFilter, params.z + params.w * uv);
    }
    """

    let layer = CAMetalLayer()
    private let queue: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState
    private let artwork: MTLTexture
    private let crop: CGRect

    init?(image: CGImage, crop: CGRect) {
        guard let device = MTLCreateSystemDefaultDevice(),
              let queue = device.makeCommandQueue(),
              let library = try? device.makeLibrary(source: Self.source, options: nil),
              let artwork = try? MTKTextureLoader(device: device).newTexture(
                cgImage: image, options: [.SRGB: false]) else { return nil }
        let descriptor = MTLRenderPipelineDescriptor()
        descriptor.vertexFunction = library.makeFunction(name: "orbVertex")
        descriptor.fragmentFunction = library.makeFunction(name: "wave")
        descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
        guard let pipeline = try? device.makeRenderPipelineState(descriptor: descriptor) else { return nil }
        self.queue = queue
        self.pipeline = pipeline
        self.artwork = artwork
        self.crop = crop
        layer.device = device
        layer.pixelFormat = .bgra8Unorm
        layer.isHidden = true
    }

    func draw(phase: CGFloat, amplitude: CGFloat) {
        guard amplitude > 0, !layer.bounds.isEmpty else {
            layer.isHidden = true
            return
        }
        guard let buffer = queue.makeCommandBuffer(), let drawable = layer.nextDrawable() else { return }
        let pass = MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture = drawable.texture
        pass.colorAttachments[0].loadAction = .dontCare
        pass.colorAttachments[0].storeAction = .store
        guard let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else { return }
        var params = SIMD4<Float>(Float(phase), Float(amplitude), Float(crop.minX), Float(crop.width))
        encoder.setRenderPipelineState(pipeline)
        encoder.setFragmentTexture(artwork, index: 0)
        encoder.setFragmentBytes(&params, length: MemoryLayout.size(ofValue: params), index: 0)
        encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        encoder.endEncoding()
        buffer.present(drawable)
        buffer.commit()
        layer.isHidden = false
    }
}

final class VoiceOrbView: NSView {
    private let sphereLayer = CALayer()
    private var wave: OrbWave?
    private var wavePhase: CGFloat = 0
    private let glyphLayer = CAShapeLayer()

    private var mood: OrbMood = .waking
    private var targetLevel: CGFloat = 0
    private var smoothLevel: CGFloat = 0
    private var breathPhase: CGFloat = 0
    private var activity: CGFloat = 0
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
        // The 512 px icon contains a 330 px glass sphere on a square tile.
        // Inset one pixel inside the rim to exclude the tile from sampling.
        let inset: CGFloat = 92 / 512
        sphereLayer.contentsRect = CGRect(x: inset, y: inset, width: 1 - 2 * inset, height: 1 - 2 * inset)
        sphereLayer.minificationFilter = .trilinear
        sphereLayer.backgroundColor = SoloLabTheme.dark.bgRaised.cgColor
        if let url = Bundle.main.url(forResource: "VoiceOrb", withExtension: "png"),
           let image = NSImage(contentsOf: url)?.cgImage(forProposedRect: nil, context: nil, hints: nil) {
            sphereLayer.contents = image
            if let renderer = OrbWave(image: image, crop: sphereLayer.contentsRect) {
                wave = renderer
                sphereLayer.addSublayer(renderer.layer)
            }
        }
        root.addSublayer(sphereLayer)

        glyphLayer.fillColor = NSColor.clear.cgColor
        glyphLayer.strokeColor = NSColor.white.cgColor
        glyphLayer.lineCap = .round
        glyphLayer.lineJoin = .round
        glyphLayer.isHidden = true
        sphereLayer.addSublayer(glyphLayer)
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

        wave?.layer.frame = sphereLayer.bounds
        wave?.layer.drawableSize = CGSize(width: 2 * s, height: 2 * s)

        updateGlyphPath(size: s)
        updateMotion()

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

        updateMotion()
        if next == .transcribing { targetLevel = 0 }
        glyphLayer.isHidden = next != .error && next != .warning
        if !glyphLayer.isHidden {
            let tint = next == .error ? SoloLabTheme.dark.statusError : SoloLabTheme.dark.statusWarning
            glyphLayer.backgroundColor = tint.blended(withFraction: 0.65, of: .black)?.withAlphaComponent(0.8).cgColor
            updateGlyphPath(size: min(bounds.width, bounds.height))
        }
        CATransaction.commit()
    }

    private func updateGlyphPath(size: CGFloat) {
        guard size > 0 else { return }
        // Keep the glass visible around the status glyph.
        let s = size * 0.52
        let inset = (size - s) / 2
        glyphLayer.frame = CGRect(x: inset, y: inset, width: s, height: s)
        glyphLayer.cornerRadius = s / 2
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

    private func updateMotion() {
        let strength = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : activity
        let breath = sin(breathPhase)
        let scale = 1 + strength * (-0.065 + 0.09 * breath + 0.13 * smoothLevel)
        sphereLayer.transform = CATransform3DMakeScale(scale, scale, 1)

        let restingAmplitude: CGFloat = mood == .transcribing ? 0.09 : 0.045
        wave?.draw(phase: wavePhase, amplitude: strength * (restingAmplitude + 0.135 * smoothLevel))
    }

    func startAnimating(on screen: NSScreen?) {
        guard !animating else { return }
        animating = true
        lastTick = CACurrentMediaTime()

        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            updateMotion()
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
        activity = 0
        breathPhase = 0
        wavePhase = 0
    }

    @available(macOS 14.0, *)
    @objc private func handleDisplayLink(_ link: CADisplayLink) {
        stepFrame(now: link.timestamp)
    }

    private func stepFrame(now: CFTimeInterval) {
        let dt = CGFloat(min(max(now - lastTick, 0.001), 0.05))
        lastTick = now

        let rate: CGFloat = targetLevel > smoothLevel ? 22 : 7
        smoothLevel += (targetLevel - smoothLevel) * (1 - exp(-dt * rate))

        wavePhase += dt * ((mood == .transcribing ? 5.0 : 2.7) + 5.5 * smoothLevel)
        let period: CGFloat
        switch mood {
        case .waking, .listening: period = 2.6
        case .speaking: period = 2.1 - 0.55 * smoothLevel
        case .transcribing: period = 1.55
        case .copied, .error, .warning: period = 0
        }
        // Keep phase continuous through recording and transcription, then
        // ease the sphere back to the unmodified artwork on completion.
        if period > 0 {
            breathPhase += dt * 2 * .pi / period
            activity += (1 - activity) * (1 - exp(-dt * 12))
        } else {
            activity *= exp(-dt * 14)
            if activity < 0.005 { stopAnimating() }
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        updateMotion()
        CATransaction.commit()
    }
}

// MARK: - Downward-Extending Notch Voice HUD Controller

private final class VoiceButton: NSButton {
    private let primary: Bool
    private var hovered = false { didSet { needsDisplay = true } }
    private var actionLabel = NSAttributedString(string: "")
    private var hint = NSAttributedString(string: "")

    var preferredWidth: CGFloat {
        ceil(actionLabel.size().width) + 24 + (hint.length == 0 ? 0 : ceil(hint.size().width) + 18)
    }

    init(primary: Bool) {
        self.primary = primary
        super.init(frame: .zero)
        isBordered = false
        setButtonType(.momentaryChange)
        refusesFirstResponder = true
        addTrackingArea(NSTrackingArea(rect: .zero,
            options: [.activeAlways, .inVisibleRect, .mouseEnteredAndExited],
            owner: self, userInfo: nil))
    }

    required init?(coder: NSCoder) { fatalError() }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseEntered(with event: NSEvent) { hovered = true }
    override func mouseExited(with event: NSEvent) { hovered = false }

    func configure(_ label: String, shortcut: String = "") {
        let theme = SoloLabTheme.dark
        let color = primary ? theme.onAction : theme.textPrimary
        actionLabel = NSAttributedString(string: label, attributes: [
            .font: NSFont.systemFont(ofSize: SoloLabTheme.fontUI, weight: .medium),
            .foregroundColor: color
        ])
        hint = NSAttributedString(string: shortcut, attributes: [
            .font: NSFont.systemFont(ofSize: SoloLabTheme.fontMeta, weight: .medium),
            .foregroundColor: color.withAlphaComponent(0.82)
        ])
        let text = NSMutableAttributedString(attributedString: actionLabel)
        if !shortcut.isEmpty {
            text.append(NSAttributedString(string: " "))
            text.append(hint)
        }
        attributedTitle = text
        setAccessibilityLabel(shortcut.isEmpty ? label : "\(label)，\(shortcut)")
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        let theme = SoloLabTheme.dark
        let radius = SoloLabTheme.radiusControl
        let shape = NSBezierPath(roundedRect: bounds.insetBy(dx: 0, dy: 2),
                                 xRadius: radius, yRadius: radius)
        let fill = primary
            ? theme.action.withAlphaComponent(isHighlighted ? 0.76 : hovered ? 1 : 0.94)
            : (isHighlighted ? theme.borderDefault : hovered ? theme.bgPress : theme.bgSubtle)
        fill.setFill()
        shape.fill()

        // Keep the action legible even when a custom shortcut is too long.
        let labelSize = actionLabel.size()
        let hintSize = hint.size()
        let showHint = hint.length > 0 && labelSize.width + hintSize.width + 32 <= bounds.width
        let width = labelSize.width + (showHint ? hintSize.width + 18 : 0)
        let x = round(bounds.midX - width / 2)
        actionLabel.draw(at: NSPoint(x: x, y: round(bounds.midY - labelSize.height / 2)))
        if showHint {
            let key = NSRect(x: x + ceil(labelSize.width) + 8, y: bounds.midY - 9,
                             width: ceil(hintSize.width) + 10, height: 18)
            (primary ? theme.onAction : theme.textPrimary).withAlphaComponent(0.09).setFill()
            NSBezierPath(roundedRect: key, xRadius: radius / 2, yRadius: radius / 2).fill()
            hint.draw(at: NSPoint(x: key.minX + 5, y: round(key.midY - hintSize.height / 2)))
        }
    }
}

final class VoiceHud {
    private static let bodyHeight: CGFloat = 160
    private let panel: NSPanel
    private let surface: NotchSurfaceView
    private let content = NSView()
    private let orb = VoiceOrbView(frame: .zero)
    private let heading = NSTextField(labelWithString: "")
    private let recordingDot = NSView()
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
        let initial = NSRect(x: 0, y: 0, width: 460, height: NotchMetrics.defaultTopBand + Self.bodyHeight)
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
        recordingDot.wantsLayer = true
        recordingDot.layer?.cornerRadius = 3
        recordingDot.layer?.backgroundColor = SoloLabTheme.dark.statusError.cgColor
        recordingDot.setAccessibilityElement(false)
        content.addSubview(recordingDot)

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
        let size = NSSize(width: 460, height: band + Self.bodyHeight)
        let frame = NotchMetrics.anchoredFrame(size: size, on: screen)
        surface.place(in: frame)
        if opening { surface.updateMaterial() }
        updateContent(next, width: frame.width)
        state = next
        if opening {
            let width = NotchMetrics.hardwareNotchWidth(for: screen) + 2 * NotchMetrics.earWidth
            let start = NSRect(x: surface.bounds.midX - width / 2, y: surface.bounds.maxY - band, width: width, height: band)
            surface.reveal(from: NotchMetrics.notchPath(in: start, bottomRadius: 12))
            panel.orderFrontRegardless()
        }
        orb.startAnimating(on: screen)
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
        guard isVisible else { return }
        hideWork?.cancel()
        stopClock()
        state = .hidden
        surface.collapse { [weak self] in
            self?.transcript.string = ""
            self?.orb.stopAnimating()
            NotchPeekController.shared.setVoiceVisible(false)
        }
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
        recordingDot.isHidden = timerLabel.isHidden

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
        let diameter = min(96, max(0, width - 2 * left - 264))
        let x = left + diameter + 22
        let column = right - x
        orb.frame = NSRect(x: left, y: (Self.bodyHeight - diameter) / 2, width: diameter, height: diameter)
        let timeWidth = max(40, ceil(timerLabel.intrinsicContentSize.width))
        heading.frame = NSRect(x: x - 2, y: 126, width: column - timeWidth - 14, height: 20)
        timerLabel.frame = NSRect(x: right - timeWidth + 2, y: 127, width: timeWidth, height: 18)
        recordingDot.frame = NSRect(x: right - timeWidth - 10, y: 134, width: 6, height: 6)
        scroll.frame = NSRect(x: x, y: 60, width: column, height: 60)
        if case .recording(let text, let toggle, _) = next {
            updateRecording(text: text, shortcut: toggle)
        } else {
            displayText(body, followEnd: followEnd)
        }

        let gap: CGFloat = 8
        let available = column - gap
        let preferred = max(primary.preferredWidth, round(available * 0.56))
        let buttonWidth = min(preferred, available - min(exit.preferredWidth, available * 0.44))
        primary.frame = NSRect(x: x, y: 14, width: buttonWidth, height: 40)
        exit.frame = NSRect(x: primary.isHidden ? x : x + buttonWidth + gap, y: 14,
                            width: primary.isHidden ? column : available - buttonWidth, height: 40)
    }

    private func updateRecording(text: String, shortcut: String) {
        orb.setMood(text.isEmpty ? .listening : .speaking)
        let prompt = shortcut.isEmpty ? "说完后，点击「结束录制」。" : "说完后，再按 \(shortcut) 结束录制。"
        let body = text.isEmpty ? prompt : text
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
