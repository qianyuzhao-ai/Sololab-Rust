import AppKit

// MARK: - Brief Floating Toast HUD

final class ScreenshotToast {
    static let shared = ScreenshotToast()

    private var panel: NSPanel?
    private var dismissTask: DispatchWorkItem?

    func show(_ message: String, on screen: NSScreen? = nil) {
        dismissTask?.cancel()
        panel?.orderOut(nil)

        let targetScreen = screen ?? NSScreen.main ?? NSScreen.screens.first
        guard let frame = targetScreen?.visibleFrame else { return }

        let font = NSFont.systemFont(ofSize: 13, weight: .medium)
        let textSize = (message as NSString).size(withAttributes: [.font: font])
        let width = max(116, ceil(textSize.width) + 32)
        let height: CGFloat = 36

        let origin = CGPoint(
            x: round(frame.midX - width / 2),
            y: round(frame.minY + 64)
        )

        let p = NSPanel(
            contentRect: NSRect(origin: origin, size: NSSize(width: width, height: height)),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        p.isOpaque = false
        p.backgroundColor = .clear
        p.level = .statusBar
        p.ignoresMouseEvents = true
        p.hasShadow = true
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]

        let container = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: width, height: height))
        container.material = .hudWindow
        container.blendingMode = .behindWindow
        container.state = .active
        container.wantsLayer = true
        container.layer?.cornerRadius = height / 2
        container.layer?.masksToBounds = true
        container.layer?.borderWidth = 0.5
        container.layer?.borderColor = NSColor.white.withAlphaComponent(0.16).cgColor

        let label = NSTextField(labelWithString: message)
        label.font = font
        label.textColor = .labelColor
        label.alignment = .center
        label.frame = NSRect(x: 12, y: (height - ceil(textSize.height)) / 2 - 1, width: width - 24, height: ceil(textSize.height) + 2)
        container.addSubview(label)
        p.contentView = container

        p.alphaValue = 0
        p.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.14
            p.animator().alphaValue = 1
        }
        panel = p

        let task = DispatchWorkItem { [weak self, weak p] in
            guard let p else { return }
            NSAnimationContext.runAnimationGroup({ ctx in
                ctx.duration = 0.22
                p.animator().alphaValue = 0
            }, completionHandler: {
                p.orderOut(nil)
                if self?.panel === p {
                    self?.panel = nil
                }
            })
        }
        dismissTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: task)
    }
}

// MARK: - Floating Pinned Screenshot Window ("贴图")

final class ScreenshotPinManager {
    static let shared = ScreenshotPinManager()
    private var windows: [PinWindow] = []

    func pin(cgImage: CGImage, nsImage: NSImage, screenFrame: CGRect) {
        let win = PinWindow(cgImage: cgImage, nsImage: nsImage, initialFrame: screenFrame) { [weak self] closed in
            self?.windows.removeAll { $0 === closed }
        }
        windows.append(win)
        win.makeKeyAndOrderFront(nil)
    }

    func closeAll() {
        let current = windows
        windows.removeAll()
        for win in current {
            win.closeSilently()
        }
    }
}

private final class PinWindow: NSPanel {
    private let cgImage: CGImage
    private let nsImage: NSImage
    private let baseSize: NSSize
    private var scaleFactor: CGFloat = 1.0
    private var onDismiss: ((PinWindow) -> Void)?
    private let contentHost: PinContentView

