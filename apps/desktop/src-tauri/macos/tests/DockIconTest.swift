// Run from src-tauri on macOS:
// d=$(mktemp -d) && cp icons/DockDark.icns "$d/"
// swiftc macos/{Theme.generated,Theme}.swift macos/tests/DockIconTest.swift -o "$d/test" && "$d/test"
import AppKit

@main struct DockIconTest {
    static func main() {
        let app = NSApplication.shared
        let light = NSImage(contentsOfFile: "icons/icon.icns")!
        app.applicationIconImage = light
        func hasDarkTile() -> Bool {
            let bitmap = NSBitmapImageRep(data: app.applicationIconImage.tiffRepresentation!)!
            let pixel = bitmap.colorAt(x: bitmap.pixelsWide / 2, y: bitmap.pixelsHigh / 6)!
            return pixel.usingColorSpace(.sRGB)!.blueComponent < 0.5
        }
        precondition(!hasDarkTile())
        let center = NotificationCenter()
        var dark = true
        let observer = DockIcon.install(center: center, isDark: { dark })!
        defer { center.removeObserver(observer) }
        precondition(hasDarkTile())
        for mode in [false, true, false] {
            dark = mode
            center.post(name: DockIcon.themeChanged, object: nil)
            precondition(hasDarkTile() == mode)
        }
        precondition(sololabInstallDockIcon())
        precondition(hasDarkTile() == DockIcon.systemIsDark())
    }
}
