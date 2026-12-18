import AppKit

protocol ScreenshotOverlayDelegate: AnyObject {
    func overlayDidActivate(_ overlay: ScreenshotOverlayWindow)
    func overlayDidLockSelection(_ overlay: ScreenshotOverlayWindow)
    func overlayDidCopyColor(_ hex: String, on screen: NSScreen)
    func overlayDidConfirm(cgImage: CGImage, nsImage: NSImage, on screen: NSScreen)
    func overlayDidSave(cgImage: CGImage, on screen: NSScreen)
    func overlayDidPin(cgImage: CGImage, nsImage: NSImage, screenFrame: CGRect)
    func overlayDidTranslate(cgImage: CGImage, nsImage: NSImage, screenFrame: CGRect)
    func overlayDidCancel()
}

final class ScreenshotOverlayWindow: NSPanel {
    let targetScreen: NSScreen
    let canvasView: ScreenshotCanvasView

    init(
        screen: NSScreen,
        image: CGImage,
        windowRects: [CGRect],
        delegate: ScreenshotOverlayDelegate
    ) {
        self.targetScreen = screen
        self.canvasView = ScreenshotCanvasView(
            frame: NSRect(origin: .zero, size: screen.frame.size),
            screen: screen,
            image: image,
            windowRects: windowRects
        )

        super.init(
            contentRect: screen.frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        isOpaque = true
        backgroundColor = .black
        hasShadow = false
        level = .screenSaver
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        acceptsMouseMovedEvents = true
        ignoresMouseEvents = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = false

        canvasView.ownerWindow = self
        canvasView.delegate = delegate
        contentView = canvasView
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    func setActiveMonitor(_ active: Bool) {
        canvasView.isActiveMonitor = active
        if active {
            canvasView.syncInitialPointer(globalPoint: NSEvent.mouseLocation)
        }
    }

    func setLockedElsewhere(_ locked: Bool) {
        canvasView.isLockedElsewhere = locked
    }

    func tearDown() {
        canvasView.tearDown()
        orderOut(nil)
    }
}

// MARK: - Resize Handle Geometry

private enum DragMode {
    case none
    case creating(anchor: CGPoint)
    case moving(offset: CGPoint)
    case resizing(handle: ResizeHandle, original: CGRect)
    case drawing
}

private enum ResizeHandle: CaseIterable {
    case topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left

    func point(in rect: CGRect) -> CGPoint {
        switch self {
        case .topLeft:     return CGPoint(x: rect.minX, y: rect.maxY)
        case .top:         return CGPoint(x: rect.midX, y: rect.maxY)
        case .topRight:    return CGPoint(x: rect.maxX, y: rect.maxY)
        case .right:       return CGPoint(x: rect.maxX, y: rect.midY)
        case .bottomRight: return CGPoint(x: rect.maxX, y: rect.minY)
        case .bottom:      return CGPoint(x: rect.midX, y: rect.minY)
        case .bottomLeft:  return CGPoint(x: rect.minX, y: rect.minY)
        case .left:        return CGPoint(x: rect.minX, y: rect.midY)
        }
    }

    var cursor: NSCursor {
        switch self {
        case .top, .bottom: return .resizeUpDown
        case .left, .right: return .resizeLeftRight
        case .topLeft, .bottomRight, .topRight, .bottomLeft: return .crosshair
        }
    }
}

// MARK: - Main Interactive Canvas View

final class ScreenshotCanvasView: NSView, NSTextViewDelegate {
    weak var ownerWindow: ScreenshotOverlayWindow?
    weak var delegate: ScreenshotOverlayDelegate?

    private let screen: NSScreen
    private let sourceImage: CGImage
    private let sampler: PixelSampler
    private let mosaicCache: MosaicCache
    private let windowRects: [CGRect]

    private var trackingArea: NSTrackingArea?
    private var cursorPoint: CGPoint?
    private var hoveredWindowRect: CGRect?
    private var selectionRect: CGRect?
    private var selectionLocked = false

    private var dragMode: DragMode = .none
    private var mouseDownPoint: CGPoint = .zero
    private var didDragEnough = false

    // Annotation state
    private var activeTool: AnnotationTool?
    private var preferredShape: AnnotationTool = .rectangle
    private var preferredStroke: AnnotationTool = .arrow
    private var selectedColorIndex: Int = 0
    private var selectedLineWidthIndex: Int = 1
    private var selectedFontSizeIndex: Int = 1
    private var selectedMosaicSizeIndex: Int = 1

    private var annotations: [ScreenshotAnnotation] = []
    private var activeDraft: ScreenshotAnnotation?
    private var draftStart: CGPoint = .zero
    private var draftPoints: [CGPoint] = []

    // Inline text editor
    private var textEditor: InlineTextEditor?
    private var textAnchor: CGPoint = .zero

    // Floating UI subviews
    private let toolbar = ScreenshotToolbarView()
    private let optionsBar = ScreenshotOptionsBar()

    var isActiveMonitor: Bool = false {
        didSet {
            if !isActiveMonitor && !selectionLocked {
                hoveredWindowRect = nil
                cursorPoint = nil
            }
            needsDisplay = true
        }
    }

    var isLockedElsewhere: Bool = false {
        didSet { needsDisplay = true }
    }

    private var currentColor: NSColor {
        ScreenshotPalette.colors[selectedColorIndex]
    }
    private var currentLineWidth: CGFloat {
        ScreenshotPalette.lineWidths[selectedLineWidthIndex]
    }
    private var currentFontSize: CGFloat {
        ScreenshotPalette.fontSizes[selectedFontSizeIndex]
    }
    private var currentMosaicWidth: CGFloat {
        ScreenshotPalette.mosaicSizes[selectedMosaicSizeIndex]
    }

    init(frame: NSRect, screen: NSScreen, image: CGImage, windowRects: [CGRect]) {
        self.screen = screen
        self.sourceImage = image
        self.sampler = PixelSampler(image: image)
        self.mosaicCache = MosaicCache(source: image, scale: screen.backingScaleFactor)
        self.windowRects = windowRects
        super.init(frame: frame)

        toolbar.isHidden = true
        optionsBar.isHidden = true
        addSubview(toolbar)
        addSubview(optionsBar)
        wireToolbarCallbacks()
    }

    required init?(coder: NSCoder) { fatalError() }

    override var acceptsFirstResponder: Bool { true }

    func tearDown() {
        discardInlineText()
    }

    func syncInitialPointer(globalPoint: CGPoint) {
        guard !selectionLocked && !isLockedElsewhere else { return }
        let local = CGPoint(
            x: globalPoint.x - screen.frame.origin.x,
            y: globalPoint.y - screen.frame.origin.y
        )
        if bounds.contains(local) {
            updateHover(at: local)
        }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let trackingArea { removeTrackingArea(trackingArea) }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
    }

    // MARK: - Toolbar Wiring

    private func wireToolbarCallbacks() {
        toolbar.onTranslate = { [weak self] in self?.performTranslate() }
        toolbar.onSelectShapeGroup = { [weak self] in
            guard let self else { return }
            self.commitInlineTextIfNeeded()
            if self.activeTool == .rectangle || self.activeTool == .ellipse {
                self.activeTool = nil
            } else {
                self.activeTool = self.preferredShape
            }
            self.syncToolbars()
        }
        toolbar.onSelectStrokeGroup = { [weak self] in
            guard let self else { return }
            self.commitInlineTextIfNeeded()
            if self.activeTool == .arrow || self.activeTool == .brush {
                self.activeTool = nil
            } else {
                self.activeTool = self.preferredStroke
            }
            self.syncToolbars()
        }
        toolbar.onSelectText = { [weak self] in
            guard let self else { return }
            self.commitInlineTextIfNeeded()
            self.activeTool = (self.activeTool == .text) ? nil : .text
            self.syncToolbars()
        }
        toolbar.onSelectMosaic = { [weak self] in
            guard let self else { return }
            self.commitInlineTextIfNeeded()
            self.activeTool = (self.activeTool == .mosaic) ? nil : .mosaic
            self.syncToolbars()
        }
        toolbar.onUndo = { [weak self] in self?.undoAnnotation() }
        toolbar.onSave = { [weak self] in self?.performSave() }
        toolbar.onPin = { [weak self] in self?.performPin() }
        toolbar.onCancel = { [weak self] in self?.delegate?.overlayDidCancel() }
        toolbar.onConfirm = { [weak self] in self?.performConfirm() }

        optionsBar.onSelectToolVariant = { [weak self] tool in
            guard let self else { return }
            if tool == .rectangle || tool == .ellipse { self.preferredShape = tool }
            if tool == .arrow || tool == .brush { self.preferredStroke = tool }
            self.activeTool = tool
            self.syncToolbars()
        }
        optionsBar.onSelectSizeIndex = { [weak self] idx in
            guard let self, let tool = self.activeTool else { return }
            switch tool {
            case .text:
                self.selectedFontSizeIndex = idx
                self.textEditor?.updateStyle(color: self.currentColor, fontSize: self.currentFontSize)
            case .mosaic:
                self.selectedMosaicSizeIndex = idx
            default:
                self.selectedLineWidthIndex = idx
            }
            self.syncToolbars()
        }
        optionsBar.onSelectColorIndex = { [weak self] idx in
            guard let self else { return }
            self.selectedColorIndex = idx
            self.textEditor?.updateStyle(color: self.currentColor, fontSize: self.currentFontSize)
            self.syncToolbars()
        }
    }

    private func syncToolbars() {
        toolbar.activeTool = activeTool
        toolbar.preferredShape = preferredShape
        toolbar.preferredStroke = preferredStroke
        toolbar.canUndo = !annotations.isEmpty
        toolbar.refreshState()

        if let tool = activeTool, selectionLocked, !toolbar.isHidden {
            let sizeIdx: Int
            switch tool {
            case .text: sizeIdx = selectedFontSizeIndex
            case .mosaic: sizeIdx = selectedMosaicSizeIndex
            default: sizeIdx = selectedLineWidthIndex
            }
            optionsBar.configure(tool: tool, sizeIndex: sizeIdx, colorIndex: selectedColorIndex)
            optionsBar.isHidden = false
        } else {
            optionsBar.isHidden = true
        }
        layoutToolbars()
        updateCursor()
        needsDisplay = true
    }

    private func layoutToolbars() {
        guard selectionLocked, let sel = selectionRect?.standardized else {
            toolbar.isHidden = true
            optionsBar.isHidden = true
            return
        }
        toolbar.isHidden = false
        let tbSize = toolbar.intrinsicSize
        let margin: CGFloat = 8
        let gap: CGFloat = 8

        var tbX = sel.maxX - tbSize.width
        tbX = max(margin, min(bounds.width - tbSize.width - margin, tbX))

        let optionsVisible = !optionsBar.isHidden
        let optSize = optionsBar.intrinsicSize
        let neededBelow = tbSize.height + gap + (optionsVisible ? optSize.height + 6 : 0) + margin
        let neededAbove = tbSize.height + gap + (optionsVisible ? optSize.height + 6 : 0) + margin

        let tbY: CGFloat
        let placeOptionsBelowToolbar: Bool
        if sel.minY >= neededBelow {
            tbY = sel.minY - gap - tbSize.height
            placeOptionsBelowToolbar = true
        } else if bounds.height - sel.maxY >= neededAbove {
            tbY = sel.maxY + gap
            placeOptionsBelowToolbar = false
        } else {
            // Fullscreen or tall selection: float neatly inside bottom-right of selection
            tbY = max(margin + (optionsVisible ? optSize.height + 6 : 0), sel.minY + 12)
            placeOptionsBelowToolbar = true
        }

        toolbar.frame = NSRect(x: round(tbX), y: round(tbY), width: tbSize.width, height: tbSize.height)

        if optionsVisible {
            var optX = tbX
            optX = max(margin, min(bounds.width - optSize.width - margin, optX))
            let optY: CGFloat
            if placeOptionsBelowToolbar {
                let candidate = tbY - 6 - optSize.height
                optY = candidate >= margin ? candidate : tbY + tbSize.height + 6
            } else {
                let candidate = tbY + tbSize.height + 6
                optY = candidate + optSize.height <= bounds.height - margin ? candidate : tbY - 6 - optSize.height
            }
            optionsBar.frame = NSRect(x: round(optX), y: round(optY), width: optSize.width, height: optSize.height)
        }
    }

    // MARK: - Pointer Events

    override func mouseEntered(with event: NSEvent) {
        if !selectionLocked && !isLockedElsewhere {
            if let ownerWindow { delegate?.overlayDidActivate(ownerWindow) }
            updateHover(at: convert(event.locationInWindow, from: nil))
        }
    }

    override func mouseMoved(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        if !selectionLocked {
            if !isLockedElsewhere {
                if !isActiveMonitor, let ownerWindow {
                    delegate?.overlayDidActivate(ownerWindow)
                }
                updateHover(at: pt)
            }
            return
        }
        cursorPoint = pt
        updateCursor(at: pt)
    }

    private func updateHover(at pt: CGPoint) {
        cursorPoint = pt
        hoveredWindowRect = hitTestWindowRect(at: pt) ?? bounds
        NSCursor.crosshair.set()
        needsDisplay = true
    }

    private func hitTestWindowRect(at pt: CGPoint) -> CGRect? {
        for rect in windowRects {
            if rect.contains(pt) {
                return rect
            }
        }
        return nil
    }

    private func hitTestHandle(at pt: CGPoint, in rect: CGRect) -> ResizeHandle? {
        let hitRadius: CGFloat = 7
        for handle in ResizeHandle.allCases {
            let hp = handle.point(in: rect)
            if abs(pt.x - hp.x) <= hitRadius && abs(pt.y - hp.y) <= hitRadius {
                return handle
            }
        }
        return nil
    }

    private func updateCursor(at pt: CGPoint? = nil) {
        guard selectionLocked, let sel = selectionRect?.standardized else {
            NSCursor.crosshair.set()
            return
        }
        if let activeTool {
            if activeTool == .text {
                NSCursor.iBeam.set()
            } else {
                NSCursor.crosshair.set()
            }
            return
        }
        guard let pt else {
            NSCursor.arrow.set()
            return
        }
        if !toolbar.isHidden && toolbar.frame.contains(pt) {
            NSCursor.arrow.set()
            return
        }
        if !optionsBar.isHidden && optionsBar.frame.contains(pt) {
            NSCursor.arrow.set()
            return
        }
        if let handle = hitTestHandle(at: pt, in: sel) {
            handle.cursor.set()
        } else if sel.contains(pt) {
            NSCursor.openHand.set()
        } else {
            NSCursor.arrow.set()
        }
    }

    override func mouseDown(with event: NSEvent) {
        if isLockedElsewhere { return }
        let pt = convert(event.locationInWindow, from: nil)

        // Let toolbar & options bar handle their own clicks cleanly
        if !toolbar.isHidden && toolbar.frame.contains(pt) { return }
        if !optionsBar.isHidden && optionsBar.frame.contains(pt) { return }

        ownerWindow?.makeKeyAndOrderFront(nil)
        ownerWindow?.makeFirstResponder(self)

        mouseDownPoint = pt
        didDragEnough = false
        cursorPoint = pt

        if !selectionLocked {
            if let ownerWindow { delegate?.overlayDidActivate(ownerWindow) }
            dragMode = .creating(anchor: pt)
            needsDisplay = true
            return
        }

        guard let sel = selectionRect?.standardized else { return }

        // Handle active annotation tool
        if let tool = activeTool {
            if tool == .text {
                commitInlineTextIfNeeded()
                if sel.contains(pt) {
                    beginInlineText(at: pt, inside: sel)
                }
                return
            }
            if sel.contains(pt) {
                commitInlineTextIfNeeded()
                dragMode = .drawing
                draftStart = pt
                draftPoints = [pt]
                updateDraft(to: pt, tool: tool)
                needsDisplay = true
                return
            }
            return
        }

        // Double-click inside selection confirms & copies to clipboard
        if event.clickCount == 2 && sel.contains(pt) {
            performConfirm()
            return
        }

        // Resize handles or move selection
        if let handle = hitTestHandle(at: pt, in: sel) {
            toolbar.isHidden = true
            optionsBar.isHidden = true
            dragMode = .resizing(handle: handle, original: sel)
            needsDisplay = true
        } else if sel.contains(pt) {
            toolbar.isHidden = true
            optionsBar.isHidden = true
            NSCursor.closedHand.set()
            dragMode = .moving(offset: CGPoint(x: pt.x - sel.origin.x, y: pt.y - sel.origin.y))
            needsDisplay = true
        }
    }

    override func mouseDragged(with event: NSEvent) {
        let pt = clampToBounds(convert(event.locationInWindow, from: nil))
        cursorPoint = pt

        switch dragMode {
        case .none:
            return

        case let .creating(anchor):
            if !didDragEnough && hypot(pt.x - anchor.x, pt.y - anchor.y) >= 4 {
                didDragEnough = true
            }
            if didDragEnough {
                selectionRect = CGRect(
                    x: min(anchor.x, pt.x),
                    y: min(anchor.y, pt.y),
                    width: abs(pt.x - anchor.x),
                    height: abs(pt.y - anchor.y)
                )
                needsDisplay = true
            }

        case let .moving(offset):
            guard let sel = selectionRect?.standardized else { return }
            let newX = max(0, min(bounds.width - sel.width, pt.x - offset.x))
            let newY = max(0, min(bounds.height - sel.height, pt.y - offset.y))
            selectionRect = CGRect(x: round(newX), y: round(newY), width: sel.width, height: sel.height)
            needsDisplay = true

        case let .resizing(handle, original):
            var minX = original.minX
            var maxX = original.maxX
            var minY = original.minY
            var maxY = original.maxY

            switch handle {
            case .topLeft:     minX = pt.x; maxY = pt.y
            case .top:         maxY = pt.y
            case .topRight:    maxX = pt.x; maxY = pt.y
            case .right:       maxX = pt.x
            case .bottomRight: maxX = pt.x; minY = pt.y
            case .bottom:      minY = pt.y
            case .bottomLeft:  minX = pt.x; minY = pt.y
            case .left:        minX = pt.x
            }
            let rect = CGRect(
                x: min(minX, maxX),
                y: min(minY, maxY),
                width: max(8, abs(maxX - minX)),
                height: max(8, abs(maxY - minY))
            ).intersection(bounds)
            selectionRect = rect
            needsDisplay = true

        case .drawing:
            guard let tool = activeTool, let sel = selectionRect?.standardized else { return }
            let clamped = CGPoint(
                x: max(sel.minX, min(sel.maxX, pt.x)),
                y: max(sel.minY, min(sel.maxY, pt.y))
            )
            updateDraft(to: clamped, tool: tool)
            needsDisplay = true
        }
    }

    override func mouseUp(with event: NSEvent) {
        let pt = clampToBounds(convert(event.locationInWindow, from: nil))
        cursorPoint = pt

        switch dragMode {
        case .none:
            return

        case .creating:
            dragMode = .none
            if didDragEnough, let sel = selectionRect?.standardized, sel.width >= 4, sel.height >= 4 {
                lockSelection(sel)
            } else if let snapped = hoveredWindowRect?.standardized, snapped.width >= 4, snapped.height >= 4 {
                lockSelection(snapped)
            }

        case .moving, .resizing:
            dragMode = .none
            syncToolbars()

        case .drawing:
            dragMode = .none
            if let draft = activeDraft {
                annotations.append(draft)
                activeDraft = nil
                draftPoints.removeAll()
                syncToolbars()
            }
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        if selectionLocked {
            // Right-click resets selection or cancels if user wants a fresh start
            if textEditor != nil {
                discardInlineText()
            } else {
                delegate?.overlayDidCancel()
            }
        } else {
            delegate?.overlayDidCancel()
        }
    }

    private func lockSelection(_ rect: CGRect) {
        selectionRect = rect.standardized.intersection(bounds)
        selectionLocked = true
        hoveredWindowRect = nil
        if let ownerWindow {
            delegate?.overlayDidLockSelection(ownerWindow)
        }
        syncToolbars()
    }

    private func updateDraft(to pt: CGPoint, tool: AnnotationTool) {
        switch tool {
        case .rectangle:
            let rect = CGRect(
                x: min(draftStart.x, pt.x),
                y: min(draftStart.y, pt.y),
                width: abs(pt.x - draftStart.x),
                height: abs(pt.y - draftStart.y)
            )
            activeDraft = .rectangle(rect: rect, color: currentColor, lineWidth: currentLineWidth)
        case .ellipse:
            let rect = CGRect(
                x: min(draftStart.x, pt.x),
                y: min(draftStart.y, pt.y),
                width: abs(pt.x - draftStart.x),
                height: abs(pt.y - draftStart.y)
            )
            activeDraft = .ellipse(rect: rect, color: currentColor, lineWidth: currentLineWidth)
        case .arrow:
            activeDraft = .arrow(start: draftStart, end: pt, color: currentColor, lineWidth: currentLineWidth)
        case .brush:
            if let last = draftPoints.last, hypot(pt.x - last.x, pt.y - last.y) >= 1.5 {
                draftPoints.append(pt)
            }
            activeDraft = .brush(points: draftPoints, color: currentColor, lineWidth: currentLineWidth)
        case .mosaic:
            if let last = draftPoints.last, hypot(pt.x - last.x, pt.y - last.y) >= 2.0 {
                draftPoints.append(pt)
            }
            activeDraft = .mosaic(points: draftPoints, brushWidth: currentMosaicWidth)
        case .text:
            break
        }
    }

    // MARK: - Inline Text Editing

    private func beginInlineText(at pt: CGPoint, inside sel: CGRect) {
        discardInlineText()
        let maxW = max(80, sel.maxX - pt.x - 4)
        let editor = InlineTextEditor(
            anchorTopLeft: pt,
            maxWidth: maxW,
            color: currentColor,
            fontSize: currentFontSize
        )
        editor.onCommit = { [weak self] in self?.commitInlineTextIfNeeded() }
        editor.onCancel = { [weak self] in self?.discardInlineText() }
        addSubview(editor)
        textEditor = editor
        textAnchor = pt
        ownerWindow?.makeFirstResponder(editor.textView)
    }

    private func commitInlineTextIfNeeded() {
        guard let editor = textEditor else { return }
        let value = editor.text.trimmingCharacters(in: .newlines)
        editor.removeFromSuperview()
        textEditor = nil
        ownerWindow?.makeFirstResponder(self)
        if !value.isEmpty {
            annotations.append(.text(
                origin: textAnchor,
                text: value,
                color: editor.textColor,
                fontSize: editor.fontSize
            ))
            syncToolbars()
        }
    }

    private func discardInlineText() {
        guard let editor = textEditor else { return }
        editor.removeFromSuperview()
        textEditor = nil
        ownerWindow?.makeFirstResponder(self)
    }

    // MARK: - Keyboard Shortcuts

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        // Let the inline text editor handle standard editing shortcuts (⌘C/⌘V/⌘A/⌘Z) when active.
        if textEditor != nil {
            return super.performKeyEquivalent(with: event)
        }
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if mods == .command, let key = event.charactersIgnoringModifiers?.lowercased() {
            switch key {
            case "c":
                if !selectionLocked {
                    if let pt = cursorPoint {
                        let color = sampler.sample(atViewPoint: pt, viewSize: bounds.size)
                        delegate?.overlayDidCopyColor(color.hex, on: screen)
                        return true
                    }
                } else {
                    performConfirm()
                    return true
                }
            case "z":
                if selectionLocked {
                    undoAnnotation()
                    return true
                }
            case "s":
                if selectionLocked {
                    performSave()
                    return true
                }
            case "t":
                if selectionLocked {
                    performTranslate()
                    return true
                }
            default:
                break
            }
        }
        return super.performKeyEquivalent(with: event)
    }

    override func keyDown(with event: NSEvent) {
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)

        // Escape
        if event.keyCode == 53 {
            if textEditor != nil {
                discardInlineText()
            } else {
                delegate?.overlayDidCancel()
            }
            return
        }

        // Return / Enter confirms selection
        if (event.keyCode == 36 || event.keyCode == 76) && textEditor == nil && selectionLocked {
            performConfirm()
            return
        }

        // Command shortcuts
        if mods == .command {
            switch event.charactersIgnoringModifiers?.lowercased() {
            case "c":
                if !selectionLocked {
                    if let pt = cursorPoint {
                        let color = sampler.sample(atViewPoint: pt, viewSize: bounds.size)
                        delegate?.overlayDidCopyColor(color.hex, on: screen)
                    }
                } else {
                    performConfirm()
                }
                return
            case "z":
                if selectionLocked {
                    undoAnnotation()
                    return
                }
            case "s":
                if selectionLocked {
                    performSave()
                    return
                }
            case "t":
                if selectionLocked {
                    performTranslate()
                    return
                }
            default:
                break
            }
        }

        super.keyDown(with: event)
    }

    // MARK: - Actions

    private func undoAnnotation() {
        commitInlineTextIfNeeded()
        guard !annotations.isEmpty else { return }
        annotations.removeLast()
        syncToolbars()
    }

    private func renderSelection() -> (cgImage: CGImage, nsImage: NSImage, rect: CGRect)? {
        commitInlineTextIfNeeded()
        guard let sel = selectionRect?.standardized, sel.width >= 1, sel.height >= 1 else { return nil }
        guard let rendered = ScreenshotExporter.render(
            source: sourceImage,
            viewSize: bounds.size,
            selection: sel,
            annotations: annotations,
            mosaicCache: mosaicCache
        ) else { return nil }
        return (rendered.cgImage, rendered.nsImage, sel)
    }

    private func performConfirm() {
        guard let result = renderSelection() else { return }
        delegate?.overlayDidConfirm(cgImage: result.cgImage, nsImage: result.nsImage, on: screen)
    }

    private func performSave() {
        guard let result = renderSelection() else { return }
        delegate?.overlayDidSave(cgImage: result.cgImage, on: screen)
    }

    private func performPin() {
        guard let result = renderSelection() else { return }
        let globalRect = CGRect(
            x: screen.frame.origin.x + result.rect.origin.x,
            y: screen.frame.origin.y + result.rect.origin.y,
            width: result.rect.width,
            height: result.rect.height
        )
        delegate?.overlayDidPin(cgImage: result.cgImage, nsImage: result.nsImage, screenFrame: globalRect)
    }

    private func performTranslate() {
        guard let result = renderSelection() else { return }
        let globalRect = CGRect(
            x: screen.frame.origin.x + result.rect.origin.x,
            y: screen.frame.origin.y + result.rect.origin.y,
            width: result.rect.width,
            height: result.rect.height
        )
        delegate?.overlayDidTranslate(cgImage: result.cgImage, nsImage: result.nsImage, screenFrame: globalRect)
    }

    private func clampToBounds(_ pt: CGPoint) -> CGPoint {
        CGPoint(
            x: max(0, min(bounds.width, pt.x)),
            y: max(0, min(bounds.height, pt.y))
        )
    }

    // MARK: - Drawing

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        // 1. Frozen desktop screenshot
        ctx.interpolationQuality = .high
        ctx.draw(sourceImage, in: bounds)

        let activeRect: CGRect?
        if let sel = selectionRect?.standardized, sel.width > 0.5, sel.height > 0.5 {
            activeRect = sel
        } else if isActiveMonitor && !isLockedElsewhere, let hovered = hoveredWindowRect?.standardized {
            activeRect = hovered
        } else {
            activeRect = nil
        }

        // 2. Annotations clipped inside selection
        if selectionLocked, let sel = selectionRect?.standardized {
            ctx.saveGState()
            ctx.clip(to: sel)
            for annotation in annotations {
                AnnotationRenderer.draw(annotation, in: ctx, viewBounds: bounds, mosaicCache: mosaicCache)
            }
            if let activeDraft {
                AnnotationRenderer.draw(activeDraft, in: ctx, viewBounds: bounds, mosaicCache: mosaicCache)
            }
            ctx.restoreGState()
        }

        // 3. Dimmed overlay outside active selection/window
        ctx.saveGState()
        let scrimPath = CGMutablePath()
        scrimPath.addRect(bounds)
        if let activeRect {
            scrimPath.addRect(activeRect)
        }
        ctx.addPath(scrimPath)
        ctx.setFillColor(NSColor.black.withAlphaComponent(0.42).cgColor)
        ctx.fillPath(using: .evenOdd)
        ctx.restoreGState()

        // 4. Green selection border, 8 handles, and dimension badge
        if let activeRect {
            drawSelectionChrome(rect: activeRect, showHandles: selectionLocked && activeTool == nil, in: ctx)
        }

        // 5. Magnifier loupe (hover mode, creating selection, or resizing handles)
        let shouldShowLoupe: Bool
        switch dragMode {
        case .creating, .resizing:
            shouldShowLoupe = true
        case .none:
            shouldShowLoupe = isActiveMonitor && !isLockedElsewhere && !selectionLocked
        case .moving, .drawing:
            shouldShowLoupe = false
        }
        if shouldShowLoupe, let pt = cursorPoint {
            drawMagnifierLoupe(at: pt, in: ctx)
        }
    }

