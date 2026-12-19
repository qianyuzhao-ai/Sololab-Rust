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
        bgBase: NSColor(srgbRed: 0.988235, green: 0.988235, blue: 0.988235, alpha: 1),
        bgElevated: NSColor(srgbRed: 0.956863, green: 0.956863, blue: 0.956863, alpha: 1),
        bgSubtle: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.058824),
        bgHover: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.05098),
        bgPress: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.109804),
        bgRaised: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1),
        action: NSColor(srgbRed: 0.090196, green: 0.090196, blue: 0.090196, alpha: 1),
        textPrimary: NSColor(srgbRed: 0.090196, green: 0.090196, blue: 0.090196, alpha: 1),
        textSecondary: NSColor(srgbRed: 0.301961, green: 0.301961, blue: 0.301961, alpha: 1),
        textTertiary: NSColor(srgbRed: 0.388235, green: 0.388235, blue: 0.388235, alpha: 1),
        onAction: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1),
        borderDefault: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.14902),
        borderSubtle: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.078431),
        statusSuccess: NSColor(srgbRed: 0.070588, green: 0.431373, blue: 0.247059, alpha: 1),
        statusWarning: NSColor(srgbRed: 0.560784, green: 0.317647, blue: 0.031373, alpha: 1),
        statusError: NSColor(srgbRed: 0.709804, green: 0.14902, blue: 0.223529, alpha: 1),
        codeBg: NSColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.058824)
    )

    static let dark = SoloLabTheme(
        bgBase: NSColor(srgbRed: 0.129412, green: 0.129412, blue: 0.129412, alpha: 1),
        bgElevated: NSColor(srgbRed: 0.090196, green: 0.090196, blue: 0.090196, alpha: 1),
        bgSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.078431),
        bgHover: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.058824),
        bgPress: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.121569),
        bgRaised: NSColor(srgbRed: 0.164706, green: 0.164706, blue: 0.164706, alpha: 1),
        action: NSColor(srgbRed: 0.909804, green: 0.909804, blue: 0.909804, alpha: 1),
        textPrimary: NSColor(srgbRed: 0.909804, green: 0.909804, blue: 0.909804, alpha: 1),
        textSecondary: NSColor(srgbRed: 0.705882, green: 0.705882, blue: 0.705882, alpha: 1),
        textTertiary: NSColor(srgbRed: 0.603922, green: 0.603922, blue: 0.603922, alpha: 1),
        onAction: NSColor(srgbRed: 0.05098, green: 0.05098, blue: 0.05098, alpha: 1),
        borderDefault: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.14902),
        borderSubtle: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.090196),
        statusSuccess: NSColor(srgbRed: 0.360784, green: 0.839216, blue: 0.552941, alpha: 1),
        statusWarning: NSColor(srgbRed: 0.960784, green: 0.745098, blue: 0.403922, alpha: 1),
        statusError: NSColor(srgbRed: 1, green: 0.552941, blue: 0.572549, alpha: 1),
        codeBg: NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.078431)
    )
}
