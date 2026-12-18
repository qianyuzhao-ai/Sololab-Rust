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

// MARK: - Oreo Design Tokens (Mirrors packages/ui/src/styles/tokens.css)

private struct OreoTheme {
    let isDark: Bool
    let bgBase: NSColor
    let bgElevated: NSColor
    let bgSubtle: NSColor
    let bgHover: NSColor
    let bgPress: NSColor
    let bgInverse: NSColor
    let textPrimary: NSColor
    let textSecondary: NSColor
    let textTertiary: NSColor
    let textOnInverse: NSColor
    let borderDefault: NSColor
    let borderSubtle: NSColor
    let statusSuccess: NSColor
    let statusWarning: NSColor
    let statusError: NSColor
    let codeBg: NSColor

    static let light = OreoTheme(
        isDark: false,
        bgBase: NSColor(srgbRed: 1.0, green: 1.0, blue: 1.0, alpha: 1.0),
        bgElevated: NSColor(srgbRed: 0.976, green: 0.976, blue: 0.976, alpha: 1.0), // #F9F9F9
        bgSubtle: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.05),
        bgHover: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.04),
        bgPress: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.08),
        bgInverse: NSColor(srgbRed: 0.125, green: 0.125, blue: 0.125, alpha: 1.0), // #202020
        textPrimary: NSColor(srgbRed: 0.06, green: 0.06, blue: 0.06, alpha: 1.0),
        textSecondary: NSColor(srgbRed: 0.392, green: 0.392, blue: 0.392, alpha: 1.0), // #646464
        textTertiary: NSColor(srgbRed: 0.514, green: 0.514, blue: 0.514, alpha: 1.0), // #838383
        textOnInverse: NSColor.white,
        borderDefault: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.12),
        borderSubtle: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.08),
        statusSuccess: NSColor(srgbRed: 0.071, green: 0.647, blue: 0.580, alpha: 1.0), // #12A594
        statusWarning: NSColor(srgbRed: 0.937, green: 0.373, blue: 0.0, alpha: 1.0), // #EF5F00
        statusError: NSColor(srgbRed: 0.863, green: 0.243, blue: 0.259, alpha: 1.0), // #DC3E42
        codeBg: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.055)
    )

    static let dark = OreoTheme(
        isDark: true,
        bgBase: NSColor(srgbRed: 0.102, green: 0.102, blue: 0.102, alpha: 1.0), // #1A1A1A
        bgElevated: NSColor(srgbRed: 0.078, green: 0.078, blue: 0.078, alpha: 1.0), // #141414
        bgSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.07),
        bgHover: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.06),
        bgPress: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.11),
        bgInverse: NSColor(srgbRed: 0.988, green: 0.988, blue: 0.988, alpha: 1.0), // #FCFCFC
        textPrimary: NSColor.white,
        textSecondary: NSColor(srgbRed: 0.706, green: 0.706, blue: 0.706, alpha: 1.0), // #B4B4B4
        textTertiary: NSColor(srgbRed: 0.482, green: 0.482, blue: 0.482, alpha: 1.0), // #7B7B7B
        textOnInverse: NSColor(srgbRed: 0.06, green: 0.06, blue: 0.06, alpha: 1.0),
        borderDefault: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.15),
        borderSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.09),
        statusSuccess: NSColor(srgbRed: 0.071, green: 0.647, blue: 0.580, alpha: 1.0),
        statusWarning: NSColor(srgbRed: 0.937, green: 0.373, blue: 0.0, alpha: 1.0),
        statusError: NSColor(srgbRed: 0.863, green: 0.243, blue: 0.259, alpha: 1.0),
        codeBg: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.09)
    )

    static func resolve(for appearance: NSAppearance? = nil) -> OreoTheme {
        let effective = appearance ?? preferredAppAppearance()
        let match = effective.bestMatch(from: [.darkAqua, .aqua])
        return match == .darkAqua ? .dark : .light
    }

    static func preferredAppAppearance() -> NSAppearance {
        // Respect SoloLab's main window theme override (Light / Dark / System).
        if let mainWin = NSApp.windows.first(where: { !$0.isKind(of: NSPanel.self) && $0.isVisible }),
           let explicit = mainWin.appearance {
            return explicit
        }
        return NSApp.effectiveAppearance
    }
}

// MARK: - Rich Text Formatting (Comfortable Leading + Subtle Inline Code)

