import AppKit

// Resolve the shared palette against the host window’s appearance.
extension SoloLabTheme {
    static func resolve(for appearance: NSAppearance? = nil) -> SoloLabTheme {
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
