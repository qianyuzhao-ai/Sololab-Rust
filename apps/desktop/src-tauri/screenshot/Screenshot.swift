import AppKit
import Carbon
import ImageIO
import ScreenCaptureKit

private typealias ScreenshotCallback = @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void
private let screenshot = ScreenshotController()

@_cdecl("screenshot_install")
func screenshotInstall(_ callback: @escaping @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void) {
    screenshot.callback = callback
    InstallEventHandler(
        GetApplicationEventTarget(),
        { _, event, _ in
            var key = EventHotKeyID()
            guard let event,
                  GetEventParameter(
                      event,
                      EventParamName(kEventParamDirectObject),
                      EventParamType(typeEventHotKeyID),
                      nil,
                      MemoryLayout<EventHotKeyID>.size,
                      nil,
                      &key
                  ) == noErr,
                  key.signature == ScreenshotController.signature else {
                return OSStatus(eventNotHandledErr)
            }
            if key.id == 1 {
                screenshot.handleGlobalHotkey()
            }
            return noErr
        },
        1,
        [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))],
        nil,
        nil
    )
}

@_cdecl("screenshot_action")
func screenshotAction(_ action: UnsafePointer<CChar>, _ argument: UnsafePointer<CChar>) -> Int32 {
    let act = String(cString: action)
    let arg = String(cString: argument)
    switch act {
    case "start":
        screenshot.startCapture()
        return 0
    case "cancel":
        screenshot.cancelCapture()
        return 0
    case "binding":
        return screenshot.updateBinding(arg)
    case "recordShortcut":
        screenshot.recordingShortcut = (arg == "on")
        return 0
    case "closePins":
        ScreenshotPinManager.shared.closeAll()
        ScreenshotTranslateManager.shared.closeAll()
        return 0
    case "setConfig":
        return ScreenshotTranslateStore.saveConfigJSON(arg)
    case "openPermissions":
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"),
              NSWorkspace.shared.open(url) else { return -3 }
        return 0
    default:
        return -1
    }
}

@_cdecl("screenshot_get_config")
func screenshotGetConfig() -> UnsafeMutablePointer<CChar>? {
    strdup(ScreenshotTranslateStore.loadConfigJSON())
}

@_cdecl("screenshot_free_string")
func screenshotFreeString(_ ptr: UnsafeMutablePointer<CChar>?) {
    if let ptr { free(ptr) }
}

// MARK: - Screenshot Controller

private final class ScreenshotController: NSObject, ScreenshotOverlayDelegate {
    static let signature: OSType = 0x534F4C53 // 'SOLS'

    var callback: ScreenshotCallback?
    var recordingShortcut = false

    private var hotkeyRef: EventHotKeyRef?
    private var currentKey = HotKey("Control+Alt+KeyA")!
    private var isCapturing = false
    private var overlays: [ScreenshotOverlayWindow] = []
    private var previousFrontmostApp: NSRunningApplication?

    private func emit(_ phase: String, _ message: String = "") {
        phase.withCString { p in
            message.withCString { m in
                callback?(p, m)
            }
        }
    }

    func updateBinding(_ combo: String) -> Int32 {
        guard let next = HotKey(combo) else { return -2 }
        if next == currentKey && hotkeyRef != nil {
            return 0
        }
        guard let replacement = next.register(1, signature: Self.signature) else {
            return -2
        }
        if let old = hotkeyRef {
            UnregisterEventHotKey(old)
        }
        hotkeyRef = replacement
        currentKey = next
        return 0
    }

    func handleGlobalHotkey() {
        if recordingShortcut {
            emit("shortcut")
            return
        }
        if isCapturing || !overlays.isEmpty {
            cancelCapture()
        } else {
            startCapture()
        }
    }

