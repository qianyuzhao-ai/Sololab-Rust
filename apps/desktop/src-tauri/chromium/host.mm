// The lab includes the same runtime and adds its own test-only input probes.
#include "runtime.hpp"

#ifdef SOLOLAB_CHROMIUM_SMOKE
// Observe actual AppKit membership, independent of the frontend's desired tab.
extern "C" int chromium_mounted() {
    int shown = -1;
    for (auto [id, page] : pages) {
        if (!page->removed && page->container.window == window && !page->container.hidden) {
            if (shown != -1 || selected != id) return -2;
            shown = id;
        }
    }
    return shown;
}

// A fully covered macOS window may legitimately skip presentation. Bring
// only this disposable window back into view for explicit screenshot tests.
extern "C" void chromium_test_present() {
    if (window && !(window.occlusionState & NSWindowOcclusionStateVisible)) {
        [window orderFrontRegardless];
    }
}

extern "C" void chromium_test_shortcut(unsigned char letter) {
    if (!running || !window) return;
    unsigned short code;
    switch (letter) {
        case 'l': code = 37; break;
        case 'f': code = 3; break;
        case 'd': code = 2; break;
        case '=': code = 24; break;
        case 'w': code = 13; break;
        case 't': case 'T': code = 17; break;
        default: return;
    }
    // Exercise zoom after Esc, restore after closing the last web view,
    // and closing a new blank tab, all without clicking to reset focus.
    NSPoint point = NSZeroPoint;
    if (letter != '=' && letter != 'T' && selected >= 0 && pages.count(selected)) {
        NSView *view = pages.at(selected)->container;
        point = [view convertPoint:NSMakePoint(38, NSHeight(view.bounds) / 2) toView:nil];
        for (NSEventType type : {NSEventTypeLeftMouseDown, NSEventTypeLeftMouseUp}) {
            [NSApp postEvent:[NSEvent mouseEventWithType:type location:point modifierFlags:0
                 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
                 context:nil eventNumber:0 clickCount:1 pressure:type == NSEventTypeLeftMouseDown ? 1 : 0] atStart:NO];
        }
    }
    NSString *key = [NSString stringWithFormat:@"%c", letter];
    NSEventModifierFlags flags = NSEventModifierFlagCommand;
    if (letter == 'T') flags |= NSEventModifierFlagShift;
    for (NSEventType type : {NSEventTypeKeyDown, NSEventTypeKeyUp}) {
        [NSApp postEvent:[NSEvent keyEventWithType:type location:point modifierFlags:flags
              timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
              context:nil characters:key charactersIgnoringModifiers:key isARepeat:NO keyCode:code] atStart:NO];
    }
}
#endif
