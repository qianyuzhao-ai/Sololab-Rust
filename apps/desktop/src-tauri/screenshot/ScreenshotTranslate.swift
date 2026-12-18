import AppKit
import ImageIO
import Security
import UniformTypeIdentifiers

// MARK: - Translation Configuration (UserDefaults + macOS Keychain)

struct ScreenshotTranslateConfig: Codable {
    var baseUrl: String
    var model: String
    var targetLang: String
    var hasApiKey: Bool
    var apiKeyHint: String
}

private struct ScreenshotTranslateConfigUpdate: Decodable {
    var baseUrl: String?
    var model: String?
    var targetLang: String?
    var apiKey: String?
    var clearApiKey: Bool?
}

enum ScreenshotTranslateStore {
    static let defaultBaseUrl = "https://api.deepseek.com/v1"
    static let defaultModel = "deepseek-flash"
    static let defaultTargetLang = "auto"

    private static let baseUrlKey = "screenshotTranslateBaseUrl"
    private static let modelKey = "screenshotTranslateModel"
    private static let targetLangKey = "screenshotTranslateTargetLang"

    private static let keychainQuery: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.sololab.app.screenshot",
        kSecAttrAccount as String: "Translate Vision API",
    ]

    static func loadApiKey() -> String? {
        var request = keychainQuery
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let bytes = item as? Data,
              let key = String(data: bytes, encoding: .utf8),
              !key.isEmpty else {
            return nil
        }
        return key
    }

    @discardableResult
    static func saveApiKey(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            let status = SecItemDelete(keychainQuery as CFDictionary)
            return status == errSecSuccess || status == errSecItemNotFound
        }
        let data = [kSecValueData as String: Data(trimmed.utf8)]
        let update = SecItemUpdate(keychainQuery as CFDictionary, data as CFDictionary)
        if update == errSecItemNotFound {
            let merged = keychainQuery.merging(data) { _, new in new }
            return SecItemAdd(merged as CFDictionary, nil) == errSecSuccess
        }
        return update == errSecSuccess
    }

    static func maskedHint(for key: String?) -> String {
        guard let key, !key.isEmpty else { return "" }
        if key.count <= 8 {
            return String(repeating: "•", count: max(4, key.count))
        }
        let prefix = key.prefix(3)
        let suffix = key.suffix(4)
        return "\(prefix)••••\(suffix)"
    }

    static func loadConfig() -> ScreenshotTranslateConfig {
        let defaults = UserDefaults.standard
        let baseUrl = (defaults.string(forKey: baseUrlKey) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let model = (defaults.string(forKey: modelKey) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let targetLang = (defaults.string(forKey: targetLangKey) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let apiKey = loadApiKey()
        return ScreenshotTranslateConfig(
            baseUrl: baseUrl.isEmpty ? defaultBaseUrl : baseUrl,
            model: model.isEmpty ? defaultModel : model,
            targetLang: targetLang.isEmpty ? defaultTargetLang : targetLang,
            hasApiKey: apiKey != nil,
            apiKeyHint: maskedHint(for: apiKey)
        )
    }

    static func loadConfigJSON() -> String {
        let config = loadConfig()
        guard let data = try? JSONEncoder().encode(config),
              let str = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return str
    }

    static func saveConfigJSON(_ json: String) -> Int32 {
        guard let data = json.data(using: .utf8),
              let update = try? JSONDecoder().decode(ScreenshotTranslateConfigUpdate.self, from: data) else {
            return -2
        }
        let defaults = UserDefaults.standard
        if let baseUrl = update.baseUrl {
            let trimmed = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
            defaults.set(trimmed.isEmpty ? defaultBaseUrl : trimmed, forKey: baseUrlKey)
        }
        if let model = update.model {
            let trimmed = model.trimmingCharacters(in: .whitespacesAndNewlines)
            defaults.set(trimmed.isEmpty ? defaultModel : trimmed, forKey: modelKey)
        }
        if let targetLang = update.targetLang {
            let trimmed = targetLang.trimmingCharacters(in: .whitespacesAndNewlines)
            defaults.set(trimmed.isEmpty ? defaultTargetLang : trimmed, forKey: targetLangKey)
        }
        if update.clearApiKey == true {
            guard saveApiKey("") else { return -3 }
        } else if let apiKey = update.apiKey {
            let trimmed = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                guard saveApiKey(trimmed) else { return -3 }
            }
        }
        return 0
    }

    static func saveTargetLang(_ lang: String) {
        UserDefaults.standard.set(lang, forKey: targetLangKey)
    }

    static func completionsURL(from baseUrl: String) -> URL? {
        var trimmed = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasSuffix("/chat/completions") {
            return URL(string: trimmed)
        }
        return URL(string: "\(trimmed)/chat/completions")
    }
}

// MARK: - Target Language Presets

enum TranslateLanguage: String, CaseIterable {
    case auto = "auto"
    case zhCN = "zh-CN"
    case en = "en"
    case ja = "ja"
    case ko = "ko"

    var label: String {
        switch self {
        case .auto: return "自动互译"
        case .zhCN: return "简体中文"
        case .en: return "English"
        case .ja: return "日本語"
        case .ko: return "한국어"
        }
    }

    var promptInstruction: String {
        switch self {
        case .auto:
            return "Recognize all text in the screenshot. If the text is primarily Simplified or Traditional Chinese, translate it into natural English; otherwise translate it into natural Simplified Chinese."
        case .zhCN:
            return "Recognize all text in the screenshot and translate it into natural Simplified Chinese."
        case .en:
            return "Recognize all text in the screenshot and translate it into natural English."
        case .ja:
            return "Recognize all text in the screenshot and translate it into natural Japanese."
        case .ko:
            return "Recognize all text in the screenshot and translate it into natural Korean."
        }
    }
}

// MARK: - Vision API Streaming Client

private enum TranslateClientError: LocalizedError {
    case missingApiKey
    case invalidEndpoint
    case imageEncodingFailed
    case httpError(Int, String)
    case emptyResponse

    var errorDescription: String? {
        switch self {
        case .missingApiKey:
            return "尚未配置视觉模型 API Key，请前往「设置 → 截屏」填写"
        case .invalidEndpoint:
            return "API Base URL 格式无效，请在「设置 → 截屏」检查"
        case .imageEncodingFailed:
            return "截图图片编码失败"
        case let .httpError(code, msg):
            return "请求失败 (\(code))：\(msg)"
        case .emptyResponse:
            return "模型未返回翻译内容"
        }
    }
}

private enum VisionTranslateClient {
    private static let systemPrompt = """
You are a precise screenshot OCR and translation assistant.
Extract all readable text from the screenshot image and translate it accurately according to the user's target language instruction.
Always output strictly in two sections using these exact markers on their own lines:
[ORIGINAL]
<extracted text preserving natural line breaks and layout>
[TRANSLATION]
<natural, accurate translation preserving paragraph structure>
Do not include any commentary, markdown fences, or notes outside these two sections.
If no readable text is present in the image, output:
[ORIGINAL]
(未识别到文字)
[TRANSLATION]
图片中未检测到可翻译的文字。
"""

    static func encodeImageDataURL(_ cgImage: CGImage) -> String? {
        let prepared = downscaleIfNeeded(cgImage, maxDimension: 2048)
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            data as CFMutableData,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else { return nil }
        let props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: 0.86]
        CGImageDestinationAddImage(dest, prepared, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        let base64 = (data as Data).base64EncodedString()
        return "data:image/jpeg;base64,\(base64)"
    }

    private static func downscaleIfNeeded(_ image: CGImage, maxDimension: Int) -> CGImage {
        let w = image.width
        let h = image.height
        let longest = max(w, h)
        guard longest > maxDimension, longest > 0 else { return image }
        let ratio = CGFloat(maxDimension) / CGFloat(longest)
        let newW = max(1, Int(round(CGFloat(w) * ratio)))
        let newH = max(1, Int(round(CGFloat(h) * ratio)))
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: newW,
            height: newH,
            bitsPerComponent: 8,
            bytesPerRow: newW * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return image }
        ctx.interpolationQuality = .high
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: newW, height: newH))
        return ctx.makeImage() ?? image
    }

    static func parseSections(_ raw: String) -> (original: String, translation: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return ("", "") }

        if let transRange = trimmed.range(of: "[TRANSLATION]") {
            let before = String(trimmed[..<transRange.lowerBound])
            let after = String(trimmed[transRange.upperBound...])
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let orig: String
            if let origRange = before.range(of: "[ORIGINAL]") {
                orig = String(before[origRange.upperBound...])
                    .trimmingCharacters(in: .whitespacesAndNewlines)
            } else {
                orig = before.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            return (orig, after)
        }

        if let origRange = trimmed.range(of: "[ORIGINAL]") {
            let orig = String(trimmed[origRange.upperBound...])
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return (orig, "")
        }

        return ("", trimmed)
    }

    static func streamTranslate(
        imageDataURL: String,
        config: ScreenshotTranslateConfig,
        apiKey: String,
        language: TranslateLanguage,
        onChunk: @escaping @Sendable (String) -> Void
    ) async throws -> String {
        guard let url = ScreenshotTranslateStore.completionsURL(from: config.baseUrl) else {
            throw TranslateClientError.invalidEndpoint
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("text/event-stream, application/json", forHTTPHeaderField: "Accept")

        let payload: [String: Any] = [
            "model": config.model,
            "stream": true,
            "temperature": 0.1,
            "messages": [
                [
                    "role": "system",
                    "content": systemPrompt,
                ],
                [
                    "role": "user",
                    "content": [
                        [
                            "type": "text",
                            "text": language.promptInstruction,
                        ],
                        [
                            "type": "image_url",
                            "image_url": [
                                "url": imageDataURL,
                            ],
                        ],
                    ],
                ],
            ],
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw TranslateClientError.emptyResponse
        }

        if !(200...299).contains(http.statusCode) {
            var errorBody = Data()
            for try await b in bytes {
                errorBody.append(b)
                if errorBody.count > 4096 { break }
            }
            let message = extractErrorMessage(from: errorBody) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw TranslateClientError.httpError(http.statusCode, message)
        }

        let contentType = http.value(forHTTPHeaderField: "Content-Type")?.lowercased() ?? ""
        if contentType.contains("application/json") {
            var body = Data()
            for try await b in bytes { body.append(b) }
            if let text = extractNonStreamContent(from: body), !text.isEmpty {
                onChunk(text)
                return text
            }
            throw TranslateClientError.emptyResponse
        }

        var accumulated = ""
        for try await line in bytes.lines {
            try Task.checkCancellation()
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            guard trimmed.hasPrefix("data:") else { continue }
            let payloadText = String(trimmed.dropFirst(5)).trimmingCharacters(in: .whitespaces)
            if payloadText == "[DONE]" { break }
            guard let jsonData = payloadText.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: jsonData) as? [String: Any],
                  let choices = obj["choices"] as? [[String: Any]],
                  let first = choices.first else {
                continue
            }
            if let delta = first["delta"] as? [String: Any],
               let piece = delta["content"] as? String,
               !piece.isEmpty {
                accumulated += piece
                onChunk(accumulated)
            } else if let msg = first["message"] as? [String: Any],
                      let piece = msg["content"] as? String,
                      !piece.isEmpty {
                accumulated += piece
                onChunk(accumulated)
            }
        }

        if accumulated.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw TranslateClientError.emptyResponse
        }
        return accumulated
    }

    private static func extractErrorMessage(from data: Data) -> String? {
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let err = obj["error"] as? [String: Any], let msg = err["message"] as? String {
                return msg
            }
            if let msg = obj["message"] as? String {
                return msg
            }
        }
        let raw = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (raw?.isEmpty == false) ? raw : nil
    }

    private static func extractNonStreamContent(from data: Data) -> String? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = obj["choices"] as? [[String: Any]],
              let first = choices.first,
              let message = first["message"] as? [String: Any] else {
            return nil
        }
        if let text = message["content"] as? String {
            return text
        }
        if let parts = message["content"] as? [[String: Any]] {
            return parts.compactMap { $0["text"] as? String }.joined()
        }
        return nil
    }
}

