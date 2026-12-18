import AppKit
import ImageIO
import UniformTypeIdentifiers

enum AnnotationTool: Equatable {
    case rectangle
    case ellipse
    case arrow
    case brush
    case text
    case mosaic
}

enum ScreenshotPalette {
    static let green = NSColor(srgbRed: 0.027, green: 0.757, blue: 0.376, alpha: 1.0) // #07C160
    static let red = NSColor(srgbRed: 0.980, green: 0.318, blue: 0.318, alpha: 1.0)   // #FA5151
    static let colors: [NSColor] = [
        NSColor(srgbRed: 0.980, green: 0.318, blue: 0.318, alpha: 1.0), // Red
        NSColor(srgbRed: 1.000, green: 0.765, blue: 0.000, alpha: 1.0), // Yellow
        NSColor(srgbRed: 0.027, green: 0.757, blue: 0.376, alpha: 1.0), // Green
        NSColor(srgbRed: 0.063, green: 0.682, blue: 1.000, alpha: 1.0), // Blue
        NSColor(srgbRed: 0.122, green: 0.122, blue: 0.122, alpha: 1.0), // Black
        NSColor(srgbRed: 1.000, green: 1.000, blue: 1.000, alpha: 1.0), // White
    ]
    static let lineWidths: [CGFloat] = [2.0, 4.0, 7.0]
    static let fontSizes: [CGFloat] = [14.0, 18.0, 26.0]
    static let mosaicSizes: [CGFloat] = [14.0, 24.0, 38.0]
}

enum ScreenshotAnnotation {
    case rectangle(rect: CGRect, color: NSColor, lineWidth: CGFloat)
    case ellipse(rect: CGRect, color: NSColor, lineWidth: CGFloat)
    case arrow(start: CGPoint, end: CGPoint, color: NSColor, lineWidth: CGFloat)
    case brush(points: [CGPoint], color: NSColor, lineWidth: CGFloat)
    case text(origin: CGPoint, text: String, color: NSColor, fontSize: CGFloat)
    case mosaic(points: [CGPoint], brushWidth: CGFloat)
}

struct SampledColor {
    let r: UInt8
    let g: UInt8
    let b: UInt8

    var hex: String {
        String(format: "#%02X%02X%02X", r, g, b)
    }

    var nsColor: NSColor {
        NSColor(
            srgbRed: CGFloat(r) / 255.0,
            green: CGFloat(g) / 255.0,
            blue: CGFloat(b) / 255.0,
            alpha: 1.0
        )
    }
}

final class PixelSampler {
    let image: CGImage
    let width: Int
    let height: Int
    private let bytes: [UInt8]
    private let bytesPerRow: Int

    init(image: CGImage) {
        self.image = image
        self.width = image.width
        self.height = image.height
        self.bytesPerRow = image.width * 4
        var buffer = [UInt8](repeating: 0, count: image.width * image.height * 4)
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        buffer.withUnsafeMutableBytes { ptr in
            if let ctx = CGContext(
                data: ptr.baseAddress,
                width: image.width,
                height: image.height,
                bitsPerComponent: 8,
                bytesPerRow: image.width * 4,
                space: colorSpace,
                bitmapInfo: bitmapInfo
            ) {
                ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            }
        }
        self.bytes = buffer
    }

    /// Sample color at an AppKit view point (bottom-left origin) on a view of `viewSize`.
    func sample(atViewPoint point: CGPoint, viewSize: CGSize) -> SampledColor {
        guard width > 0, height > 0, viewSize.width > 0, viewSize.height > 0 else {
            return SampledColor(r: 0, g: 0, b: 0)
        }
        let scaleX = CGFloat(width) / viewSize.width
        let scaleY = CGFloat(height) / viewSize.height
        let px = max(0, min(width - 1, Int(floor(point.x * scaleX))))
        let py = max(0, min(height - 1, height - 1 - Int(floor(point.y * scaleY))))
        let offset = py * bytesPerRow + px * 4
        guard offset + 2 < bytes.count else {
            return SampledColor(r: 0, g: 0, b: 0)
        }
        return SampledColor(r: bytes[offset], g: bytes[offset + 1], b: bytes[offset + 2])
    }

