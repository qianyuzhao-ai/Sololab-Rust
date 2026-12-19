// Run from the repository root on macOS:
// swiftc apps/desktop/src-tauri/macos/{Theme.generated,NotchChrome}.swift scripts/generate-icons.swift -o /tmp/sololab-icons && /tmp/sololab-icons
import AppKit

@main
enum GenerateIcons {
    enum Style { case app, logo, tray }
    static let icons = URL(fileURLWithPath: "apps/desktop/src-tauri/icons", isDirectory: true)
    static let space = CGColorSpace(name: CGColorSpace.sRGB)!

    static func render(_ style: Style, pixels: Int, dark: Bool = false) -> Data {
        let ctx = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8,
                            bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let unit = CGFloat(pixels) / 1024
        ctx.scaleBy(x: unit, y: unit)
        ctx.setLineJoin(.round)
        ctx.setLineCap(.round)
        let white = NSColor.white.cgColor
        let black = NSColor.black.cgColor

        if style == .app {
            // macOS icon grid: 824 pt tile, continuous corners and room for the shadow.
            let tile = CGMutablePath()
            tile.move(to: CGPoint(x: 512, y: 924))
            for corner in 0..<4 {
                let turn = CGAffineTransform(translationX: 512, y: 512)
                    .rotated(by: -CGFloat(corner) * .pi / 2)
                    .translatedBy(x: -512, y: -512)
                tile.addLine(to: CGPoint(x: 631, y: 924), transform: turn)
                tile.addCurve(to: CGPoint(x: 924, y: 631), control1: CGPoint(x: 858, y: 924),
                              control2: CGPoint(x: 924, y: 858), transform: turn)
            }
            tile.closeSubpath()
            ctx.saveGState()
            ctx.setShadow(offset: CGSize(width: 0, height: -14 * unit), blur: 26 * unit,
                          color: black.copy(alpha: 0.28))
            ctx.addPath(tile)
            ctx.fillPath()
            ctx.restoreGState()
            ctx.saveGState()
            ctx.addPath(tile)
            ctx.clip()
            let background = CGGradient(colorSpace: space, colorComponents: dark ? [
                0.20, 0.23, 0.34, 1, 0.09, 0.10, 0.17, 1, 0.04, 0.04, 0.08, 1
            ] : [
                0.30, 0.52, 1, 1, 0.10, 0.24, 0.98, 1, 0.08, 0.09, 0.70, 1
            ], locations: [0, 0.55, 1], count: 3)!
            ctx.drawLinearGradient(background, start: CGPoint(x: 420, y: 924), end: CGPoint(x: 604, y: 100),
                                   options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
            ctx.setStrokeColor(white.copy(alpha: 0.28)!)
            ctx.setLineWidth(9)
            ctx.addPath(tile)
            ctx.strokePath()
            ctx.restoreGState()
        }

        let scale: CGFloat = style == .app ? 25 : style == .logo ? 35 : 36
        ctx.translateBy(x: 512, y: 512)
        ctx.scaleBy(x: scale, y: scale)
        ctx.translateBy(x: 0, y: 24)
        ctx.saveGState()
        ctx.addPath(SoloLabCat.head)
        ctx.setFillColor(black)
        if style == .tray {
            ctx.fillPath()
        } else {
            ctx.setShadow(offset: CGSize(width: 0, height: -12 * unit), blur: 24 * unit,
                          color: black.copy(alpha: 0.24))
            ctx.setStrokeColor(dark ? NSColor(srgbRed: 0.45, green: 0.64, blue: 1, alpha: 1).cgColor : white)
            ctx.setLineWidth(style == .app ? 1.5 : 1)
            ctx.drawPath(using: .fillStroke)
        }
        ctx.restoreGState()

        // Punch out the face so macOS can tint the entire menu item.
        if style == .tray { ctx.setBlendMode(.clear) }
        ctx.setFillColor(white)
        ctx.addPath(SoloLabCat.eyes)
        ctx.fillPath()
        ctx.setStrokeColor(white)
        ctx.setLineWidth(style == .tray || pixels <= 32 ? 1.5 : 1)
        ctx.addPath(SoloLabCat.smile)
        ctx.strokePath()
        return NSBitmapImageRep(cgImage: ctx.makeImage()!).representation(using: .png, properties: [:])!
    }

    static func writeIconSet(dark: Bool) throws {
        let files = FileManager.default
        let set = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".iconset")
        try files.createDirectory(at: set, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: set) }
        for size in [16, 32, 128, 256, 512] {
            for density in [1, 2] {
                let name = "icon_\(size)x\(size)" + (density == 2 ? "@2x" : "") + ".png"
                let data = render(.app, pixels: size * density, dark: dark)
                try data.write(to: set.appendingPathComponent(name))
            }
        }
        let tool = Process()
        tool.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
        tool.arguments = ["-c", "icns", set.path, "-o", icons.appendingPathComponent(dark ? "DockDark.icns" : "icon.icns").path]
        try tool.run()
        tool.waitUntilExit()
        precondition(tool.terminationStatus == 0)
    }

    static func main() throws {
        try writeIconSet(dark: false)
        try writeIconSet(dark: true)
        for (file, size) in [("32x32", 32), ("128x128", 128), ("128x128@2x", 256), ("icon", 512)] {
            try render(.app, pixels: size).write(to: icons.appendingPathComponent(file + ".png"))
        }
        try render(.logo, pixels: 512).write(to: icons.appendingPathComponent("cat.png"))
        try render(.tray, pixels: 44).write(to: icons.appendingPathComponent("tray.png"))
    }
}