// MARK: - Floating Translation Result Window

final class ScreenshotTranslateManager {
    static let shared = ScreenshotTranslateManager()
    private var activePanel: TranslateResultPanel?

    func translate(
        cgImage: CGImage,
        nsImage: NSImage,
        anchorScreenFrame: CGRect,
        onOpenSettings: @escaping () -> Void
    ) {
        activePanel?.closeSilently()
        let panel = TranslateResultPanel(
            cgImage: cgImage,
            nsImage: nsImage,
            anchorScreenFrame: anchorScreenFrame,
            onOpenSettings: onOpenSettings,
            onClose: { [weak self] closed in
                if self?.activePanel === closed {
                    self?.activePanel = nil
                }
            }
        )
        activePanel = panel
        panel.makeKeyAndOrderFront(nil)
        panel.startTranslation()
    }

    func closeAll() {
        activePanel?.closeSilently()
        activePanel = nil
    }
}

private final class TranslateResultPanel: NSPanel {
    private let cgImage: CGImage
    private let nsImage: NSImage
    private let onOpenSettings: () -> Void
    private var onClose: ((TranslateResultPanel) -> Void)?

    private var currentTask: Task<Void, Never>?
    private var selectedLang: TranslateLanguage
    private var lastOriginal: String = ""
    private var lastTranslation: String = ""