    private func drawSelectionChrome(rect: CGRect, showHandles: Bool, in ctx: CGContext) {
        ctx.saveGState()
        defer { ctx.restoreGState() }

        let borderLineWidth: CGFloat = 2.0
        ctx.setStrokeColor(ScreenshotPalette.green.cgColor)
        ctx.setLineWidth(borderLineWidth)
        ctx.stroke(rect.insetBy(dx: -borderLineWidth / 2, dy: -borderLineWidth / 2))

        if showHandles {
            let handleSize: CGFloat = 7.0
            ctx.setFillColor(ScreenshotPalette.green.cgColor)
            for handle in ResizeHandle.allCases {
                let pt = handle.point(in: rect)
                let hRect = CGRect(
                    x: pt.x - handleSize / 2,
                    y: pt.y - handleSize / 2,
                    width: handleSize,
                    height: handleSize
                )
                let path = CGPath(roundedRect: hRect, cornerWidth: 1.5, cornerHeight: 1.5, transform: nil)
                ctx.addPath(path)
                ctx.fillPath()
            }
        }

        // Size label (e.g. "587 x 151")
        let label = "\(Int(round(rect.width))) x \(Int(round(rect.height)))"
        let font = NSFont.monospacedDigitSystemFont(ofSize: 12.5, weight: .medium)
        let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: NSColor.white,
        ]
        let textSize = (label as NSString).size(withAttributes: attrs)
        let padX: CGFloat = 6
        let padY: CGFloat = 3
        let pillW = ceil(textSize.width) + padX * 2
        let pillH = ceil(textSize.height) + padY * 2