private func makeOreoAttributedText(
    _ text: String,
    fontSize: CGFloat,
    color: NSColor,
    theme: OreoTheme
) -> NSAttributedString {
    let paragraph = NSMutableParagraphStyle()
    paragraph.lineSpacing = 5.0
    paragraph.paragraphSpacing = 6.0

    let baseFont = NSFont.systemFont(ofSize: fontSize, weight: .regular)
    let codeFont = NSFont.monospacedSystemFont(ofSize: max(11.5, fontSize - 1.0), weight: .regular)
    let baseAttrs: [NSAttributedString.Key: Any] = [
        .font: baseFont,
        .foregroundColor: color,
        .paragraphStyle: paragraph,
    ]
    let codeAttrs: [NSAttributedString.Key: Any] = [
        .font: codeFont,
        .foregroundColor: color,
        .backgroundColor: theme.codeBg,
        .paragraphStyle: paragraph,
    ]

    let result = NSMutableAttributedString()
    let segments = text.components(separatedBy: "`")
    if segments.count < 3 {
        return NSAttributedString(string: text, attributes: baseAttrs)
    }

    for (idx, part) in segments.enumerated() {
        let isCode = (idx % 2 == 1) && (idx < segments.count - 1) && !part.contains("\n") && !part.isEmpty
        if isCode {
            result.append(NSAttributedString(string: " \(part) ", attributes: codeAttrs))
        } else if idx % 2 == 1 && idx == segments.count - 1 {
            // Unclosed trailing backtick during streaming
            result.append(NSAttributedString(string: "`\(part)", attributes: baseAttrs))
        } else {
            result.append(NSAttributedString(string: part, attributes: baseAttrs))
        }
    }
    return result
}

// MARK: - Custom Oreo Controls (Zero Stock Aqua Chrome)

private final class OreoRootView: NSView {
    var onAppearanceChanged: (() -> Void)?

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        onAppearanceChanged?()
    }
}

private enum OreoButtonStyle {
    case primary
    case outline
    case ghost
}

private final class OreoButton: NSView {
    var title: String { didSet { invalidateIntrinsicContentSize(); needsDisplay = true } }
    var symbolName: String? { didSet { invalidateIntrinsicContentSize(); needsDisplay = true } }
    var style: OreoButtonStyle { didSet { needsDisplay = true } }
    var isEnabled: Bool = true { didSet { needsDisplay = true } }
    var theme: OreoTheme = .light { didSet { needsDisplay = true } }
    var onClick: (() -> Void)?

    private var hovered = false
    private var pressed = false
    private var tracking: NSTrackingArea?

    init(title: String, symbolName: String? = nil, style: OreoButtonStyle) {
        self.title = title
        self.symbolName = symbolName
        self.style = style
        super.init(frame: .zero)
    }

    required init?(coder: NSCoder) { fatalError() }

    override var intrinsicContentSize: NSSize {
        let font = NSFont.systemFont(ofSize: 12, weight: .medium)
        let textW = title.isEmpty ? 0 : ceil((title as NSString).size(withAttributes: [.font: font]).width)
        let iconW: CGFloat = symbolName != nil ? 13 : 0
        let gap: CGFloat = (symbolName != nil && !title.isEmpty) ? 5 : 0
        let padX: CGFloat = title.isEmpty ? 7.5 : 11
        return NSSize(width: padX * 2 + iconW + gap + textW, height: 28)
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
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        pressed = false
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        guard isEnabled else { return }
        pressed = true
        needsDisplay = true
    }

    override func mouseUp(with event: NSEvent) {
        guard isEnabled else { return }
        let inside = bounds.contains(convert(event.locationInWindow, from: nil))
        pressed = false
        needsDisplay = true
        if inside { onClick?() }
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        let alpha: CGFloat = isEnabled ? 1.0 : 0.42
        let path = CGPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerWidth: 8, cornerHeight: 8, transform: nil)

        ctx.saveGState()
        ctx.setAlpha(alpha)