    init(
        cgImage: CGImage,
        nsImage: NSImage,
        initialFrame: CGRect,
        onDismiss: @escaping (PinWindow) -> Void
    ) {
        self.cgImage = cgImage
        self.nsImage = nsImage
        self.baseSize = initialFrame.size
        self.onDismiss = onDismiss
        self.contentHost = PinContentView(image: nsImage)

        super.init(
            contentRect: initialFrame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .floating
        isMovableByWindowBackground = true
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        acceptsMouseMovedEvents = true

        contentHost.frame = NSRect(origin: .zero, size: initialFrame.size)
        contentHost.autoresizingMask = [.width, .height]
        contentHost.onZoom = { [weak self] delta in self?.adjustZoom(delta: delta) }
        contentHost.onDoubleClick = { [weak self] in self?.dismiss() }
        contentHost.onCopy = { [weak self] in self?.copyImage() }
        contentHost.onSave = { [weak self] in self?.saveImage() }
        contentHost.onResetZoom = { [weak self] in self?.setZoom(1.0) }
        contentHost.onClose = { [weak self] in self?.dismiss() }
        contentHost.onCloseAll = { ScreenshotPinManager.shared.closeAll() }
        contentView = contentHost
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func keyDown(with event: NSEvent) {
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if event.keyCode == 53 { // Escape
            dismiss()
            return
        }
        if mods == .command {
            switch event.charactersIgnoringModifiers?.lowercased() {
            case "c":
                copyImage()
                return
            case "s":
                saveImage()
                return
            case "w":
                dismiss()
                return
            case "0":
                setZoom(1.0)
                return
            case "=", "+":
                adjustZoom(delta: 0.1)
                return
            case "-":
                adjustZoom(delta: -0.1)
                return
            default:
                break
            }
        }
        super.keyDown(with: event)
    }

    private func adjustZoom(delta: CGFloat) {
        setZoom(max(0.25, min(4.0, scaleFactor + delta)))
    }

    private func setZoom(_ next: CGFloat) {
        guard abs(next - scaleFactor) > 0.005 else { return }
        scaleFactor = next
        let newW = max(36, round(baseSize.width * scaleFactor))
        let newH = max(36, round(baseSize.height * scaleFactor))
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let nextFrame = NSRect(
            x: round(center.x - newW / 2),
            y: round(center.y - newH / 2),
            width: newW,
            height: newH
        )
        setFrame(nextFrame, display: true)
        contentHost.showZoomBadge(percent: Int(round(scaleFactor * 100)))
    }

    private func copyImage() {
        if ScreenshotExporter.copyToPasteboard(cgImage: cgImage, nsImage: nsImage) {
            ScreenshotToast.shared.show("已复制贴图", on: screen)
        }
    }

    private func saveImage() {
        let targetScreen = screen
        ScreenshotExporter.saveWithPanel(cgImage: cgImage) { saved, info in
            if saved {
                ScreenshotToast.shared.show("已保存截图", on: targetScreen)
            } else if let info {
                ScreenshotToast.shared.show(info, on: targetScreen)
            }
        }
    }

    private func dismiss() {
        orderOut(nil)
        let cb = onDismiss
        onDismiss = nil
        cb?(self)
    }

    func closeSilently() {
        onDismiss = nil
        orderOut(nil)
    }
}

private final class PinContentView: NSView {
    private let image: NSImage
    private var hovered = false
    private var tracking: NSTrackingArea?
    private let closeButton = NSButton()
    private let zoomBadge = NSTextField(labelWithString: "")
    private var badgeHideTask: DispatchWorkItem?

    var onZoom: ((CGFloat) -> Void)?
    var onDoubleClick: (() -> Void)?
    var onCopy: (() -> Void)?
    var onSave: (() -> Void)?
    var onResetZoom: (() -> Void)?
    var onClose: (() -> Void)?
    var onCloseAll: (() -> Void)?

    init(image: NSImage) {
        self.image = image
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 4
        layer?.masksToBounds = true

        closeButton.isBordered = false
        closeButton.wantsLayer = true
        closeButton.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.55).cgColor
        closeButton.layer?.cornerRadius = 10
        closeButton.image = NSImage(systemSymbolName: "xmark", accessibilityDescription: "关闭贴图")
        closeButton.contentTintColor = .white
        closeButton.target = self
        closeButton.action = #selector(handleClose)
        closeButton.alphaValue = 0
        addSubview(closeButton)

        zoomBadge.wantsLayer = true
        zoomBadge.font = NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .semibold)
        zoomBadge.textColor = .white
        zoomBadge.alignment = .center
        zoomBadge.drawsBackground = true
        zoomBadge.backgroundColor = NSColor.black.withAlphaComponent(0.65)
        zoomBadge.layer?.cornerRadius = 6
        zoomBadge.layer?.masksToBounds = true
        zoomBadge.isHidden = true
        addSubview(zoomBadge)
    }

    required init?(coder: NSCoder) { fatalError() }

    override func layout() {
        super.layout()
        closeButton.frame = NSRect(x: bounds.width - 26, y: bounds.height - 26, width: 20, height: 20)
        zoomBadge.frame = NSRect(x: 8, y: bounds.height - 26, width: 46, height: 18)
    }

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
        hovered = true
        closeButton.animator().alphaValue = 1
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        closeButton.animator().alphaValue = 0
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        window?.makeKey()
        if event.clickCount == 2 {
            onDoubleClick?()
            return
        }
        super.mouseDown(with: event)
    }

    override func scrollWheel(with event: NSEvent) {
        let delta = event.scrollingDeltaY
        guard abs(delta) > 0.1 else { return }
        let step = max(-0.18, min(0.18, delta * 0.01))
        onZoom?(step)
    }

    override func draw(_ dirtyRect: NSRect) {
        image.draw(in: bounds)
        let borderColor = hovered
            ? ScreenshotPalette.green.withAlphaComponent(0.95)
            : NSColor.black.withAlphaComponent(0.22)
        borderColor.setStroke()
        let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.75, dy: 0.75), xRadius: 4, yRadius: 4)
        path.lineWidth = hovered ? 1.5 : 1.0
        path.stroke()
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = NSMenu()
        menu.addItem(withTitle: "复制图片 (⌘C)", action: #selector(handleCopy), keyEquivalent: "").target = self
        menu.addItem(withTitle: "保存图片… (⌘S)", action: #selector(handleSave), keyEquivalent: "").target = self
        menu.addItem(withTitle: "恢复 100% 大小 (⌘0)", action: #selector(handleResetZoom), keyEquivalent: "").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "关闭贴图 (Esc)", action: #selector(handleClose), keyEquivalent: "").target = self
        menu.addItem(withTitle: "关闭全部贴图", action: #selector(handleCloseAll), keyEquivalent: "").target = self
        return menu
    }

    func showZoomBadge(percent: Int) {
        badgeHideTask?.cancel()
        zoomBadge.stringValue = "\(percent)%"
        zoomBadge.isHidden = false
        let task = DispatchWorkItem { [weak self] in
            self?.zoomBadge.isHidden = true
        }
        badgeHideTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9, execute: task)
    }

    @objc private func handleCopy() { onCopy?() }
    @objc private func handleSave() { onSave?() }
    @objc private func handleResetZoom() { onResetZoom?() }
    @objc private func handleClose() { onClose?() }
    @objc private func handleCloseAll() { onCloseAll?() }
}