        var pillX = rect.minX
        var pillY = rect.maxY + 6
        if pillY + pillH > bounds.height - 6 {
            pillY = max(6, rect.maxY - pillH - 6)
            pillX = min(bounds.width - pillW - 6, rect.minX + 6)
        }
        pillX = max(6, min(bounds.width - pillW - 6, pillX))

        let pillRect = CGRect(x: round(pillX), y: round(pillY), width: pillW, height: pillH)
        let pillPath = CGPath(roundedRect: pillRect, cornerWidth: 5, cornerHeight: 5, transform: nil)
        ctx.setFillColor(NSColor.black.withAlphaComponent(0.45).cgColor)
        ctx.addPath(pillPath)
        ctx.fillPath()

        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        (label as NSString).draw(
            at: NSPoint(x: pillRect.minX + padX, y: pillRect.minY + padY),
            withAttributes: attrs
        )
        NSGraphicsContext.restoreGraphicsState()
    }

    private func drawMagnifierLoupe(at pt: CGPoint, in ctx: CGContext) {
        let cardW: CGFloat = 152
        let previewH: CGFloat = 114
        let infoH: CGFloat = 76
        let cardH = previewH + infoH
        let radius: CGFloat = 10
        let offset: CGFloat = 18

        var cardX = pt.x + offset
        var cardY = pt.y - offset - cardH
        if cardX + cardW > bounds.width - 10 {
            cardX = pt.x - offset - cardW
        }
        if cardY < 10 {
            cardY = pt.y + offset
        }
        cardX = max(8, min(bounds.width - cardW - 8, round(cardX)))
        cardY = max(8, min(bounds.height - cardH - 8, round(cardY)))
        let cardRect = CGRect(x: cardX, y: cardY, width: cardW, height: cardH)

        ctx.saveGState()
        defer { ctx.restoreGState() }

        // Soft drop shadow + white card background
        let cardPath = CGPath(roundedRect: cardRect, cornerWidth: radius, cornerHeight: radius, transform: nil)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -4), blur: 14, color: NSColor.black.withAlphaComponent(0.22).cgColor)
        ctx.setFillColor(NSColor.white.cgColor)
        ctx.addPath(cardPath)
        ctx.fillPath()
        ctx.restoreGState()

        // Clip interior to rounded card
        ctx.saveGState()
        ctx.addPath(cardPath)
        ctx.clip()

        let previewRect = CGRect(x: cardRect.minX, y: cardRect.minY + infoH, width: cardW, height: previewH)
        if let patch = sampler.loupePatch(atViewPoint: pt, viewSize: bounds.size, radiusPixels: 7) {
            ctx.interpolationQuality = .none
            // Draw square pixel aspect centered in previewRect
            let side = max(previewRect.width, previewRect.height)
            let drawRect = CGRect(
                x: previewRect.midX - side / 2,
                y: previewRect.midY - side / 2,
                width: side,
                height: side
            )
            ctx.saveGState()
            ctx.clip(to: previewRect)
            ctx.draw(patch, in: drawRect)
            ctx.restoreGState()
        }

        // Green crosshair centered on preview
        ctx.setFillColor(ScreenshotPalette.green.cgColor)
        ctx.fill(CGRect(x: previewRect.minX, y: round(previewRect.midY) - 1, width: previewRect.width, height: 2))
        ctx.fill(CGRect(x: round(previewRect.midX) - 1, y: previewRect.minY, width: 2, height: previewRect.height))

        // Subtle divider below preview
        ctx.setFillColor(NSColor(srgbRed: 0.90, green: 0.90, blue: 0.90, alpha: 1).cgColor)
        ctx.fill(CGRect(x: cardRect.minX, y: previewRect.minY, width: cardW, height: 1))

        // Info area text
        let sampled = sampler.sample(atViewPoint: pt, viewSize: bounds.size)
        let displayX = Int(round(pt.x))
        let displayY = Int(round(bounds.height - pt.y))
        let coordText = "\(displayX), \(displayY)"
        let hexText = sampled.hex

        let labelAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12, weight: .regular),
            .foregroundColor: NSColor(srgbRed: 0.12, green: 0.12, blue: 0.12, alpha: 1),
        ]
        let valueAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium),
            .foregroundColor: NSColor(srgbRed: 0.12, green: 0.12, blue: 0.12, alpha: 1),
        ]
        let hintAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 11.5, weight: .regular),
            .foregroundColor: NSColor(srgbRed: 0.62, green: 0.62, blue: 0.62, alpha: 1),
        ]

        let leftX = cardRect.minX + 11
        let rightEdge = cardRect.maxX - 11

        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)

        // Row 1: 坐标
        let row1Y = cardRect.minY + infoH - 24
        ("坐标" as NSString).draw(at: NSPoint(x: leftX, y: row1Y), withAttributes: labelAttrs)
        let coordW = (coordText as NSString).size(withAttributes: valueAttrs).width
        (coordText as NSString).draw(at: NSPoint(x: rightEdge - coordW, y: row1Y), withAttributes: valueAttrs)

        // Row 2: 色值
        let row2Y = row1Y - 21
        ("色值" as NSString).draw(at: NSPoint(x: leftX, y: row2Y), withAttributes: labelAttrs)
        let hexW = (hexText as NSString).size(withAttributes: valueAttrs).width
        (hexText as NSString).draw(at: NSPoint(x: rightEdge - hexW, y: row2Y), withAttributes: valueAttrs)

        // Tiny swatch square before hex value
        let swatchRect = CGRect(x: rightEdge - hexW - 14, y: row2Y + 3, width: 9, height: 9)
        let swatchPath = CGPath(roundedRect: swatchRect, cornerWidth: 2, cornerHeight: 2, transform: nil)
        ctx.setFillColor(sampled.nsColor.cgColor)
        ctx.addPath(swatchPath)
        ctx.fillPath()
        ctx.setStrokeColor(NSColor.black.withAlphaComponent(0.18).cgColor)
        ctx.setLineWidth(0.5)
        ctx.addPath(swatchPath)
        ctx.strokePath()

        // Row 3: Hint
        let row3Y = row2Y - 21
        ("按 ⌘+C 复制色值" as NSString).draw(at: NSPoint(x: leftX, y: row3Y), withAttributes: hintAttrs)

        NSGraphicsContext.restoreGraphicsState()
        ctx.restoreGState()

        // Outer crisp 1px border
        ctx.setStrokeColor(NSColor.black.withAlphaComponent(0.14).cgColor)
        ctx.setLineWidth(1.0)
        ctx.addPath(cardPath)
        ctx.strokePath()
    }
}