    func startCapture() {
        guard !isCapturing else { return }
        if !overlays.isEmpty {
            cancelCapture()
        }

        if !CGPreflightScreenCaptureAccess() {
            CGRequestScreenCaptureAccess()
            promptScreenRecordingPermission()
            emit("permission", "需要屏幕录制权限，请在系统设置中允许 SoloLab 录屏后重试")
            return
        }

        let screens = NSScreen.screens
        guard !screens.isEmpty else {
            emit("error", "未检测到可用显示器")
            return
        }

        isCapturing = true
        if let front = NSWorkspace.shared.frontmostApplication,
           front.processIdentifier != getpid() {
            previousFrontmostApp = front
        } else {
            previousFrontmostApp = nil
        }
        let windowRectsByDisplay = Self.collectOnScreenWindowRects(for: screens)

        captureAllScreens(screens) { [weak self] captures in
            DispatchQueue.main.async {
                guard let self else { return }
                self.isCapturing = false
                guard !captures.isEmpty else {
                    self.emit("error", "截屏失败，请检查屏幕录制权限")
                    return
                }
                self.presentOverlays(captures: captures, windowRectsByDisplay: windowRectsByDisplay)
            }
        }
    }

    func cancelCapture() {
        isCapturing = false
        closeOverlays()
        emit("cancelled")
    }

    private func closeOverlays(restorePreviousApp: Bool = true) {
        let current = overlays
        overlays.removeAll()
        for win in current {
            win.tearDown()
        }
        NSCursor.arrow.set()
        let prev = previousFrontmostApp
        previousFrontmostApp = nil
        if restorePreviousApp, NSApp.isActive, let prev, !prev.isTerminated {
            prev.activate(options: [])
        }
    }