    /// Extract a zoomed pixel crop centered on the view point (in top-left image pixels).
    func loupePatch(atViewPoint point: CGPoint, viewSize: CGSize, radiusPixels: Int) -> CGImage? {
        guard width > 0, height > 0, viewSize.width > 0, viewSize.height > 0 else { return nil }
        let scaleX = CGFloat(width) / viewSize.width
        let scaleY = CGFloat(height) / viewSize.height
        let cx = Int(floor(point.x * scaleX))
        let cy = height - 1 - Int(floor(point.y * scaleY))
        let side = radiusPixels * 2 + 1
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: side,
            height: side,
            bitsPerComponent: 8,
            bytesPerRow: side * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        ctx.setFillColor(NSColor(srgbRed: 0.12, green: 0.12, blue: 0.12, alpha: 1).cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))

        let srcX = cx - radiusPixels
        let srcY = cy - radiusPixels
        let clampLeft = max(0, srcX)
        let clampTop = max(0, srcY)
        let clampRight = min(width, srcX + side)
        let clampBottom = min(height, srcY + side)
        if clampRight > clampLeft, clampBottom > clampTop,
           let cropped = image.cropping(to: CGRect(
               x: clampLeft,
               y: clampTop,
               width: clampRight - clampLeft,
               height: clampBottom - clampTop
           )) {
            let dstX = clampLeft - srcX
            // CGContext is bottom-left origin while CGImage cropping is top-left origin.
            let dstY = side - (clampBottom - srcY)
            ctx.interpolationQuality = .none
            ctx.draw(
                cropped,
                in: CGRect(
                    x: dstX,
                    y: dstY,
                    width: clampRight - clampLeft,
                    height: clampBottom - clampTop
                )
            )
        }
        return ctx.makeImage()
    }
}

final class MosaicCache {
    private let source: CGImage
    private let scale: CGFloat
    private var cached: CGImage?

    init(source: CGImage, scale: CGFloat) {
        self.source = source
        self.scale = max(1, scale)
    }