// MARK: - Inline Text Editor

private final class InlineTextEditor: NSView, NSTextViewDelegate {
    let textView = NSTextView()
    private let anchorTopLeft: CGPoint
    private let maxWidth: CGFloat
    private(set) var textColor: NSColor
    private(set) var fontSize: CGFloat

    var onCommit: (() -> Void)?
    var onCancel: (() -> Void)?
    var text: String { textView.string }

    init(anchorTopLeft: CGPoint, maxWidth: CGFloat, color: NSColor, fontSize: CGFloat) {
        self.anchorTopLeft = anchorTopLeft
        self.maxWidth = maxWidth
        self.textColor = color
        self.fontSize = fontSize
        super.init(frame: .zero)

        wantsLayer = true
        layer?.cornerRadius = 4
        layer?.borderWidth = 1
        layer?.borderColor = ScreenshotPalette.green.withAlphaComponent(0.85).cgColor
        layer?.backgroundColor = NSColor.black.withAlphaComponent(0.16).cgColor

        textView.drawsBackground = false
        textView.isRichText = false
        textView.allowsUndo = true
        textView.textContainerInset = NSSize(width: 4, height: 2)
        textView.textContainer?.lineFragmentPadding = 2
        textView.delegate = self
        addSubview(textView)

        updateStyle(color: color, fontSize: fontSize)
    }