        let fgColor: NSColor
        switch style {
        case .primary:
            let bg = pressed
                ? theme.bgInverse.withAlphaComponent(0.82)
                : (hovered ? theme.bgInverse.withAlphaComponent(0.90) : theme.bgInverse)
            ctx.setFillColor(bg.cgColor)
            ctx.addPath(path)
            ctx.fillPath()
            fgColor = theme.textOnInverse

        case .outline:
            let bg = pressed ? theme.bgPress : (hovered ? theme.bgHover : theme.bgBase)
            ctx.setFillColor(bg.cgColor)
            ctx.addPath(path)
            ctx.fillPath()
            ctx.setStrokeColor(theme.borderDefault.cgColor)
            ctx.setLineWidth(1.0)
            ctx.addPath(path)
            ctx.strokePath()
            fgColor = hovered ? theme.textPrimary : theme.textSecondary

        case .ghost:
            if pressed || hovered {
                ctx.setFillColor((pressed ? theme.bgPress : theme.bgSubtle).cgColor)
                ctx.addPath(path)
                ctx.fillPath()
            }
            fgColor = hovered ? theme.textPrimary : theme.textSecondary
        }

        let font = NSFont.systemFont(ofSize: 12, weight: .medium)
        let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: fgColor]
        let textSize = title.isEmpty ? .zero : (title as NSString).size(withAttributes: attrs)
        let iconSide: CGFloat = symbolName != nil ? 12.5 : 0
        let gap: CGFloat = (symbolName != nil && !title.isEmpty) ? 5 : 0
        let totalW = iconSide + gap + textSize.width
        var x = round((bounds.width - totalW) / 2)

        if let symbolName,
           let baseImg = NSImage(systemSymbolName: symbolName, accessibilityDescription: title) {
            let cfg = NSImage.SymbolConfiguration(pointSize: 11.5, weight: .medium)
            let img = baseImg.withSymbolConfiguration(cfg) ?? baseImg
            let tinted = img.tinted(with: fgColor)
            let y = round((bounds.height - iconSide) / 2)
            tinted.draw(in: NSRect(x: x, y: y, width: iconSide, height: iconSide))
            x += iconSide + gap
        }

        if !title.isEmpty {
            let y = round((bounds.height - textSize.height) / 2)
            (title as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: attrs)
        }

        ctx.restoreGState()
    }
}

private final class OreoLanguagePill: NSView {
    var selected: TranslateLanguage = .auto { didSet { invalidateIntrinsicContentSize(); needsDisplay = true } }
    var theme: OreoTheme = .light { didSet { needsDisplay = true } }
    var onSelect: ((TranslateLanguage) -> Void)?

    private var hovered = false
    private var tracking: NSTrackingArea?

    override var intrinsicContentSize: NSSize {
        let font = NSFont.systemFont(ofSize: 12, weight: .medium)
        let w = ceil((selected.label as NSString).size(withAttributes: [.font: font]).width)
        return NSSize(width: w + 28, height: 26)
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
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        let menu = NSMenu()
        for lang in TranslateLanguage.allCases {
            let item = NSMenuItem(title: lang.label, action: #selector(pickLanguage(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = lang.rawValue
            item.state = (lang == selected) ? .on : .off
            menu.addItem(item)
        }
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: -4), in: self)
    }

    @objc private func pickLanguage(_ sender: NSMenuItem) {
        guard let raw = sender.representedObject as? String,
              let lang = TranslateLanguage(rawValue: raw),
              lang != selected else { return }
        selected = lang
        onSelect?(lang)
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        let path = CGPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerWidth: 7, cornerHeight: 7, transform: nil)
        ctx.setFillColor((hovered ? theme.bgSubtle : theme.bgElevated).cgColor)
        ctx.addPath(path)
        ctx.fillPath()
        ctx.setStrokeColor(theme.borderSubtle.cgColor)
        ctx.setLineWidth(1.0)
        ctx.addPath(path)
        ctx.strokePath()

        let fg = hovered ? theme.textPrimary : theme.textSecondary
        let font = NSFont.systemFont(ofSize: 12, weight: .medium)
        let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: fg]
        let textSize = (selected.label as NSString).size(withAttributes: attrs)
        (selected.label as NSString).draw(
            at: NSPoint(x: 9, y: round((bounds.height - textSize.height) / 2)),
            withAttributes: attrs
        )

        // Minimal down chevron
        ctx.saveGState()
        ctx.setStrokeColor(theme.textTertiary.cgColor)
        ctx.setLineWidth(1.3)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        let cx = bounds.maxX - 11
        let cy = bounds.midY
        ctx.move(to: CGPoint(x: cx - 3, y: cy + 1.3))
        ctx.addLine(to: CGPoint(x: cx, y: cy - 1.7))
        ctx.addLine(to: CGPoint(x: cx + 3, y: cy + 1.3))
        ctx.strokePath()
        ctx.restoreGState()
    }
}

