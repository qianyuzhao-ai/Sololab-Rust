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

extern "C" void chromium_test_address() {
    if (!running || selected < 0 || !pages.count(selected)) return;
    NSView *view = pages.at(selected)->container;
    NSPoint point = [view convertPoint:NSMakePoint(38, NSHeight(view.bounds) / 2) toView:nil];
    for (NSEventType type : {NSEventTypeLeftMouseDown, NSEventTypeLeftMouseUp}) {
        [NSApp postEvent:[NSEvent mouseEventWithType:type location:point modifierFlags:0
             timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
             context:nil eventNumber:0 clickCount:1 pressure:type == NSEventTypeLeftMouseDown ? 1 : 0] atStart:NO];
    }
    for (NSEventType type : {NSEventTypeKeyDown, NSEventTypeKeyUp}) {
        [NSApp postEvent:[NSEvent keyEventWithType:type location:point modifierFlags:NSEventModifierFlagCommand
              timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
              context:nil characters:@"l" charactersIgnoringModifiers:@"l" isARepeat:NO keyCode:37] atStart:NO];
    }
}
#endif