    required init?(coder: NSCoder) { fatalError() }

    func updateStyle(color: NSColor, fontSize: CGFloat) {
        self.textColor = color
        self.fontSize = fontSize
        textView.font = NSFont.systemFont(ofSize: fontSize, weight: .medium)
        textView.textColor = color
        textView.insertionPointColor = color
        resizeToFit()
    }

    func textDidChange(_ notification: Notification) {
        resizeToFit()
    }

    func textView(_ textView: NSTextView, doCommandBy commandSelector: Selector) -> Bool {
        if commandSelector == #selector(NSResponder.cancelOperation(_:)) {
            onCancel?()
            return true
        }
        if commandSelector == #selector(NSResponder.insertNewline(_:)) {
            if NSApp.currentEvent?.modifierFlags.contains(.command) == true {
                onCommit?()
                return true
            }
        }
        return false
    }

    private func resizeToFit() {
        let sample = textView.string.isEmpty ? "输入文字" : textView.string
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: fontSize, weight: .medium),
        ]
        let rect = (sample as NSString).boundingRect(
            with: NSSize(width: maxWidth - 12, height: 600),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: attrs
        )
        let w = min(maxWidth, max(86, ceil(rect.width) + 22))
        let h = max(ceil(fontSize * 1.45) + 8, ceil(rect.height) + 12)
        frame = NSRect(x: anchorTopLeft.x - 4, y: anchorTopLeft.y - h + 4, width: w, height: h)
        textView.frame = bounds
    }
}

