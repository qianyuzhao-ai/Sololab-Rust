import AppKit
import QuartzCore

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

final class VoiceOrbView: NSView {
    private let sphereLayer = CALayer()
    private let refraction = CALayer()
    private let blend = CAGradientLayer()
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
           let image = NSImage(contentsOf: url) {
            sphereLayer.contents = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
        }
        root.addSublayer(sphereLayer)

        // Move the original light band inside the glass. Fade the moving
        // texture into the stationary rim so its outer silhouette stays round.
        refraction.contents = sphereLayer.contents
        refraction.contentsRect = sphereLayer.contentsRect
        refraction.minificationFilter = .trilinear
        blend.type = .radial
        blend.startPoint = CGPoint(x: 0.5, y: 0.5)
        blend.endPoint = CGPoint(x: 1, y: 1)
        blend.colors = [NSColor.black.cgColor, NSColor.black.cgColor, NSColor.clear.cgColor]
        blend.locations = [0, 0.62, 0.93]
        refraction.mask = blend
        sphereLayer.addSublayer(refraction)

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

        refraction.bounds = sphereLayer.bounds
        refraction.position = CGPoint(x: s / 2, y: s / 2)
        blend.frame = refraction.bounds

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

    private func updateMotion() {
        let strength = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : activity
        let wave = sin(breathPhase)
        let scale = 1 + strength * (-0.04 + 0.06 * wave + 0.095 * smoothLevel)
        sphereLayer.transform = CATransform3DMakeScale(scale, scale, 1)

        let sway = sin(breathPhase * 0.5) * (0.12 + smoothLevel * 0.12)
        let lift = sphereLayer.bounds.height * (0.036 * cos(breathPhase) + 0.025 * smoothLevel)
        var motion = CATransform3DMakeTranslation(0, lift * strength, 0)
        motion = CATransform3DRotate(motion, sway * strength, 0, 0, 1)
        refraction.transform = CATransform3DScale(motion, 1, 1 + 0.14 * wave * strength, 1)
        refraction.opacity = Float(strength)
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
    }

    @available(macOS 14.0, *)
    @objc private func handleDisplayLink(_ link: CADisplayLink) {
        stepFrame(now: link.timestamp)
    }

    private func stepFrame(now: CFTimeInterval) {
        let dt = CGFloat(min(max(now - lastTick, 0.001), 0.05))
        lastTick = now

        let rate: CGFloat = targetLevel > smoothLevel ? 18 : 6.5
        smoothLevel += (targetLevel - smoothLevel) * (1 - exp(-dt * rate))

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
    private let orb = VoiceOrbView(frame: .zero)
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