private final class OreoDrawerHeader: NSView {
    var expanded: Bool = false { didSet { needsDisplay = true } }
    var previewText: String = "" { didSet { needsDisplay = true } }
    var theme: OreoTheme = .light { didSet { needsDisplay = true } }
    var onToggle: (() -> Void)?

    private var hovered = false
    private var tracking: NSTrackingArea?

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
        onToggle?()
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.setFillColor((hovered ? theme.bgSubtle : theme.bgElevated).cgColor)
        ctx.fill(bounds)

        // Chevron
        ctx.saveGState()
        ctx.setStrokeColor(theme.textTertiary.cgColor)
        ctx.setLineWidth(1.35)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        let cx: CGFloat = 18
        let cy = bounds.midY
        if expanded {
            ctx.move(to: CGPoint(x: cx - 3.2, y: cy + 1.5))
            ctx.addLine(to: CGPoint(x: cx, y: cy - 1.8))
            ctx.addLine(to: CGPoint(x: cx + 3.2, y: cy + 1.5))
        } else {
            ctx.move(to: CGPoint(x: cx - 1.5, y: cy + 3.2))
            ctx.addLine(to: CGPoint(x: cx + 1.8, y: cy))
            ctx.addLine(to: CGPoint(x: cx - 1.5, y: cy - 3.2))
        }
        ctx.strokePath()
        ctx.restoreGState()

        let title = "识别原文"
        let titleFont = NSFont.systemFont(ofSize: 11.5, weight: .medium)
        let titleAttrs: [NSAttributedString.Key: Any] = [
            .font: titleFont,
            .foregroundColor: hovered ? theme.textPrimary : theme.textSecondary,
        ]
        let titleSize = (title as NSString).size(withAttributes: titleAttrs)
        (title as NSString).draw(
            at: NSPoint(x: 28, y: round((bounds.height - titleSize.height) / 2)),
            withAttributes: titleAttrs
        )

        if !expanded && !previewText.isEmpty {
            let singleLine = previewText.replacingOccurrences(of: "\n", with: " ")
            let para = NSMutableParagraphStyle()
            para.lineBreakMode = .byTruncatingTail
            let previewAttrs: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: 11.5, weight: .regular),
                .foregroundColor: theme.textTertiary,
                .paragraphStyle: para,
            ]
            let previewX = 28 + ceil(titleSize.width) + 10
            let previewW = max(0, bounds.width - previewX - 16)
            if previewW > 20 {
                let rect = NSRect(
                    x: previewX,
                    y: round((bounds.height - titleSize.height) / 2),
                    width: previewW,
                    height: ceil(titleSize.height) + 1
                )
                (singleLine as NSString).draw(in: rect, withAttributes: previewAttrs)
            }
        }
    }
}

private final class OreoDivider: NSView {
    var color: NSColor = OreoTheme.light.borderSubtle { didSet { needsDisplay = true } }

    override func draw(_ dirtyRect: NSRect) {
        color.setFill()
        dirtyRect.fill()
    }
}

private extension NSImage {
    func tinted(with color: NSColor) -> NSImage {
        let image = copy() as! NSImage
        image.lockFocus()
        color.set()
        let rect = NSRect(origin: .zero, size: image.size)
        rect.fill(using: .sourceAtop)
        image.unlockFocus()
        image.isTemplate = false
        return image
    }
}

// MARK: - Floating Translation Result Window (Oreo Minimalist Style)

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

private enum TranslateStatusKind {
    case loading
    case success
    case warning
    case error
}

private final class TranslateResultPanel: NSPanel {
    private let cgImage: CGImage
    private let nsImage: NSImage
    private let onOpenSettings: () -> Void
    private var onClose: ((TranslateResultPanel) -> Void)?

    private var currentTask: Task<Void, Never>?
    private var copyFeedbackTask: DispatchWorkItem?
    private var selectedLang: TranslateLanguage
    private var lastOriginal: String = ""
    private var lastTranslation: String = ""
    private var statusKind: TranslateStatusKind = .loading
    private var originalExpanded: Bool = false
    private var theme: OreoTheme

    private let rootView = OreoRootView()
    private let titleLabel = NSTextField(labelWithString: "截图翻译")
    private let modelLabel = NSTextField(labelWithString: "")
    private let langPill = OreoLanguagePill()
    private let closeButton = OreoButton(title: "", symbolName: "xmark", style: .ghost)
    private let topDivider = OreoDivider()

    private let transScroll = NSScrollView()
    private let transTextView = NSTextView()