// MARK: - Floating Toolbar View

private enum ToolbarIcon {
    case translate
    case rectangle
    case ellipse
    case arrow
    case brush
    case text
    case mosaic
    case undo
    case save
    case pin
    case cancel
    case confirm
}

private final class ToolbarIconButton: NSView {
    var icon: ToolbarIcon { didSet { needsDisplay = true } }
    var hasDropdownChevron: Bool
    var isSelectedTool: Bool = false { didSet { needsDisplay = true } }
    var isEnabledButton: Bool = true { didSet { needsDisplay = true } }
    var tintOverride: NSColor?
    var onClick: (() -> Void)?

    private var hovered = false
    private var tracking: NSTrackingArea?

    init(icon: ToolbarIcon, hasChevron: Bool = false, tooltip: String, tint: NSColor? = nil) {
        self.icon = icon
        self.hasDropdownChevron = hasChevron
        self.tintOverride = tint
        super.init(frame: .zero)
        toolTip = tooltip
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
        hovered = true
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        guard isEnabledButton else { return }
        onClick?()
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        if isSelectedTool {
            let bg = CGPath(roundedRect: bounds.insetBy(dx: 2, dy: 4), cornerWidth: 6, cornerHeight: 6, transform: nil)
            ctx.setFillColor(ScreenshotPalette.green.withAlphaComponent(0.12).cgColor)
            ctx.addPath(bg)
            ctx.fillPath()
        } else if hovered && isEnabledButton {
            let bg = CGPath(roundedRect: bounds.insetBy(dx: 2, dy: 4), cornerWidth: 6, cornerHeight: 6, transform: nil)
            ctx.setFillColor(NSColor.black.withAlphaComponent(0.06).cgColor)
            ctx.addPath(bg)
            ctx.fillPath()
        }

        let color: NSColor
        if !isEnabledButton {
            color = NSColor(srgbRed: 0.72, green: 0.72, blue: 0.72, alpha: 1)
        } else if isSelectedTool {
            color = ScreenshotPalette.green
        } else if let tintOverride {
            color = tintOverride
        } else {
            color = NSColor(srgbRed: 0.22, green: 0.22, blue: 0.22, alpha: 1)
        }

        let iconCenterX = hasDropdownChevron ? bounds.midX - 5 : bounds.midX
        let iconCenterY = bounds.midY
        drawIcon(icon, center: CGPoint(x: iconCenterX, y: iconCenterY), color: color, in: ctx)

        if hasDropdownChevron {
            ctx.saveGState()
            ctx.setStrokeColor(color.withAlphaComponent(0.75).cgColor)
            ctx.setLineWidth(1.3)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            let cx = bounds.maxX - 9
            let cy = bounds.midY
            ctx.move(to: CGPoint(x: cx - 3, y: cy + 1.5))
            ctx.addLine(to: CGPoint(x: cx, y: cy - 1.5))
            ctx.addLine(to: CGPoint(x: cx + 3, y: cy + 1.5))
            ctx.strokePath()
            ctx.restoreGState()
        }
    }

    private func drawIcon(_ icon: ToolbarIcon, center c: CGPoint, color: NSColor, in ctx: CGContext) {
        ctx.saveGState()
        defer { ctx.restoreGState() }
        ctx.setStrokeColor(color.cgColor)
        ctx.setFillColor(color.cgColor)
        ctx.setLineWidth(1.6)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)

        switch icon {
        case .translate:
            // Crisp rounded badge with "译" glyph matching the WeChat toolbar style
            let box = CGRect(x: c.x - 8, y: c.y - 8, width: 16, height: 16)
            ctx.addPath(CGPath(roundedRect: box, cornerWidth: 3.5, cornerHeight: 3.5, transform: nil))
            ctx.strokePath()
            let glyph = "译" as NSString
            let attrs: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: 10.5, weight: .semibold),
                .foregroundColor: color,
            ]
            let size = glyph.size(withAttributes: attrs)
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
            glyph.draw(
                at: NSPoint(x: c.x - size.width / 2, y: c.y - size.height / 2 + 0.3),
                withAttributes: attrs
            )
            NSGraphicsContext.restoreGraphicsState()

        case .rectangle:
            let r = CGRect(x: c.x - 7.5, y: c.y - 6.5, width: 15, height: 13)
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: 1.5, cornerHeight: 1.5, transform: nil))
            ctx.strokePath()

        case .ellipse:
            let r = CGRect(x: c.x - 7.5, y: c.y - 6.5, width: 15, height: 13)
            ctx.strokeEllipse(in: r)

        case .arrow:
            ctx.move(to: CGPoint(x: c.x - 6, y: c.y - 6))
            ctx.addLine(to: CGPoint(x: c.x + 6, y: c.y + 6))
            ctx.move(to: CGPoint(x: c.x - 1, y: c.y + 6))
            ctx.addLine(to: CGPoint(x: c.x + 6, y: c.y + 6))
            ctx.addLine(to: CGPoint(x: c.x + 6, y: c.y - 1))
            ctx.strokePath()

        case .brush:
            ctx.move(to: CGPoint(x: c.x - 6, y: c.y - 5))
            ctx.addQuadCurve(to: CGPoint(x: c.x, y: c.y), control: CGPoint(x: c.x - 5, y: c.y + 4))
            ctx.addQuadCurve(to: CGPoint(x: c.x + 6, y: c.y + 5), control: CGPoint(x: c.x + 5, y: c.y - 4))
            ctx.strokePath()

        case .text:
            let box = CGRect(x: c.x - 7, y: c.y - 7, width: 14, height: 14)
            ctx.addPath(CGPath(roundedRect: box, cornerWidth: 2, cornerHeight: 2, transform: nil))
            ctx.strokePath()
            ctx.move(to: CGPoint(x: c.x - 3.5, y: c.y + 3))
            ctx.addLine(to: CGPoint(x: c.x + 3.5, y: c.y + 3))
            ctx.move(to: CGPoint(x: c.x, y: c.y + 3))
            ctx.addLine(to: CGPoint(x: c.x, y: c.y - 4))
            ctx.strokePath()

        case .mosaic:
            let box = CGRect(x: c.x - 7, y: c.y - 7, width: 14, height: 14)
            ctx.addPath(CGPath(roundedRect: box, cornerWidth: 1.8, cornerHeight: 1.8, transform: nil))
            ctx.strokePath()
            let cell: CGFloat = 3.5
            for row in 0..<4 {
                for col in 0..<4 where (row + col) % 2 == 0 {
                    let sq = CGRect(x: box.minX + CGFloat(col) * cell, y: box.minY + CGFloat(row) * cell, width: cell, height: cell)
                    ctx.fill(sq)
                }
            }

        case .undo:
            ctx.move(to: CGPoint(x: c.x - 2, y: c.y + 5.5))
            ctx.addLine(to: CGPoint(x: c.x - 6.5, y: c.y + 2))
            ctx.addLine(to: CGPoint(x: c.x - 2, y: c.y - 1.5))
            ctx.move(to: CGPoint(x: c.x - 6, y: c.y + 2))
            ctx.addLine(to: CGPoint(x: c.x + 2.5, y: c.y + 2))
            ctx.addArc(center: CGPoint(x: c.x + 2.5, y: c.y - 1.5), radius: 3.5, startAngle: .pi / 2, endAngle: -.pi / 2, clockwise: true)
            ctx.addLine(to: CGPoint(x: c.x - 3, y: c.y - 5))
            ctx.strokePath()

        case .save:
            ctx.move(to: CGPoint(x: c.x, y: c.y + 7))
            ctx.addLine(to: CGPoint(x: c.x, y: c.y - 2))
            ctx.move(to: CGPoint(x: c.x - 3.8, y: c.y + 1.5))
            ctx.addLine(to: CGPoint(x: c.x, y: c.y - 2.3))
            ctx.addLine(to: CGPoint(x: c.x + 3.8, y: c.y + 1.5))
            ctx.move(to: CGPoint(x: c.x - 6.5, y: c.y - 1.5))
            ctx.addLine(to: CGPoint(x: c.x - 6.5, y: c.y - 6))
            ctx.addLine(to: CGPoint(x: c.x + 6.5, y: c.y - 6))
            ctx.addLine(to: CGPoint(x: c.x + 6.5, y: c.y - 1.5))
            ctx.strokePath()

        case .pin:
            // Classic pushpin matching WeChat toolbar
            ctx.move(to: CGPoint(x: c.x - 4, y: c.y + 6.5))
            ctx.addLine(to: CGPoint(x: c.x + 4, y: c.y + 6.5))
            ctx.move(to: CGPoint(x: c.x - 2.8, y: c.y + 6.5))
            ctx.addLine(to: CGPoint(x: c.x - 3.8, y: c.y + 0.5))
            ctx.addLine(to: CGPoint(x: c.x - 5.5, y: c.y - 1.5))
            ctx.addLine(to: CGPoint(x: c.x + 5.5, y: c.y - 1.5))
            ctx.addLine(to: CGPoint(x: c.x + 3.8, y: c.y + 0.5))
            ctx.addLine(to: CGPoint(x: c.x + 2.8, y: c.y + 6.5))
            ctx.move(to: CGPoint(x: c.x, y: c.y - 1.5))
            ctx.addLine(to: CGPoint(x: c.x, y: c.y - 7))
            ctx.strokePath()

        case .cancel:
            ctx.setLineWidth(1.85)
            ctx.move(to: CGPoint(x: c.x - 5.5, y: c.y - 5.5))
            ctx.addLine(to: CGPoint(x: c.x + 5.5, y: c.y + 5.5))
            ctx.move(to: CGPoint(x: c.x + 5.5, y: c.y - 5.5))
            ctx.addLine(to: CGPoint(x: c.x - 5.5, y: c.y + 5.5))
            ctx.strokePath()

        case .confirm:
            ctx.setLineWidth(2.0)
            ctx.move(to: CGPoint(x: c.x - 6.5, y: c.y - 0.5))
            ctx.addLine(to: CGPoint(x: c.x - 1.8, y: c.y - 5.2))
            ctx.addLine(to: CGPoint(x: c.x + 7.0, y: c.y + 5.0))
            ctx.strokePath()
        }
    }
}