    private func promptScreenRecordingPermission() {
        DispatchQueue.main.async {
            NSApp.activate(ignoringOtherApps: true)
            let alert = NSAlert()
            alert.messageText = "需要屏幕录制权限"
            alert.informativeText = "SoloLab 需要「录屏与系统录音」权限以截取屏幕画面。授权后可能需要重启应用生效。"
            alert.addButton(withTitle: "打开系统设置")
            alert.addButton(withTitle: "取消")
            if alert.runModal() == .alertFirstButtonReturn,
               let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
                NSWorkspace.shared.open(url)
            }
        }
    }

    private func presentOverlays(
        captures: [(screen: NSScreen, displayID: CGDirectDisplayID, image: CGImage)],
        windowRectsByDisplay: [CGDirectDisplayID: [CGRect]]
    ) {
        let savedPreviousApp = previousFrontmostApp
        closeOverlays(restorePreviousApp: false)
        previousFrontmostApp = savedPreviousApp
        let mouseLocation = NSEvent.mouseLocation
        var activeOverlay: ScreenshotOverlayWindow?

        for item in captures {
            let rects = windowRectsByDisplay[item.displayID] ?? []
            let overlay = ScreenshotOverlayWindow(
                screen: item.screen,
                image: item.image,
                windowRects: rects,
                delegate: self
            )
            overlays.append(overlay)
            if item.screen.frame.contains(mouseLocation) {
                activeOverlay = overlay
            }
        }

        // Keep SoloLab's main window in the background; the non-activating overlay panel
        // handles key/mouse events directly without raising the main app window.
        for overlay in overlays {
            overlay.orderFrontRegardless()
        }

        let initial = activeOverlay ?? overlays.first
        if let initial {
            initial.setActiveMonitor(true)
            initial.makeKeyAndOrderFront(nil)
            initial.makeFirstResponder(initial.canvasView)
        }
    }

    // MARK: - ScreenshotOverlayDelegate

    func overlayDidActivate(_ overlay: ScreenshotOverlayWindow) {
        for win in overlays {
            win.setActiveMonitor(win === overlay)
        }
        overlay.makeKeyAndOrderFront(nil)
        overlay.makeFirstResponder(overlay.canvasView)
    }

    func overlayDidLockSelection(_ overlay: ScreenshotOverlayWindow) {
        for win in overlays {
            win.setActiveMonitor(win === overlay)
            win.setLockedElsewhere(win !== overlay)
        }
    }

    func overlayDidCopyColor(_ hex: String, on screen: NSScreen) {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(hex, forType: .string)
        closeOverlays()
        ScreenshotToast.shared.show("已复制色值 \(hex)", on: screen)
        emit("colorCopied", hex)
    }

    func overlayDidConfirm(cgImage: CGImage, nsImage: NSImage, on screen: NSScreen) {
        let ok = ScreenshotExporter.copyToPasteboard(cgImage: cgImage, nsImage: nsImage)
        closeOverlays()
        if ok {
            ScreenshotToast.shared.show("已复制到剪贴板", on: screen)
            emit("copied")
        } else {
            emit("error", "写入剪贴板失败")
        }
    }

    func overlayDidSave(cgImage: CGImage, on screen: NSScreen) {
        let prev = previousFrontmostApp
        closeOverlays(restorePreviousApp: false)
        ScreenshotExporter.saveWithPanel(cgImage: cgImage) { [weak self] saved, info in
            if let prev, !prev.isTerminated {
                prev.activate(options: [])
            }
            if saved {
                ScreenshotToast.shared.show("已保存截图", on: screen)
                self?.emit("saved", info ?? "")
            } else if let info {
                ScreenshotToast.shared.show(info, on: screen)
                self?.emit("error", info)
            } else {
                self?.emit("cancelled")
            }
        }
    }

    func overlayDidPin(cgImage: CGImage, nsImage: NSImage, screenFrame: CGRect) {
        closeOverlays()
        ScreenshotPinManager.shared.pin(cgImage: cgImage, nsImage: nsImage, screenFrame: screenFrame)
        emit("pinned")
    }

    func overlayDidTranslate(cgImage: CGImage, nsImage: NSImage, screenFrame: CGRect) {
        closeOverlays()
        ScreenshotTranslateManager.shared.translate(
            cgImage: cgImage,
            nsImage: nsImage,
            anchorScreenFrame: screenFrame,
            onOpenSettings: { [weak self] in
                NSApp.activate(ignoringOtherApps: true)
                self?.emit("openSettings")
            }
        )
        emit("translating")
    }

    func overlayDidCancel() {
        cancelCapture()
    }

    // MARK: - Window Snapping Bounds

    private static func collectOnScreenWindowRects(for screens: [NSScreen]) -> [CGDirectDisplayID: [CGRect]] {
        var result: [CGDirectDisplayID: [CGRect]] = [:]
        guard let primaryHeight = screens.first?.frame.height,
              let infoList = CGWindowListCopyWindowInfo(
                  [.optionOnScreenOnly, .excludeDesktopElements],
                  kCGNullWindowID
              ) as? [[String: Any]] else {
            return result
        }

        for screen in screens {
            if let displayID = displayID(for: screen) {
                result[displayID] = []
            }
        }

        for entry in infoList {
            let layer = (entry[kCGWindowLayer as String] as? Int) ?? 0
            if layer < 0 || layer >= 1000 { continue }
            let alpha = (entry[kCGWindowAlpha as String] as? Double) ?? 1.0
            if alpha <= 0.01 { continue }
            if let owner = entry[kCGWindowOwnerName as String] as? String,
               owner == "Window Server" || owner == "Dock" {
                continue
            }
            guard let boundsDict = entry[kCGWindowBounds as String] as? NSDictionary,
                  let quartzRect = CGRect(dictionaryRepresentation: boundsDict),
                  quartzRect.width >= 24, quartzRect.height >= 24 else {
                continue
            }

            // Convert Quartz global coordinates (top-left of primary screen) to AppKit global coordinates.
            let appKitGlobal = CGRect(
                x: quartzRect.origin.x,
                y: primaryHeight - quartzRect.origin.y - quartzRect.size.height,
                width: quartzRect.size.width,
                height: quartzRect.size.height
            )

            for screen in screens {
                guard let displayID = displayID(for: screen) else { continue }
                let clipped = appKitGlobal.intersection(screen.frame)
                if clipped.width >= 24 && clipped.height >= 24 {
                    let localRect = CGRect(
                        x: clipped.origin.x - screen.frame.origin.x,
                        y: clipped.origin.y - screen.frame.origin.y,
                        width: clipped.width,
                        height: clipped.height
                    )
                    result[displayID, default: []].append(localRect)
                }
            }
        }
        return result
    }

    private static func displayID(for screen: NSScreen) -> CGDirectDisplayID? {
        screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID
    }

    // MARK: - Multi-Monitor Capture (ScreenCaptureKit on macOS 14+, screencapture CLI fallback on 12-13)

    private func captureAllScreens(
        _ screens: [NSScreen],
        completion: @escaping ([(screen: NSScreen, displayID: CGDirectDisplayID, image: CGImage)]) -> Void
    ) {
        let specs: [(index: Int, id: CGDirectDisplayID, width: Int, height: Int)] = screens.enumerated().compactMap { idx, screen in
            guard let id = Self.displayID(for: screen) else { return nil }
            let scale = screen.backingScaleFactor
            return (
                idx,
                id,
                max(1, Int(round(screen.frame.width * scale))),
                max(1, Int(round(screen.frame.height * scale)))
            )
        }
        let screenByID: [CGDirectDisplayID: NSScreen] = Dictionary(
            uniqueKeysWithValues: screens.compactMap { screen in
                Self.displayID(for: screen).map { ($0, screen) }
            }
        )

        func finishWithImages(_ images: [(CGDirectDisplayID, CGImage)]) {
            DispatchQueue.main.async {
                let mapped = images.compactMap { id, img -> (NSScreen, CGDirectDisplayID, CGImage)? in
                    guard let screen = screenByID[id] else { return nil }
                    return (screen, id, img)
                }
                completion(mapped)
            }
        }

        if #available(macOS 14.0, *) {
            Task.detached(priority: .userInitiated) {
                let captured = await Self.captureWithScreenCaptureKit(specs: specs)
                if !captured.isEmpty {
                    finishWithImages(captured)
                } else {
                    finishWithImages(Self.captureWithCLI(specs: specs))
                }
            }
        } else {
            DispatchQueue.global(qos: .userInitiated).async {
                finishWithImages(Self.captureWithCLI(specs: specs))
            }
        }
    }

    @available(macOS 14.0, *)
    private static func captureWithScreenCaptureKit(
        specs: [(index: Int, id: CGDirectDisplayID, width: Int, height: Int)]
    ) async -> [(CGDirectDisplayID, CGImage)] {
        guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true) else {
            return []
        }

        let displayByID: [CGDirectDisplayID: SCDisplay] = Dictionary(
            uniqueKeysWithValues: content.displays.map { ($0.displayID, $0) }
        )

        return await withTaskGroup(of: (CGDirectDisplayID, CGImage)?.self) { group in
            for spec in specs {
                guard let display = displayByID[spec.id] else { continue }
                group.addTask {
                    let filter = SCContentFilter(display: display, excludingWindows: [])
                    let config = SCStreamConfiguration()
                    config.width = spec.width
                    config.height = spec.height
                    config.showsCursor = false
                    config.capturesAudio = false
                    config.pixelFormat = kCVPixelFormatType_32BGRA
                    config.colorSpaceName = CGColorSpace.sRGB
                    guard let image = try? await SCScreenshotManager.captureImage(
                        contentFilter: filter,
                        configuration: config
                    ) else { return nil }
                    return (spec.id, image)
                }
            }
            var results: [(CGDirectDisplayID, CGImage)] = []
            for await item in group {
                if let item { results.append(item) }
            }
            return results
        }
    }

    private static func captureWithCLI(
        specs: [(index: Int, id: CGDirectDisplayID, width: Int, height: Int)]
    ) -> [(CGDirectDisplayID, CGImage)] {
        var results: [(CGDirectDisplayID, CGImage)] = []
        let tempDir = FileManager.default.temporaryDirectory
        for spec in specs {
            let fileURL = tempDir.appendingPathComponent("sololab-cap-\(UUID().uuidString).png")
            defer { try? FileManager.default.removeItem(at: fileURL) }
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
            proc.arguments = ["-x", "-D", "\(spec.index + 1)", "-t", "png", fileURL.path]
            do {
                try proc.run()
                proc.waitUntilExit()
                guard proc.terminationStatus == 0,
                      let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
                      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                    continue
                }
                results.append((spec.id, image))
            } catch {
                continue
            }
        }
        return results
    }
}