    private let rootView = NSVisualEffectView()
    private let titleLabel = NSTextField(labelWithString: "截图翻译")
    private let modelBadge = NSTextField(labelWithString: "")
    private let langPopup = NSPopUpButton()
    private let closeButton = NSButton()

    private let transHeader = NSTextField(labelWithString: "译文")
    private let transScroll = NSScrollView()
    private let transTextView = NSTextView()

    private let origHeader = NSTextField(labelWithString: "识别原文")
    private let origScroll = NSScrollView()
    private let origTextView = NSTextView()

    private let spinner = NSProgressIndicator()
    private let statusLabel = NSTextField(labelWithString: "")
    private let settingsButton = NSButton()
    private let retryButton = NSButton()
    private let copyOrigButton = NSButton()
    private let copyTransButton = NSButton()

    init(
        cgImage: CGImage,
        nsImage: NSImage,
        anchorScreenFrame: CGRect,
        onOpenSettings: @escaping () -> Void,
        onClose: @escaping (TranslateResultPanel) -> Void
    ) {
        self.cgImage = cgImage
        self.nsImage = nsImage
        self.onOpenSettings = onOpenSettings
        self.onClose = onClose
        let cfg = ScreenshotTranslateStore.loadConfig()
        self.selectedLang = TranslateLanguage(rawValue: cfg.targetLang) ?? .auto

        let panelSize = NSSize(width: 440, height: 380)
        let frame = Self.computeInitialFrame(size: panelSize, near: anchorScreenFrame)

        super.init(
            contentRect: frame,
            styleMask: [.borderless, .resizable, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .floating
        isMovableByWindowBackground = true
        minSize = NSSize(width: 360, height: 280)
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

        setupViews(modelName: cfg.model)
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    private static func computeInitialFrame(size: NSSize, near anchor: CGRect) -> NSRect {
        let screen = NSScreen.screens.first { $0.frame.intersects(anchor) } ?? NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let gap: CGFloat = 12

        // Prefer right of selection, then left, then below, then centered on screen
        var x = anchor.maxX + gap
        var y = anchor.maxY - size.height
        if x + size.width > visible.maxX - 8 {
            let leftX = anchor.minX - gap - size.width
            if leftX >= visible.minX + 8 {
                x = leftX
            } else {
                x = visible.midX - size.width / 2
            }
        }
        y = max(visible.minY + 12, min(visible.maxY - size.height - 12, y))
        x = max(visible.minX + 12, min(visible.maxX - size.width - 12, x))
        return NSRect(x: round(x), y: round(y), width: size.width, height: size.height)
    }

    private func setupViews(modelName: String) {
        rootView.frame = NSRect(origin: .zero, size: frame.size)
        rootView.autoresizingMask = [.width, .height]
        rootView.material = .popover
        rootView.blendingMode = .behindWindow
        rootView.state = .active
        rootView.wantsLayer = true
        rootView.layer?.cornerRadius = 12
        rootView.layer?.masksToBounds = true
        rootView.layer?.borderWidth = 1
        rootView.layer?.borderColor = NSColor.separatorColor.withAlphaComponent(0.35).cgColor
        contentView = rootView

        // Header
        titleLabel.font = NSFont.systemFont(ofSize: 13.5, weight: .semibold)
        titleLabel.textColor = .labelColor
        titleLabel.translatesAutoresizingMaskIntoConstraints = false

        modelBadge.stringValue = modelName
        modelBadge.font = NSFont.monospacedSystemFont(ofSize: 10.5, weight: .medium)
        modelBadge.textColor = .secondaryLabelColor
        modelBadge.wantsLayer = true
        modelBadge.drawsBackground = true
        modelBadge.backgroundColor = NSColor.controlBackgroundColor.withAlphaComponent(0.7)
        modelBadge.layer?.cornerRadius = 5
        modelBadge.layer?.masksToBounds = true
        modelBadge.alignment = .center
        modelBadge.translatesAutoresizingMaskIntoConstraints = false

        langPopup.controlSize = .small
        langPopup.font = NSFont.systemFont(ofSize: 11.5)
        for lang in TranslateLanguage.allCases {
            langPopup.addItem(withTitle: lang.label)
        }
        if let idx = TranslateLanguage.allCases.firstIndex(of: selectedLang) {
            langPopup.selectItem(at: idx)
        }
        langPopup.target = self
        langPopup.action = #selector(languageChanged)
        langPopup.translatesAutoresizingMaskIntoConstraints = false

        closeButton.isBordered = false
        closeButton.image = NSImage(systemSymbolName: "xmark", accessibilityDescription: "关闭")
        closeButton.contentTintColor = .secondaryLabelColor
        closeButton.target = self
        closeButton.action = #selector(dismissPanel)
        closeButton.translatesAutoresizingMaskIntoConstraints = false

        let topDivider = NSBox()
        topDivider.boxType = .separator
        topDivider.translatesAutoresizingMaskIntoConstraints = false

        // Translation section
        transHeader.font = NSFont.systemFont(ofSize: 11.5, weight: .semibold)
        transHeader.textColor = .secondaryLabelColor
        transHeader.translatesAutoresizingMaskIntoConstraints = false

        configureTextView(transTextView, scrollView: transScroll, fontSize: 13.5, color: .labelColor)

        // Original section
        origHeader.font = NSFont.systemFont(ofSize: 11.5, weight: .semibold)
        origHeader.textColor = .secondaryLabelColor
        origHeader.translatesAutoresizingMaskIntoConstraints = false

        configureTextView(origTextView, scrollView: origScroll, fontSize: 12.5, color: .secondaryLabelColor)

        let bottomDivider = NSBox()
        bottomDivider.boxType = .separator
        bottomDivider.translatesAutoresizingMaskIntoConstraints = false

        // Footer
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        spinner.translatesAutoresizingMaskIntoConstraints = false

        statusLabel.font = NSFont.systemFont(ofSize: 11.5)
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.lineBreakMode = .byTruncatingTail
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        settingsButton.title = "前往截图设置"
        settingsButton.bezelStyle = .rounded
        settingsButton.controlSize = .small
        settingsButton.target = self
        settingsButton.action = #selector(handleOpenSettings)
        settingsButton.isHidden = true
        settingsButton.translatesAutoresizingMaskIntoConstraints = false

        retryButton.title = "重试"
        retryButton.bezelStyle = .rounded
        retryButton.controlSize = .small
        retryButton.target = self
        retryButton.action = #selector(handleRetry)
        retryButton.translatesAutoresizingMaskIntoConstraints = false

        copyOrigButton.title = "复制原文"
        copyOrigButton.bezelStyle = .rounded
        copyOrigButton.controlSize = .small
        copyOrigButton.target = self
        copyOrigButton.action = #selector(handleCopyOriginal)
        copyOrigButton.isEnabled = false
        copyOrigButton.translatesAutoresizingMaskIntoConstraints = false

        copyTransButton.title = "复制译文"
        copyTransButton.bezelStyle = .rounded
        copyTransButton.controlSize = .small
        copyTransButton.keyEquivalent = "\r"
        copyTransButton.contentTintColor = ScreenshotPalette.green
        copyTransButton.target = self
        copyTransButton.action = #selector(handleCopyTranslation)
        copyTransButton.isEnabled = false
        copyTransButton.translatesAutoresizingMaskIntoConstraints = false

        let actionStack = NSStackView(views: [settingsButton, retryButton, copyOrigButton, copyTransButton])
        actionStack.orientation = .horizontal
        actionStack.alignment = .centerY
        actionStack.spacing = 6
        actionStack.detachesHiddenViews = true
        actionStack.translatesAutoresizingMaskIntoConstraints = false

        for v in [
            titleLabel, modelBadge, langPopup, closeButton, topDivider,
            transHeader, transScroll, origHeader, origScroll,
            bottomDivider, spinner, statusLabel, actionStack,
        ] {
            rootView.addSubview(v)
        }

        NSLayoutConstraint.activate([
            titleLabel.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 14),
            titleLabel.topAnchor.constraint(equalTo: rootView.topAnchor, constant: 12),

            modelBadge.leadingAnchor.constraint(equalTo: titleLabel.trailingAnchor, constant: 8),
            modelBadge.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            modelBadge.widthAnchor.constraint(greaterThanOrEqualToConstant: 70),

            closeButton.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -10),
            closeButton.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            closeButton.widthAnchor.constraint(equalToConstant: 22),
            closeButton.heightAnchor.constraint(equalToConstant: 22),

            langPopup.trailingAnchor.constraint(equalTo: closeButton.leadingAnchor, constant: -6),
            langPopup.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),

            topDivider.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            topDivider.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            topDivider.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 10),

            transHeader.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 14),
            transHeader.topAnchor.constraint(equalTo: topDivider.bottomAnchor, constant: 10),

            transScroll.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 12),
            transScroll.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -12),
            transScroll.topAnchor.constraint(equalTo: transHeader.bottomAnchor, constant: 5),

            origHeader.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 14),
            origHeader.topAnchor.constraint(equalTo: transScroll.bottomAnchor, constant: 10),

            origScroll.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 12),
            origScroll.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -12),
            origScroll.topAnchor.constraint(equalTo: origHeader.bottomAnchor, constant: 5),
            origScroll.bottomAnchor.constraint(equalTo: bottomDivider.topAnchor, constant: -10),
            origScroll.heightAnchor.constraint(equalTo: transScroll.heightAnchor, multiplier: 0.65),

            bottomDivider.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            bottomDivider.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            bottomDivider.bottomAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -44),

            spinner.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 14),
            spinner.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -22),

            statusLabel.leadingAnchor.constraint(equalTo: spinner.trailingAnchor, constant: 6),
            statusLabel.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -22),
            statusLabel.trailingAnchor.constraint(lessThanOrEqualTo: actionStack.leadingAnchor, constant: -8),

            actionStack.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -12),
            actionStack.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -22),
        ])
    }

    private func configureTextView(
        _ textView: NSTextView,
        scrollView: NSScrollView,
        fontSize: CGFloat,
        color: NSColor
    ) {
        textView.isEditable = false
        textView.isSelectable = true
        textView.drawsBackground = false
        textView.font = NSFont.systemFont(ofSize: fontSize)
        textView.textColor = color
        textView.textContainerInset = NSSize(width: 6, height: 6)
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = [.width]
        textView.textContainer?.widthTracksTextView = true

        scrollView.documentView = textView
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = true
        scrollView.backgroundColor = NSColor.textBackgroundColor.withAlphaComponent(0.55)
        scrollView.wantsLayer = true
        scrollView.layer?.cornerRadius = 7
        scrollView.layer?.borderWidth = 0.5
        scrollView.layer?.borderColor = NSColor.separatorColor.withAlphaComponent(0.3).cgColor
        scrollView.translatesAutoresizingMaskIntoConstraints = false
    }

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { // Escape
            dismissPanel()
            return
        }
        super.keyDown(with: event)
    }

    func startTranslation() {
        currentTask?.cancel()
        let config = ScreenshotTranslateStore.loadConfig()
        modelBadge.stringValue = " \(config.model) "
        lastOriginal = ""
        lastTranslation = ""
        transTextView.string = ""
        origTextView.string = ""
        copyOrigButton.isEnabled = false
        copyTransButton.isEnabled = false
        settingsButton.isHidden = true
        copyOrigButton.isHidden = false
        copyTransButton.isHidden = false
        retryButton.isHidden = false
        retryButton.isEnabled = false

        guard let apiKey = ScreenshotTranslateStore.loadApiKey() else {
            showConfigMissing()
            return
        }

        guard let imageDataURL = VisionTranslateClient.encodeImageDataURL(cgImage) else {
            showError("截图编码失败")
            return
        }

        statusLabel.textColor = .secondaryLabelColor
        statusLabel.stringValue = "正在识别与翻译…"
        spinner.startAnimation(nil)

        let lang = selectedLang
        currentTask = Task.detached(priority: .userInitiated) { [weak self] in
            do {
                let finalRaw = try await VisionTranslateClient.streamTranslate(
                    imageDataURL: imageDataURL,
                    config: config,
                    apiKey: apiKey,
                    language: lang,
                    onChunk: { accumulated in
                        let parsed = VisionTranslateClient.parseSections(accumulated)
                        DispatchQueue.main.async {
                            self?.applyStreamUpdate(original: parsed.original, translation: parsed.translation)
                        }
                    }
                )
                let parsed = VisionTranslateClient.parseSections(finalRaw)
                DispatchQueue.main.async {
                    self?.finishSuccess(original: parsed.original, translation: parsed.translation, model: config.model)
                }
            } catch is CancellationError {
                return
            } catch {
                let message = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
                DispatchQueue.main.async {
                    self?.showError(message)
                }
            }
        }
    }

    private func applyStreamUpdate(original: String, translation: String) {
        lastOriginal = original
        lastTranslation = translation
        origTextView.string = original
        transTextView.string = translation.isEmpty ? (original.isEmpty ? "" : "正在生成译文…") : translation
        copyOrigButton.isEnabled = !original.isEmpty
        copyTransButton.isEnabled = !translation.isEmpty
    }

    private func finishSuccess(original: String, translation: String, model: String) {
        spinner.stopAnimation(nil)
        lastOriginal = original
        lastTranslation = translation
        origTextView.string = original.isEmpty ? "（未识别到文字）" : original
        transTextView.string = translation.isEmpty ? original : translation
        copyOrigButton.isEnabled = !original.isEmpty
        copyTransButton.isEnabled = !transTextView.string.isEmpty
        retryButton.isEnabled = true
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.stringValue = "已完成"
    }

    private func showConfigMissing() {
        spinner.stopAnimation(nil)
        transTextView.string = "尚未配置截图翻译所需的视觉模型 API Key。\n\n请前往「设置 → 截屏」填写 API Key（默认使用 DeepSeek Flash 模型，也支持切换其他 OpenAI 兼容的视觉模型）。"
        origTextView.string = ""
        statusLabel.textColor = .systemOrange
        statusLabel.stringValue = "未配置 API Key"
        settingsButton.isHidden = false
        copyOrigButton.isHidden = true
        copyTransButton.isHidden = true
        retryButton.isHidden = true
    }

    private func showError(_ message: String) {
        spinner.stopAnimation(nil)
        transTextView.string = message
        statusLabel.textColor = .systemRed
        statusLabel.stringValue = "翻译失败"
        retryButton.isEnabled = true
    }

    @objc private func languageChanged() {
        let idx = langPopup.indexOfSelectedItem
        guard idx >= 0 && idx < TranslateLanguage.allCases.count else { return }
        selectedLang = TranslateLanguage.allCases[idx]
        ScreenshotTranslateStore.saveTargetLang(selectedLang.rawValue)
        startTranslation()
    }

    @objc private func handleRetry() {
        startTranslation()
    }

    @objc private func handleCopyOriginal() {
        guard !lastOriginal.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(lastOriginal, forType: .string)
        ScreenshotToast.shared.show("已复制原文", on: screen)
    }

    @objc private func handleCopyTranslation() {
        let text = lastTranslation.isEmpty ? transTextView.string : lastTranslation
        guard !text.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        ScreenshotToast.shared.show("已复制译文", on: screen)
    }

    @objc private func handleOpenSettings() {
        dismissPanel()
        onOpenSettings()
    }

    @objc private func dismissPanel() {
        currentTask?.cancel()
        currentTask = nil
        orderOut(nil)
        let cb = onClose
        onClose = nil
        cb?(self)
    }

    func closeSilently() {
        currentTask?.cancel()
        currentTask = nil
        onClose = nil
        orderOut(nil)
    }
}