    var pixelatedImage: CGImage? {
        if let cached { return cached }
        let blockPx = max(8, Int(round(9.0 * scale)))
        let smallW = max(1, source.width / blockPx)
        let smallH = max(1, source.height / blockPx)
        let colorSpace = source.colorSpace ?? CGColorSpaceCreateDeviceRGB()
        guard let smallCtx = CGContext(
            data: nil,
            width: smallW,
            height: smallH,
            bitsPerComponent: 8,
            bytesPerRow: smallW * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        smallCtx.interpolationQuality = .medium
        smallCtx.draw(source, in: CGRect(x: 0, y: 0, width: smallW, height: smallH))
        guard let smallImg = smallCtx.makeImage() else { return nil }

        guard let fullCtx = CGContext(
            data: nil,
            width: source.width,
            height: source.height,
            bitsPerComponent: 8,
            bytesPerRow: source.width * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        fullCtx.interpolationQuality = .none
        fullCtx.draw(smallImg, in: CGRect(x: 0, y: 0, width: source.width, height: source.height))
        let result = fullCtx.makeImage()
        cached = result
        return result
    }
}

enum AnnotationRenderer {
    static func draw(
        _ annotation: ScreenshotAnnotation,
        in ctx: CGContext,
        viewBounds: CGRect,
        mosaicCache: MosaicCache
    ) {
        ctx.saveGState()
        defer { ctx.restoreGState() }

        switch annotation {
        case let .rectangle(rect, color, lineWidth):
            let normalized = rect.standardized
            guard normalized.width > 0.5 || normalized.height > 0.5 else { return }
            ctx.setStrokeColor(color.cgColor)
            ctx.setLineWidth(lineWidth)
            ctx.setLineJoin(.round)
            ctx.stroke(normalized)

        case let .ellipse(rect, color, lineWidth):
            let normalized = rect.standardized
            guard normalized.width > 0.5 || normalized.height > 0.5 else { return }
            ctx.setStrokeColor(color.cgColor)
            ctx.setLineWidth(lineWidth)
            ctx.strokeEllipse(in: normalized)

        case let .arrow(start, end, color, lineWidth):
            drawArrow(from: start, to: end, color: color, lineWidth: lineWidth, in: ctx)

        case let .brush(points, color, lineWidth):
            guard !points.isEmpty else { return }
            ctx.setStrokeColor(color.cgColor)
            ctx.setLineWidth(lineWidth)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            if points.count == 1 {
                ctx.setFillColor(color.cgColor)
                let p = points[0]
                ctx.fillEllipse(in: CGRect(x: p.x - lineWidth / 2, y: p.y - lineWidth / 2, width: lineWidth, height: lineWidth))
                return
            }
            ctx.beginPath()
            ctx.move(to: points[0])
            for i in 1..<points.count {
                let prev = points[i - 1]
                let curr = points[i]
                let mid = CGPoint(x: (prev.x + curr.x) * 0.5, y: (prev.y + curr.y) * 0.5)
                ctx.addQuadCurve(to: mid, control: prev)
            }
            if let last = points.last {
                ctx.addLine(to: last)
            }
            ctx.strokePath()

        case let .text(origin, text, color, fontSize):
            guard !text.isEmpty else { return }
            let attrs: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: fontSize, weight: .medium),
                .foregroundColor: color,
            ]
            let attributed = NSAttributedString(string: text, attributes: attrs)
            let size = attributed.boundingRect(
                with: NSSize(width: max(200, viewBounds.width), height: max(200, viewBounds.height)),
                options: [.usesLineFragmentOrigin, .usesFontLeading]
            ).size
            // `origin` is the top-left corner of the text block in AppKit view coordinates.
            let drawRect = CGRect(
                x: origin.x,
                y: origin.y - ceil(size.height),
                width: ceil(size.width) + 4,
                height: ceil(size.height) + 2
            )
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
            attributed.draw(with: drawRect, options: [.usesLineFragmentOrigin, .usesFontLeading])
            NSGraphicsContext.restoreGraphicsState()

        case let .mosaic(points, brushWidth):
            guard !points.isEmpty, let pixelated = mosaicCache.pixelatedImage else { return }
            let path = CGMutablePath()
            if points.count == 1 {
                let p = points[0]
                path.addEllipse(in: CGRect(x: p.x - brushWidth / 2, y: p.y - brushWidth / 2, width: brushWidth, height: brushWidth))
                ctx.addPath(path)
                ctx.clip()
            } else {
                path.move(to: points[0])
                for p in points.dropFirst() {
                    path.addLine(to: p)
                }
                let stroked = path.copy(
                    strokingWithWidth: brushWidth,
                    lineCap: .round,
                    lineJoin: .round,
                    miterLimit: 4
                )
                ctx.addPath(stroked)
                ctx.clip()
            }
            ctx.interpolationQuality = .none
            ctx.draw(pixelated, in: viewBounds)
        }
    }

    private static func drawArrow(
        from start: CGPoint,
        to end: CGPoint,
        color: NSColor,
        lineWidth: CGFloat,
        in ctx: CGContext
    ) {
        let dx = end.x - start.x
        let dy = end.y - start.y
        let length = hypot(dx, dy)
        guard length > 2 else { return }

        let ux = dx / length
        let uy = dy / length
        let px = -uy
        let py = ux

        let headLength = min(length * 0.48, max(14.0, lineWidth * 4.5))
        let headHalfWidth = max(6.5, lineWidth * 2.2)
        let neckHalfWidth = max(1.6, lineWidth * 0.72)
        let tailHalfWidth = max(0.8, lineWidth * 0.28)

        let neckCenter = CGPoint(x: end.x - ux * headLength * 0.78, y: end.y - uy * headLength * 0.78)
        let wingBase = CGPoint(x: end.x - ux * headLength, y: end.y - uy * headLength)

        let path = CGMutablePath()
        path.move(to: CGPoint(x: start.x + px * tailHalfWidth, y: start.y + py * tailHalfWidth))
        path.addLine(to: CGPoint(x: neckCenter.x + px * neckHalfWidth, y: neckCenter.y + py * neckHalfWidth))
        path.addLine(to: CGPoint(x: wingBase.x + px * headHalfWidth, y: wingBase.y + py * headHalfWidth))
        path.addLine(to: end)
        path.addLine(to: CGPoint(x: wingBase.x - px * headHalfWidth, y: wingBase.y - py * headHalfWidth))
        path.addLine(to: CGPoint(x: neckCenter.x - px * neckHalfWidth, y: neckCenter.y - py * neckHalfWidth))
        path.addLine(to: CGPoint(x: start.x - px * tailHalfWidth, y: start.y - py * tailHalfWidth))
        path.closeSubpath()

        ctx.setFillColor(color.cgColor)
        ctx.addPath(path)
        ctx.fillPath()
    }
}