private final class ScreenshotToolbarView: NSView {
    var activeTool: AnnotationTool?
    var preferredShape: AnnotationTool = .rectangle
    var preferredStroke: AnnotationTool = .arrow
    var canUndo: Bool = false

    var onTranslate: (() -> Void)?
    var onSelectShapeGroup: (() -> Void)?
    var onSelectStrokeGroup: (() -> Void)?
    var onSelectText: (() -> Void)?
    var onSelectMosaic: (() -> Void)?
    var onUndo: (() -> Void)?
    var onSave: (() -> Void)?
    var onPin: (() -> Void)?
    var onCancel: (() -> Void)?
    var onConfirm: (() -> Void)?

    private let translateBtn = ToolbarIconButton(icon: .translate, tooltip: "翻译选中文字 (⌘T)")
    private let shapeBtn = ToolbarIconButton(icon: .rectangle, hasChevron: true, tooltip: "矩形 / 椭圆")
    private let strokeBtn = ToolbarIconButton(icon: .arrow, hasChevron: true, tooltip: "箭头 / 画笔")
    private let textBtn = ToolbarIconButton(icon: .text, tooltip: "文字")
    private let mosaicBtn = ToolbarIconButton(icon: .mosaic, tooltip: "马赛克")
    private let undoBtn = ToolbarIconButton(icon: .undo, tooltip: "撤销 (⌘Z)")
    private let saveBtn = ToolbarIconButton(icon: .save, tooltip: "保存截图 (⌘S)")
    private let pinBtn = ToolbarIconButton(icon: .pin, tooltip: "钉在屏幕上")
    private let cancelBtn = ToolbarIconButton(icon: .cancel, tooltip: "取消 (Esc)", tint: ScreenshotPalette.red)
    private let confirmBtn = ToolbarIconButton(icon: .confirm, tooltip: "复制到剪贴板 (↵)", tint: ScreenshotPalette.green)

    private var leftDividerX: CGFloat = 0
    private var dividerX: CGFloat = 0

    var intrinsicSize: CGSize {
        CGSize(width: 416, height: 42)
    }

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.cornerRadius = 10
        layer?.backgroundColor = NSColor.white.cgColor
        layer?.borderWidth = 0.5
        layer?.borderColor = NSColor.black.withAlphaComponent(0.10).cgColor

        shadow = NSShadow()
        shadow?.shadowOffset = NSSize(width: 0, height: -4)
        shadow?.shadowBlurRadius = 14
        shadow?.shadowColor = NSColor.black.withAlphaComponent(0.18)

        translateBtn.onClick = { [weak self] in self?.onTranslate?() }
        shapeBtn.onClick = { [weak self] in self?.onSelectShapeGroup?() }
        strokeBtn.onClick = { [weak self] in self?.onSelectStrokeGroup?() }
        textBtn.onClick = { [weak self] in self?.onSelectText?() }
        mosaicBtn.onClick = { [weak self] in self?.onSelectMosaic?() }
        undoBtn.onClick = { [weak self] in self?.onUndo?() }
        saveBtn.onClick = { [weak self] in self?.onSave?() }
        pinBtn.onClick = { [weak self] in self?.onPin?() }
        cancelBtn.onClick = { [weak self] in self?.onCancel?() }
        confirmBtn.onClick = { [weak self] in self?.onConfirm?() }

        for btn in [translateBtn, shapeBtn, strokeBtn, textBtn, mosaicBtn, undoBtn, saveBtn, pinBtn, cancelBtn, confirmBtn] {
            addSubview(btn)
        }
        layoutButtons()
        refreshState()
    }

    required init?(coder: NSCoder) { fatalError() }

    private func layoutButtons() {
        var x: CGFloat = 8
        let h: CGFloat = 42

        func place(_ btn: NSView, width: CGFloat) {
            btn.frame = NSRect(x: x, y: 0, width: width, height: h)
            x += width + 2
        }

        place(translateBtn, width: 36)

        x += 4
        leftDividerX = x
        x += 7

        place(shapeBtn, width: 42)
        place(strokeBtn, width: 42)
        place(textBtn, width: 34)
        place(mosaicBtn, width: 34)
        place(undoBtn, width: 34)

        x += 4
        dividerX = x
        x += 7

        place(saveBtn, width: 34)
        place(pinBtn, width: 34)
        place(cancelBtn, width: 34)
        place(confirmBtn, width: 36)
    }

    func refreshState() {
        shapeBtn.icon = preferredShape == .ellipse ? .ellipse : .rectangle
        shapeBtn.isSelectedTool = activeTool == .rectangle || activeTool == .ellipse

        strokeBtn.icon = preferredStroke == .brush ? .brush : .arrow
        strokeBtn.isSelectedTool = activeTool == .arrow || activeTool == .brush

        textBtn.isSelectedTool = activeTool == .text
        mosaicBtn.isSelectedTool = activeTool == .mosaic
        undoBtn.isEnabledButton = canUndo
    }

    override func mouseDown(with event: NSEvent) {
        // Swallow clicks on the toolbar background so they don't start canvas drags.
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.setFillColor(NSColor(srgbRed: 0.89, green: 0.89, blue: 0.89, alpha: 1).cgColor)
        ctx.fill(CGRect(x: leftDividerX, y: 10, width: 1, height: bounds.height - 20))
        ctx.fill(CGRect(x: dividerX, y: 10, width: 1, height: bounds.height - 20))
    }
}

