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

// Keep the Dock independent of the appearance selected for the app's windows.
enum DockIcon {
    static let themeChanged = Notification.Name("AppleInterfaceThemeChangedNotification")
    static let observer = install()

    static func systemIsDark() -> Bool {
        let global = UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)
        return global?["AppleInterfaceStyle"] as? String == "Dark"
    }

    static func install(center: NotificationCenter = DistributedNotificationCenter.default(),
                        isDark: @escaping () -> Bool = systemIsDark) -> NSObjectProtocol? {
        guard let url = Bundle.main.url(forResource: "DockDark", withExtension: "icns"),
              let dark = NSImage(contentsOf: url) else { return nil }
        // AppKit mutates the shared icon in place. Snapshot it, including Tauri’s dev icon.
        let light = NSApp.applicationIconImage?.copy() as? NSImage
        func refresh() {
            NSApp.applicationIconImage = isDark() ? dark : light
        }
        let token = center.addObserver(forName: themeChanged, object: nil, queue: .main) { _ in
            refresh()
        }
        refresh()
        return token
    }
}

@_cdecl("sololab_install_dock_icon")
public func sololabInstallDockIcon() -> Bool {
    DockIcon.observer != nil
}