enum ScreenshotExporter {
    static func render(
        source: CGImage,
        viewSize: CGSize,
        selection: CGRect,
        annotations: [ScreenshotAnnotation],
        mosaicCache: MosaicCache
    ) -> (cgImage: CGImage, nsImage: NSImage)? {
        let rect = selection.standardized.intersection(CGRect(origin: .zero, size: viewSize))
        guard rect.width >= 1, rect.height >= 1, viewSize.width > 0, viewSize.height > 0 else {
            return nil
        }
        let scaleX = CGFloat(source.width) / viewSize.width
        let scaleY = CGFloat(source.height) / viewSize.height
        let outW = max(1, Int(round(rect.width * scaleX)))
        let outH = max(1, Int(round(rect.height * scaleY)))

        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: outW,
            height: outH,
            bitsPerComponent: 8,
            bytesPerRow: outW * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }

        ctx.saveGState()
        ctx.scaleBy(x: CGFloat(outW) / rect.width, y: CGFloat(outH) / rect.height)
        ctx.translateBy(x: -rect.origin.x, y: -rect.origin.y)

        let fullBounds = CGRect(origin: .zero, size: viewSize)
        ctx.interpolationQuality = .high
        ctx.draw(source, in: fullBounds)

        for annotation in annotations {
            AnnotationRenderer.draw(
                annotation,
                in: ctx,
                viewBounds: fullBounds,
                mosaicCache: mosaicCache
            )
        }
        ctx.restoreGState()

        guard let output = ctx.makeImage() else { return nil }
        let nsImage = NSImage(cgImage: output, size: rect.size)
        return (output, nsImage)
    }

    static func pngData(from cgImage: CGImage) -> Data? {
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            data as CFMutableData,
            UTType.png.identifier as CFString,
            1,
            nil
        ) else { return nil }
        CGImageDestinationAddImage(destination, cgImage, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return data as Data
    }

    static func copyToPasteboard(cgImage: CGImage, nsImage: NSImage) -> Bool {
        let pb = NSPasteboard.general
        pb.clearContents()
        var types: [NSPasteboard.PasteboardType] = []
        let png = pngData(from: cgImage)
        let tiff = nsImage.tiffRepresentation
        if png != nil { types.append(.png) }
        if tiff != nil { types.append(.tiff) }
        guard !types.isEmpty else { return false }
        pb.declareTypes(types, owner: nil)
        if let png { pb.setData(png, forType: .png) }
        if let tiff { pb.setData(tiff, forType: .tiff) }
        return true
    }

    static func defaultFilename() -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyyMMdd_HHmmss"
        return "SoloLab_Screenshot_\(formatter.string(from: Date())).png"
    }

    static func saveWithPanel(cgImage: CGImage, completion: @escaping (Bool, String?) -> Void) {
        guard let data = pngData(from: cgImage) else {
            completion(false, "图片编码失败")
            return
        }
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.png]
        panel.canCreateDirectories = true
        panel.nameFieldStringValue = defaultFilename()
        panel.title = "保存截图"
        let response = panel.runModal()
        guard response == .OK, let url = panel.url else {
            completion(false, nil)
            return
        }
        do {
            try data.write(to: url, options: .atomic)
            completion(true, url.lastPathComponent)
        } catch {
            completion(false, "保存失败：\(error.localizedDescription)")
        }
    }
}