// MARK: - Annotation Options Strip (Shape/Stroke Subtype + Size + Color)

private final class ScreenshotOptionsBar: NSView {
    var onSelectToolVariant: ((AnnotationTool) -> Void)?
    var onSelectSizeIndex: ((Int) -> Void)?
    var onSelectColorIndex: ((Int) -> Void)?

    private var currentTool: AnnotationTool = .rectangle
    private var sizeIndex: Int = 1
    private var colorIndex: Int = 0

    private var variantButtons: [(rect: CGRect, tool: AnnotationTool, icon: ToolbarIcon)] = []
    private var sizeButtons: [(rect: CGRect, index: Int, dotRadius: CGFloat)] = []
    private var colorButtons: [(rect: CGRect, index: Int, color: NSColor)] = []
    private var dividerXs: [CGFloat] = []
    private(set) var intrinsicSize = CGSize(width: 240, height: 36)

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.cornerRadius = 9
        layer?.backgroundColor = NSColor.white.cgColor
        layer?.borderWidth = 0.5
        layer?.borderColor = NSColor.black.withAlphaComponent(0.10).cgColor

        shadow = NSShadow()
        shadow?.shadowOffset = NSSize(width: 0, height: -3)
        shadow?.shadowBlurRadius = 12
        shadow?.shadowColor = NSColor.black.withAlphaComponent(0.15)
    }

    required init?(coder: NSCoder) { fatalError() }

    func configure(tool: AnnotationTool, sizeIndex: Int, colorIndex: Int) {
        self.currentTool = tool
        self.sizeIndex = sizeIndex
        self.colorIndex = colorIndex

        variantButtons.removeAll()
        sizeButtons.removeAll()
        colorButtons.removeAll()
        dividerXs.removeAll()

        var x: CGFloat = 8
        let h: CGFloat = 36

        if tool == .rectangle || tool == .ellipse {
            variantButtons.append((CGRect(x: x, y: 4, width: 28, height: 28), .rectangle, .rectangle))
            x += 30
            variantButtons.append((CGRect(x: x, y: 4, width: 28, height: 28), .ellipse, .ellipse))
            x += 34
            dividerXs.append(x)
            x += 8
        } else if tool == .arrow || tool == .brush {
            variantButtons.append((CGRect(x: x, y: 4, width: 28, height: 28), .arrow, .arrow))
            x += 30
            variantButtons.append((CGRect(x: x, y: 4, width: 28, height: 28), .brush, .brush))
            x += 34
            dividerXs.append(x)
            x += 8
        }

        let radii: [CGFloat] = [3.0, 4.8, 6.8]
        for i in 0..<3 {
            sizeButtons.append((CGRect(x: x, y: 4, width: 26, height: 28), i, radii[i]))
            x += 26
        }

        if tool != .mosaic {
            x += 6
            dividerXs.append(x)
            x += 8
            for (idx, color) in ScreenshotPalette.colors.enumerated() {
                colorButtons.append((CGRect(x: x, y: 6, width: 24, height: 24), idx, color))
                x += 24
            }
        }

        intrinsicSize = CGSize(width: x + 8, height: h)
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        for item in variantButtons where item.rect.contains(pt) {
            onSelectToolVariant?(item.tool)
            return
        }
        for item in sizeButtons where item.rect.contains(pt) {
            onSelectSizeIndex?(item.index)
            return
        }
        for item in colorButtons where item.rect.contains(pt) {
            onSelectColorIndex?(item.index)
            return
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        // Dividers
        ctx.setFillColor(NSColor(srgbRed: 0.89, green: 0.89, blue: 0.89, alpha: 1).cgColor)
        for dx in dividerXs {
            ctx.fill(CGRect(x: dx, y: 9, width: 1, height: bounds.height - 18))
        }

        // Sub-tool icons (rectangle/ellipse or arrow/brush)
        for item in variantButtons {
            let selected = item.tool == currentTool
            if selected {
                let bg = CGPath(roundedRect: item.rect, cornerWidth: 6, cornerHeight: 6, transform: nil)
                ctx.setFillColor(ScreenshotPalette.green.withAlphaComponent(0.14).cgColor)
                ctx.addPath(bg)
                ctx.fillPath()
            }
            let strokeColor = selected ? ScreenshotPalette.green : NSColor(srgbRed: 0.25, green: 0.25, blue: 0.25, alpha: 1)
            ctx.saveGState()
            ctx.setStrokeColor(strokeColor.cgColor)
            ctx.setLineWidth(1.5)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            let c = CGPoint(x: item.rect.midX, y: item.rect.midY)
            switch item.icon {
            case .rectangle:
                ctx.addPath(CGPath(roundedRect: CGRect(x: c.x - 6, y: c.y - 5, width: 12, height: 10), cornerWidth: 1.2, cornerHeight: 1.2, transform: nil))
                ctx.strokePath()
            case .ellipse:
                ctx.strokeEllipse(in: CGRect(x: c.x - 6, y: c.y - 5, width: 12, height: 10))
            case .arrow:
                ctx.move(to: CGPoint(x: c.x - 5, y: c.y - 5))
                ctx.addLine(to: CGPoint(x: c.x + 5, y: c.y + 5))
                ctx.move(to: CGPoint(x: c.x - 0.5, y: c.y + 5))
                ctx.addLine(to: CGPoint(x: c.x + 5, y: c.y + 5))
                ctx.addLine(to: CGPoint(x: c.x + 5, y: c.y - 0.5))
                ctx.strokePath()
            case .brush:
                ctx.move(to: CGPoint(x: c.x - 5, y: c.y - 4))
                ctx.addQuadCurve(to: CGPoint(x: c.x, y: c.y), control: CGPoint(x: c.x - 4, y: c.y + 3))
                ctx.addQuadCurve(to: CGPoint(x: c.x + 5, y: c.y + 4), control: CGPoint(x: c.x + 4, y: c.y - 3))
                ctx.strokePath()
            default:
                break
            }
            ctx.restoreGState()
        }

        // Size dots
        for item in sizeButtons {
            let selected = item.index == sizeIndex
            let c = CGPoint(x: item.rect.midX, y: item.rect.midY)
            let dot = CGRect(x: c.x - item.dotRadius, y: c.y - item.dotRadius, width: item.dotRadius * 2, height: item.dotRadius * 2)
            ctx.setFillColor((selected ? ScreenshotPalette.green : NSColor(srgbRed: 0.45, green: 0.45, blue: 0.45, alpha: 1)).cgColor)
            ctx.fillEllipse(in: dot)
        }

        // Color swatches
        for item in colorButtons {
            let selected = item.index == colorIndex
            let c = CGPoint(x: item.rect.midX, y: item.rect.midY)
            if selected {
                ctx.setStrokeColor(ScreenshotPalette.green.cgColor)
                ctx.setLineWidth(1.8)
                ctx.strokeEllipse(in: CGRect(x: c.x - 9, y: c.y - 9, width: 18, height: 18))
            }
            let swatch = CGRect(x: c.x - 6.5, y: c.y - 6.5, width: 13, height: 13)
            ctx.setFillColor(item.color.cgColor)
            ctx.fillEllipse(in: swatch)
            ctx.setStrokeColor(NSColor.black.withAlphaComponent(0.18).cgColor)
            ctx.setLineWidth(0.6)
            ctx.strokeEllipse(in: swatch)
        }
    }
}
