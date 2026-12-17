import WebKit

// WebKit normally prefers 60 Hz even on ProMotion. Let WebKit handle screen
// changes, power policy and throttling instead of driving a timer ourselves.
// This feature API is private. Only call it when the expected ABI is present.
@_cdecl("sololab_follow_display")
func followDisplay(_ pointer: UnsafeRawPointer) -> Bool {
    guard Thread.isMainThread else { return false }
    let view = Unmanaged<WKWebView>.fromOpaque(pointer).takeUnretainedValue()
    let preferences = view.configuration.preferences
    let list = NSSelectorFromString("_features")
    let set = NSSelectorFromString("_setEnabled:forFeature:")
    let key = NSSelectorFromString("key")
    guard let getter = class_getClassMethod(WKPreferences.self, list),
          let setter = class_getInstanceMethod(WKPreferences.self, set),
          let getType = method_getTypeEncoding(getter),
          let setType = method_getTypeEncoding(setter),
          String(cString: getType) == "@16@0:8",
          ["v28@0:8B16@20", "v28@0:8c16@20"].contains(String(cString: setType)),
          let features = (WKPreferences.self as AnyObject).perform(list)?.takeUnretainedValue() as? [NSObject]
    else { return false }

    for feature in features {
        guard let method = class_getInstanceMethod(type(of: feature), key),
              let encoding = method_getTypeEncoding(method),
              String(cString: encoding) == "@16@0:8",
              feature.perform(key)?.takeUnretainedValue() as? String == "PreferPageRenderingUpdatesNear60FPSEnabled"
        else { continue }
        typealias SetFeature = @convention(c) (NSObject, Selector, ObjCBool, NSObject) -> Void
        let apply = unsafeBitCast(method_getImplementation(setter), to: SetFeature.self)
        apply(preferences, set, false, feature)
        return true
    }
    return false
}