    private let origDivider = OreoDivider()
    private let origDrawerHeader = OreoDrawerHeader()
    private let origScroll = NSScrollView()
    private let origTextView = NSTextView()
    private var origScrollHeightConstraint: NSLayoutConstraint!

    private let bottomDivider = OreoDivider()
    private let statusDot = NSView()
    private let spinner = NSProgressIndicator()
    private let statusLabel = NSTextField(labelWithString: "")
    private let settingsButton = OreoButton(title: "前往截图设置", symbolName: "gearshape", style: .primary)
    private let retryButton = OreoButton(title: "", symbolName: "arrow.clockwise", style: .ghost)
    private let copyOrigButton = OreoButton(title: "复制原文", symbolName: nil, style: .ghost)
    private let copyTransButton = OreoButton(title: "复制译文", symbolName: "doc.on.doc", style: .primary)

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
        let preferredAppearance = OreoTheme.preferredAppAppearance()
        self.theme = OreoTheme.resolve(for: preferredAppearance)

        let panelSize = NSSize(width: 440, height: 310)
        let frame = Self.computeInitialFrame(size: panelSize, near: anchorScreenFrame)

        super.init(
            contentRect: frame,
            styleMask: [.borderless, .resizable, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        appearance = preferredAppearance
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        level = .floating
        isMovableByWindowBackground = true
        minSize = NSSize(width: 360, height: 240)
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

        setupViews(modelName: cfg.model)
        applyTheme()
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    private static func computeInitialFrame(size: NSSize, near anchor: CGRect) -> NSRect {
        let screen = NSScreen.screens.first { $0.frame.intersects(anchor) } ?? NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let gap: CGFloat = 12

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
        rootView.wantsLayer = true
        rootView.layer?.cornerRadius = 16
        rootView.layer?.masksToBounds = true
        rootView.layer?.borderWidth = 1
        rootView.onAppearanceChanged = { [weak self] in
            guard let self else { return }
            self.theme = OreoTheme.resolve(for: self.effectiveAppearance)
            self.applyTheme()
        }
        contentView = rootView

        // Header
        titleLabel.font = NSFont.systemFont(ofSize: 13.5, weight: .semibold)
        titleLabel.translatesAutoresizingMaskIntoConstraints = false

        modelLabel.stringValue = "·  \(modelName)"
        modelLabel.font = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
        modelLabel.lineBreakMode = .byTruncatingTail
        modelLabel.translatesAutoresizingMaskIntoConstraints = false

        langPill.selected = selectedLang
        langPill.onSelect = { [weak self] lang in
            guard let self else { return }
            self.selectedLang = lang
            ScreenshotTranslateStore.saveTargetLang(lang.rawValue)
            self.startTranslation()
        }
        langPill.translatesAutoresizingMaskIntoConstraints = false

        closeButton.toolTip = "关闭 (Esc)"
        closeButton.onClick = { [weak self] in self?.dismissPanel() }
        closeButton.translatesAutoresizingMaskIntoConstraints = false

        topDivider.translatesAutoresizingMaskIntoConstraints = false

        // Translation canvas (seamless on card surface, overlay scrollbar)
        configureTextView(transTextView, scrollView: transScroll, inset: NSSize(width: 14, height: 14))

        // Collapsible Original Text Drawer
        origDivider.translatesAutoresizingMaskIntoConstraints = false
        origDrawerHeader.translatesAutoresizingMaskIntoConstraints = false
        origDrawerHeader.onToggle = { [weak self] in self?.toggleOriginalDrawer() }

        configureTextView(origTextView, scrollView: origScroll, inset: NSSize(width: 14, height: 8))
        origScroll.drawsBackground = true

        // Footer
        bottomDivider.translatesAutoresizingMaskIntoConstraints = false

        statusDot.wantsLayer = true
        statusDot.layer?.cornerRadius = 3
        statusDot.translatesAutoresizingMaskIntoConstraints = false

        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false
        spinner.translatesAutoresizingMaskIntoConstraints = false

        statusLabel.font = NSFont.systemFont(ofSize: 11.5, weight: .regular)
        statusLabel.lineBreakMode = .byTruncatingTail
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        settingsButton.onClick = { [weak self] in self?.handleOpenSettings() }
        settingsButton.isHidden = true
        settingsButton.translatesAutoresizingMaskIntoConstraints = false

        retryButton.toolTip = "重新翻译"
        retryButton.onClick = { [weak self] in self?.startTranslation() }
        retryButton.translatesAutoresizingMaskIntoConstraints = false

        copyOrigButton.onClick = { [weak self] in self?.handleCopyOriginal() }
        copyOrigButton.isEnabled = false
        copyOrigButton.translatesAutoresizingMaskIntoConstraints = false

        copyTransButton.onClick = { [weak self] in self?.handleCopyTranslation() }
        copyTransButton.isEnabled = false
        copyTransButton.translatesAutoresizingMaskIntoConstraints = false

        let actionStack = NSStackView(views: [settingsButton, retryButton, copyOrigButton, copyTransButton])
        actionStack.orientation = .horizontal
        actionStack.alignment = .centerY
        actionStack.spacing = 6
        actionStack.detachesHiddenViews = true
        actionStack.translatesAutoresizingMaskIntoConstraints = false

        for v in [
            titleLabel, modelLabel, langPill, closeButton, topDivider,
            transScroll,
            origDivider, origDrawerHeader, origScroll,
            bottomDivider, statusDot, spinner, statusLabel, actionStack,
        ] {
            rootView.addSubview(v)
        }

        origScrollHeightConstraint = origScroll.heightAnchor.constraint(equalToConstant: 0)

        NSLayoutConstraint.activate([
            titleLabel.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 16),
            titleLabel.topAnchor.constraint(equalTo: rootView.topAnchor, constant: 14),

            modelLabel.leadingAnchor.constraint(equalTo: titleLabel.trailingAnchor, constant: 6),
            modelLabel.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            modelLabel.trailingAnchor.constraint(lessThanOrEqualTo: langPill.leadingAnchor, constant: -10),

            closeButton.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -10),
            closeButton.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            closeButton.widthAnchor.constraint(equalToConstant: 26),
            closeButton.heightAnchor.constraint(equalToConstant: 26),

            langPill.trailingAnchor.constraint(equalTo: closeButton.leadingAnchor, constant: -6),
            langPill.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),

            topDivider.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            topDivider.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            topDivider.topAnchor.constraint(equalTo: rootView.topAnchor, constant: 46),
            topDivider.heightAnchor.constraint(equalToConstant: 1),

            transScroll.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            transScroll.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            transScroll.topAnchor.constraint(equalTo: topDivider.bottomAnchor),
            transScroll.bottomAnchor.constraint(equalTo: origDivider.topAnchor),

            origDivider.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            origDivider.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            origDivider.heightAnchor.constraint(equalToConstant: 1),

            origDrawerHeader.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            origDrawerHeader.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            origDrawerHeader.topAnchor.constraint(equalTo: origDivider.bottomAnchor),
            origDrawerHeader.heightAnchor.constraint(equalToConstant: 32),

            origScroll.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            origScroll.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            origScroll.topAnchor.constraint(equalTo: origDrawerHeader.bottomAnchor),
            origScroll.bottomAnchor.constraint(equalTo: bottomDivider.topAnchor),
            origScrollHeightConstraint,

            bottomDivider.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            bottomDivider.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            bottomDivider.bottomAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -48),
            bottomDivider.heightAnchor.constraint(equalToConstant: 1),

            statusDot.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 16),
            statusDot.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -24),
            statusDot.widthAnchor.constraint(equalToConstant: 6),
            statusDot.heightAnchor.constraint(equalToConstant: 6),

            spinner.leadingAnchor.constraint(equalTo: rootView.leadingAnchor, constant: 14),
            spinner.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -24),

            statusLabel.leadingAnchor.constraint(equalTo: statusDot.trailingAnchor, constant: 8),
            statusLabel.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -24),
            statusLabel.trailingAnchor.constraint(lessThanOrEqualTo: actionStack.leadingAnchor, constant: -10),

            actionStack.trailingAnchor.constraint(equalTo: rootView.trailingAnchor, constant: -12),
            actionStack.centerYAnchor.constraint(equalTo: rootView.bottomAnchor, constant: -24),
        ])
    }

    private func configureTextView(
        _ textView: NSTextView,
        scrollView: NSScrollView,
        inset: NSSize
    ) {
        textView.isEditable = false
        textView.isSelectable = true
        textView.drawsBackground = false
        textView.textContainerInset = inset
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = [.width]
        textView.textContainer?.widthTracksTextView = true

        scrollView.documentView = textView
        scrollView.hasVerticalScroller = true
        scrollView.scrollerStyle = .overlay
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = false
        scrollView.borderType = .noBorder
        scrollView.translatesAutoresizingMaskIntoConstraints = false
    }

    private func applyTheme() {
        rootView.layer?.backgroundColor = theme.bgBase.cgColor
        rootView.layer?.borderColor = theme.borderDefault.cgColor

        titleLabel.textColor = theme.textPrimary
        modelLabel.textColor = theme.textTertiary

        langPill.theme = theme
        closeButton.theme = theme
        retryButton.theme = theme
        copyOrigButton.theme = theme
        copyTransButton.theme = theme
        settingsButton.theme = theme
        origDrawerHeader.theme = theme

        topDivider.color = theme.borderSubtle
        origDivider.color = theme.borderSubtle
        bottomDivider.color = theme.borderSubtle

        origScroll.backgroundColor = theme.bgElevated

        updateStatusAppearance()
        rerenderCurrentText()
    }

    private func updateStatusAppearance() {
        switch statusKind {
        case .loading:
            statusDot.isHidden = true
            statusLabel.textColor = theme.textTertiary
        case .success:
            statusDot.isHidden = false
            statusDot.layer?.backgroundColor = theme.statusSuccess.cgColor
            statusLabel.textColor = theme.textSecondary
        case .warning:
            statusDot.isHidden = false
            statusDot.layer?.backgroundColor = theme.statusWarning.cgColor
            statusLabel.textColor = theme.statusWarning
        case .error:
            statusDot.isHidden = false
            statusDot.layer?.backgroundColor = theme.statusError.cgColor
            statusLabel.textColor = theme.statusError
        }
    }

    private func rerenderCurrentText() {
        if !lastTranslation.isEmpty {
            transTextView.textStorage?.setAttributedString(
                makeOreoAttributedText(lastTranslation, fontSize: 13.5, color: theme.textPrimary, theme: theme)
            )
        }
        if !lastOriginal.isEmpty {
            origTextView.textStorage?.setAttributedString(
                makeOreoAttributedText(lastOriginal, fontSize: 12.5, color: theme.textSecondary, theme: theme)
            )
        }
    }

    private func toggleOriginalDrawer() {
        originalExpanded.toggle()
        origDrawerHeader.expanded = originalExpanded
        let delta: CGFloat = originalExpanded ? 104 : -104
        origScrollHeightConstraint.constant = originalExpanded ? 104 : 0

        var nextFrame = frame
        let newHeight = max(minSize.height, frame.height + delta)
        let actualDelta = newHeight - frame.height
        nextFrame.origin.y -= actualDelta
        nextFrame.size.height = newHeight
        if let visible = screen?.visibleFrame, nextFrame.origin.y < visible.minY + 12 {
            nextFrame.origin.y = visible.minY + 12
        }
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.16
            ctx.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            self.animator().setFrame(nextFrame, display: true)
        }
    }

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { // Escape
            dismissPanel()
            return
        }
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if mods == .command && event.charactersIgnoringModifiers?.lowercased() == "c" {
            let hasSelection = (transTextView.selectedRange().length > 0) || (origTextView.selectedRange().length > 0)
            if !hasSelection && !lastTranslation.isEmpty {
                handleCopyTranslation()
                return
            }
        }
        super.keyDown(with: event)
    }

    func startTranslation() {
        currentTask?.cancel()
        copyFeedbackTask?.cancel()
        let config = ScreenshotTranslateStore.loadConfig()
        modelLabel.stringValue = "·  \(config.model)"
        lastOriginal = ""
        lastTranslation = ""
        origDrawerHeader.previewText = ""
        origTextView.string = ""
        copyOrigButton.isEnabled = false
        copyTransButton.isEnabled = false
        copyTransButton.title = "复制译文"
        copyTransButton.symbolName = "doc.on.doc"
        settingsButton.isHidden = true
        copyOrigButton.isHidden = false
        copyTransButton.isHidden = false
        retryButton.isHidden = false
        retryButton.isEnabled = false
        origDivider.isHidden = false
        origDrawerHeader.isHidden = false

        guard let apiKey = ScreenshotTranslateStore.loadApiKey() else {
            showConfigMissing()
            return
        }

        guard let imageDataURL = VisionTranslateClient.encodeImageDataURL(cgImage) else {
            showError("截图编码失败")
            return
        }

        statusKind = .loading
        updateStatusAppearance()
        statusLabel.stringValue = "正在识别与翻译…"
        spinner.startAnimation(nil)
        transTextView.textStorage?.setAttributedString(
            makeOreoAttributedText("正在识别画面文字并翻译…", fontSize: 13.5, color: theme.textTertiary, theme: theme)
        )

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
                    self?.finishSuccess(original: parsed.original, translation: parsed.translation)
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
        origDrawerHeader.previewText = original
        if !original.isEmpty {
            origTextView.textStorage?.setAttributedString(
                makeOreoAttributedText(original, fontSize: 12.5, color: theme.textSecondary, theme: theme)
            )
        }
        if !translation.isEmpty {
            transTextView.textStorage?.setAttributedString(
                makeOreoAttributedText(translation, fontSize: 13.5, color: theme.textPrimary, theme: theme)
            )
        } else if !original.isEmpty {
            transTextView.textStorage?.setAttributedString(
                makeOreoAttributedText("已识别原文，正在生成译文…", fontSize: 13.5, color: theme.textTertiary, theme: theme)
            )
        }
        copyOrigButton.isEnabled = !original.isEmpty
        copyTransButton.isEnabled = !translation.isEmpty
    }

    private func finishSuccess(original: String, translation: String) {
        spinner.stopAnimation(nil)
        lastOriginal = original
        lastTranslation = translation.isEmpty ? original : translation
        origDrawerHeader.previewText = original
        origTextView.textStorage?.setAttributedString(
            makeOreoAttributedText(
                original.isEmpty ? "（未识别到文字）" : original,
                fontSize: 12.5,
                color: theme.textSecondary,
                theme: theme
            )
        )
        transTextView.textStorage?.setAttributedString(
            makeOreoAttributedText(lastTranslation, fontSize: 13.5, color: theme.textPrimary, theme: theme)
        )
        copyOrigButton.isEnabled = !original.isEmpty
        copyTransButton.isEnabled = !lastTranslation.isEmpty
        retryButton.isEnabled = true
        statusKind = .success
        statusLabel.stringValue = "已完成"
        updateStatusAppearance()
    }

    private func showConfigMissing() {
        spinner.stopAnimation(nil)
        transTextView.textStorage?.setAttributedString(
            makeOreoAttributedText(
                "尚未配置截图翻译所需的视觉模型 API Key。\n\n请前往「设置 → 截屏」填写密钥（默认使用 DeepSeek Flash，也支持自定义 OpenAI 兼容视觉模型）。",
                fontSize: 13.5,
                color: theme.textSecondary,
                theme: theme
            )
        )
        origDivider.isHidden = true
        origDrawerHeader.isHidden = true
        origScrollHeightConstraint.constant = 0
        statusKind = .warning
        statusLabel.stringValue = "未配置 API Key"
        updateStatusAppearance()
        settingsButton.isHidden = false
        copyOrigButton.isHidden = true
        copyTransButton.isHidden = true
        retryButton.isHidden = true
    }

    private func showError(_ message: String) {
        spinner.stopAnimation(nil)
        transTextView.textStorage?.setAttributedString(
            makeOreoAttributedText(message, fontSize: 13.5, color: theme.statusError, theme: theme)
        )
        statusKind = .error
        statusLabel.stringValue = "翻译失败"
        updateStatusAppearance()
        retryButton.isEnabled = true
    }

    private func handleCopyOriginal() {
        guard !lastOriginal.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(lastOriginal, forType: .string)
        ScreenshotToast.shared.show("已复制原文", on: screen)
    }

    private func handleCopyTranslation() {
        let text = lastTranslation.isEmpty ? transTextView.string : lastTranslation
        guard !text.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)

        copyFeedbackTask?.cancel()
        copyTransButton.title = "已复制"
        copyTransButton.symbolName = "checkmark"
        let task = DispatchWorkItem { [weak self] in
            self?.copyTransButton.title = "复制译文"
            self?.copyTransButton.symbolName = "doc.on.doc"
        }
        copyFeedbackTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.3, execute: task)
    }

    private func handleOpenSettings() {
        dismissPanel()
        onOpenSettings()
    }

    private func dismissPanel() {
        currentTask?.cancel()
        currentTask = nil
        copyFeedbackTask?.cancel()
        copyFeedbackTask = nil
        orderOut(nil)
        let cb = onClose
        onClose = nil
        cb?(self)
    }

    func closeSilently() {
        currentTask?.cancel()
        currentTask = nil
        copyFeedbackTask?.cancel()
        copyFeedbackTask = nil
        onClose = nil
        orderOut(nil)
    }
}
