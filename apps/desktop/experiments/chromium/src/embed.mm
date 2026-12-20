#include "include/capi/cef_app_capi.h"

static bool enableCdp;
static void configureLab(cef_command_line_t *cmd) {
    if (enableCdp) {
        cef_string_t key{}, value{};
        const char *flag = "remote-debugging-port";
        cef_string_from_utf8(flag, strlen(flag), &key);
        cef_string_from_utf8("0", 1, &value);
        cmd->append_switch_with_value(cmd, &key, &value);
        cef_string_clear(&value);
        cef_string_clear(&key);
    }
}

#define SOLOLAB_CHROMIUM_LAB
#include "runtime.hpp"

static bool verifying;
extern "C" void lab_prepare() {
    @autoreleasepool {
        [NSUserDefaults.standardUserDefaults registerDefaults:@{@"ApplePersistenceIgnoreState": @YES}];
    }
}
extern "C" bool lab_can_exit() { return chromium_can_exit(); }
extern "C" void lab_stop() { chromium_stop(); }

extern "C" bool lab_start(void *native, unsigned short port, const char *root, bool verify, bool cdp) {
    verifying = verify;
    enableCdp = verify && cdp;
    if (!chromium_start(native, root, nullptr)) return false;
    for (int i = 0; i < 2; ++i) {
        auto url = [NSString stringWithFormat:@"http://127.0.0.1:%u/%c", port, 'a' + i];
        if (!chromium_create(i, i, url.UTF8String)) return false;
    }
    return true;
}

extern "C" void lab_layout(int index, double x, double bottom, double width, double height) {
    chromium_layout(index, x, bottom, width, height);
    double top = NSHeight(window.contentView.bounds) - bottom - height;
    if (!verifying) return;
    printf("LAB {\"project\":%d,\"x\":%.0f,\"y\":%.0f,\"width\":%.0f,\"height\":%.0f,\"window\":%ld}\n",
           index, x, top, width, height, (long)window.windowNumber);
    fflush(stdout);
}

// This also works without CDP. An initial about:blank or a failed page load
// must not be mistaken for an interactive fixture.
static bool fixtureReady(Page &page) {
    if (!page.browser || page.browser->is_loading(page.browser)) return false;
    auto host = page.browser->get_host(page.browser);
    auto entry = host->get_visible_navigation_entry(host);
    host->base.release(&host->base);
    if (!entry) return false;
    auto title = entry->get_title(entry);
    entry->base.release(&entry->base);
    if (!title) return false;
    NSString *value = [[NSString alloc] initWithCharacters:reinterpret_cast<const unichar *>(title->str)
                                                   length:title->length];
    cef_string_userfree_free(title);
    NSString *expected = page.id == 0 ? @"项目 A" : @"项目 B";
    return [value isEqualToString:expected];
}

static NSPoint localPoint(NSView *view, double x, double y) {
    return [view convertPoint:NSMakePoint(x, view.isFlipped ? y : NSHeight(view.bounds) - y) toView:nil];
}

static void postMouse(NSEventType type, NSPoint location) {
    NSEvent *event = [NSEvent mouseEventWithType:type location:location modifierFlags:0
                                     timestamp:NSProcessInfo.processInfo.systemUptime
                                  windowNumber:window.windowNumber context:nil eventNumber:0
                                    clickCount:1 pressure:type == NSEventTypeLeftMouseUp ? 0 : 1];
    [NSApp postEvent:event atStart:NO];
}

extern "C" void lab_probe(const char *command) {
    if (!verifying || !running || closing || selected < 0) return;
    NSView *view = pages.at(selected)->container;
    NSResponder *responder = window.firstResponder;
    NSString *action = [NSString stringWithUTF8String:command];
    static NSPoint drag;
    double x, y, delta;
    if ([action isEqual:@"app-quit"]) {
        dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
    } else if ([action isEqual:@"drop-b"] && selected == 0) {
        chromium_command(1, "close", "");
    } else if ([action isEqual:@"state"]) {
        int owner = -1;
        if ([responder isKindOfClass:[NSView class]]) {
            for (auto [i, page] : pages)
                if ([(NSView *)responder isDescendantOf:page->container]) owner = i;
        }
        int loaded = 0, mounted = 0;
        for (auto [_, p] : pages) {
            if (fixtureReady(*p)) ++loaded;
            if (p->container.window == window) ++mounted;
        }
        printf("STATE {\"selected\":%d,\"focus\":%d,\"responder\":\"%s\","
               "\"loaded\":%d,\"mounted\":%d}\n", selected, owner,
               responder.className.UTF8String, loaded, mounted);
        fflush(stdout);
    } else if ([action isEqual:@"ime"]) {
        if (![responder conformsToProtocol:@protocol(NSTextInputClient)]) {
            NSLog(@"Missing text input client: %@", responder.className);
            return;
        }
        id<NSTextInputClient> input = (id<NSTextInputClient>)responder;
        NSRange current = NSMakeRange(NSNotFound, 0);
        [input setMarkedText:@"zhongwen" selectedRange:NSMakeRange(8, 0) replacementRange:current];
        [input insertText:@"中文" replacementRange:current];
    } else if ([action isEqual:@"type"]) {
        for (NSEventType type : {NSEventTypeKeyDown, NSEventTypeKeyUp}) {
            [NSApp postEvent:[NSEvent keyEventWithType:type location:NSZeroPoint modifierFlags:0
                                             timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
                                               context:nil characters:@"a" charactersIgnoringModifiers:@"a" isARepeat:NO keyCode:0]
                     atStart:NO];
        }
    } else if (sscanf(command, "resize %lf %lf", &x, &y) == 2) {
        [window setContentSize:NSMakeSize(x, y)];
    } else if ([action isEqual:@"drag-start"]) {
        drag = localPoint(view, -4, 50);
        postMouse(NSEventTypeLeftMouseDown, drag);
    } else if (sscanf(command, "drag %lf", &delta) == 1) {
        drag.x += delta;
        postMouse(NSEventTypeLeftMouseDragged, drag);
    } else if ([action isEqual:@"drag-end"]) {
        postMouse(NSEventTypeLeftMouseUp, drag);
    } else if (sscanf(command, "mouse %lf %lf %lf", &x, &y, &delta) == 3) {
        NSPoint start = localPoint(view, x, y);
        postMouse(NSEventTypeLeftMouseDown, start);
        if (delta) postMouse(NSEventTypeLeftMouseDragged, {start.x + delta, start.y});
        postMouse(NSEventTypeLeftMouseUp, {start.x + delta, start.y});
    } else if ([action isEqual:@"wheel"]) {
        NSPoint pos = localPoint(view, 95, 270);
        CGEventRef cg = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 1, -240);
        CGEventSetLocation(cg, CGPointMake(pos.x, NSMaxY(NSScreen.screens.firstObject.frame) - pos.y));
        NSView *target = [window.contentView hitTest:pos];
        CGEventSetIntegerValueField(cg, kCGMouseEventWindowUnderMousePointer, window.windowNumber);
        CGEventSetIntegerValueField(cg, kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent, window.windowNumber);
        NSEvent *event = [NSEvent eventWithCGEvent:cg];
        [target scrollWheel:event];
        CFRelease(cg);
    }
}
