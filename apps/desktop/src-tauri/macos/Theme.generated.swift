// Generated from DESIGN.md by pnpm ds:theme. Do not edit.
import AppKit

struct SoloLabTheme {
    static let fontMeta: CGFloat = 11
    static let fontCaption: CGFloat = 12
    static let fontUI: CGFloat = 13
    static let fontBody: CGFloat = 14
    static let radiusControl: CGFloat = 8
    static let radiusPanel: CGFloat = 16
    static let toggleDuration: TimeInterval = 0.15
    static let discloseDuration: TimeInterval = 0.18
    static let paneDuration: TimeInterval = 0.22

    let bgBase: NSColor
    let bgElevated: NSColor
    let bgSubtle: NSColor
    let bgHover: NSColor
    let bgPress: NSColor
    let bgRaised: NSColor
    let action: NSColor
    let textPrimary: NSColor
    let textSecondary: NSColor
    let textTertiary: NSColor
    let onAction: NSColor
    let borderDefault: NSColor
    let borderSubtle: NSColor
    let statusSuccess: NSColor
    let statusWarning: NSColor
    let statusError: NSColor
    let codeBg: NSColor

    static let light = SoloLabTheme(
        bgBase: NSColor(srgbRed: 0.988235, green: 0.988235, blue: 0.992157, alpha: 1),
        bgElevated: NSColor(srgbRed: 0.952941, green: 0.956863, blue: 0.968627, alpha: 1),
        bgSubtle: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.05098),
        bgHover: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.05098),
        bgPress: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.109804),
        bgRaised: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1),
        action: NSColor(srgbRed: 0.12549, green: 0.137255, blue: 0.172549, alpha: 1),
        textPrimary: NSColor(srgbRed: 0.098039, green: 0.105882, blue: 0.133333, alpha: 1),
        textSecondary: NSColor(srgbRed: 0.313725, green: 0.337255, blue: 0.4, alpha: 1),
        textTertiary: NSColor(srgbRed: 0.396078, green: 0.419608, blue: 0.478431, alpha: 1),
        onAction: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1),
        borderDefault: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.160784),
        borderSubtle: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.090196),
        statusSuccess: NSColor(srgbRed: 0.031373, green: 0.439216, blue: 0.329412, alpha: 1),
        statusWarning: NSColor(srgbRed: 0.564706, green: 0.313725, blue: 0.039216, alpha: 1),
        statusError: NSColor(srgbRed: 0.698039, green: 0.156863, blue: 0.25098, alpha: 1),
        codeBg: NSColor(srgbRed: 0.098039, green: 0.129412, blue: 0.231373, alpha: 0.05098)
    )

    static let dark = SoloLabTheme(
        bgBase: NSColor(srgbRed: 0.090196, green: 0.094118, blue: 0.113725, alpha: 1),
        bgElevated: NSColor(srgbRed: 0.070588, green: 0.07451, blue: 0.094118, alpha: 1),
        bgSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.078431),
        bgHover: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.058824),
        bgPress: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.121569),
        bgRaised: NSColor(srgbRed: 0.133333, green: 0.141176, blue: 0.168627, alpha: 1),
        action: NSColor(srgbRed: 0.952941, green: 0.956863, blue: 0.968627, alpha: 1),
        textPrimary: NSColor(srgbRed: 0.952941, green: 0.956863, blue: 0.968627, alpha: 1),
        textSecondary: NSColor(srgbRed: 0.756863, green: 0.776471, blue: 0.819608, alpha: 1),
        textTertiary: NSColor(srgbRed: 0.647059, green: 0.678431, blue: 0.741176, alpha: 1),
        onAction: NSColor(srgbRed: 0.070588, green: 0.07451, blue: 0.094118, alpha: 1),
        borderDefault: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.160784),
        borderSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.101961),
        statusSuccess: NSColor(srgbRed: 0.423529, green: 0.886275, blue: 0.737255, alpha: 1),
        statusWarning: NSColor(srgbRed: 1, green: 0.756863, blue: 0.435294, alpha: 1),
        statusError: NSColor(srgbRed: 1, green: 0.615686, blue: 0.658824, alpha: 1),
        codeBg: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.078431)
    )
}
