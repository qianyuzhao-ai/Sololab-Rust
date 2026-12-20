#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
#import <WebKit/WebKit.h>
#include <atomic>
#include <crt_externs.h>
#include "include/capi/cef_app_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/cef_application_mac.h"
#include "include/wrapper/cef_library_loader.h"

extern "C" void lab_stop();

// The lab is disposable, including AppKit window restoration after a failed test.
extern "C" void lab_prepare() {
    @autoreleasepool {
        [NSUserDefaults.standardUserDefaults registerDefaults:@{@"ApplePersistenceIgnoreState": @YES}];
    }
}

namespace {
// Tao owns NSApplication. Extend only its subclass in this isolated executable,
// preserving Tao's command-key handling around AppKit event dispatch.
BOOL handling;
IMP sendEvent;
void dispatchEvent(id self, SEL cmd, NSEvent *event) {
    CefScopedSendingEvent scope;
    reinterpret_cast<void (*)(id, SEL, NSEvent *)>(sendEvent)(self, cmd, event);
}

bool prepareApplication() {
    Class cls = [NSApp class];
    if (cls != NSClassFromString(@"TaoApp")) return false;
    class_addProtocol(cls, @protocol(CefAppProtocol));
    class_addMethod(cls, @selector(isHandlingSendEvent),
                    imp_implementationWithBlock(^BOOL(id) { return handling; }), "B@:");
    class_addMethod(cls, @selector(setHandlingSendEvent:),
                    imp_implementationWithBlock(^(id, BOOL value) { handling = value; }), "v@:B");
    SEL send = @selector(sendEvent:);
    Method method = class_getInstanceMethod(cls, send);
    sendEvent = method_getImplementation(method);
    class_replaceMethod(cls, send, (IMP)dispatchEvent, method_getTypeEncoding(method));
    return true;
}

// The experiment owns these handlers for the full process lifetime.
template <class T> struct Handler : T {
    std::atomic<int> refs{1};
    Handler() : T{} {
        this->base.size = sizeof(T);
        this->base.add_ref = [](cef_base_ref_counted_t *p) { ++owner(p)->refs; };
        this->base.release = [](cef_base_ref_counted_t *p) { --owner(p)->refs; return 0; };
        this->base.has_one_ref = [](cef_base_ref_counted_t *p) -> int { return owner(p)->refs == 1; };
        this->base.has_at_least_one_ref = [](cef_base_ref_counted_t *p) -> int { return owner(p)->refs > 0; };
    }
    static Handler *owner(cef_base_ref_counted_t *p) {
        return static_cast<Handler *>(reinterpret_cast<T *>(p));
    }
};

struct Page {
    NSView *container;
    cef_browser_t *browser = nullptr;
    Handler<cef_client_t> client;
    Handler<cef_life_span_handler_t> life;
    Handler<cef_focus_handler_t> focus;
};

Page pages[2];
NSWindow *window;
Handler<cef_app_t> app;
Handler<cef_browser_process_handler_t> process;
NSTimer *pump;
bool verifying, enableCdp;
CefScopedLibraryLoader loader;
bool running, closing, pumping;
int outstanding, drained;
int selected = -1;

// A CDP tab activation may ask AppKit for focus directly. Protect the
// workbench input while allowing the user's AppKit events to move focus.
IMP makeFirstResponder;
BOOL focus(id self, SEL cmd, NSResponder *candidate) {
    if (self == window && !handling && [window.firstResponder isKindOfClass:WKWebView.class] &&
        [candidate isKindOfClass:NSView.class]) {
        for (Page &page : pages) {
            if (page.container && [(NSView *)candidate isDescendantOf:page.container]) return NO;
        }
    }
    return reinterpret_cast<BOOL (*)(id, SEL, NSResponder *)>(makeFirstResponder)(self, cmd, candidate);
}

bool prepareWindow() {
    Class cls = [window class];
    if (cls != NSClassFromString(@"TaoWindow")) return false;
    SEL selector = @selector(makeFirstResponder:);
    Method method = class_getInstanceMethod(cls, selector);
    makeFirstResponder = method_getImplementation(method);
    class_replaceMethod(cls, selector, (IMP)focus, method_getTypeEncoding(method));
    return true;
}

// The application launched from Finder uses no remote debugging endpoint.
void configure(cef_app_t *, const cef_string_t *processType, cef_command_line_t *cmd) {
    if (!processType || !processType->length) {
        for (auto flag : {"use-mock-keychain", "disable-background-networking",
                          "disable-component-update", "no-first-run"}) {
            cef_string_t key{};
            cef_string_from_utf8(flag, strlen(flag), &key);
            cmd->append_switch(cmd, &key);
            cef_string_clear(&key);
        }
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
    cmd->base.release(&cmd->base);
}

// Follow the CEF external pump sample's 30 Hz fallback. Relying solely
// on scheduling notifications can leave the first renderer waiting forever.
constexpr double kMaxDelay = 1.0 / 30;
void schedule(cef_browser_process_handler_t *, int64_t delayMs) {
    if (delayMs >= kMaxDelay * 1000) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!running || closing) return;
        double delay = delayMs <= 0 ? 0 : delayMs / 1000.0;
        if (pump.fireDate.timeIntervalSinceNow > delay)
            pump.fireDate = [NSDate dateWithTimeIntervalSinceNow:delay];
    });
}

void doWork() {
    if (!running || pumping) return;
    bool draining = closing && !outstanding;
    pumping = true;
    cef_do_message_loop_work();
    pumping = false;
    // on_before_close precedes the final CEF cleanup tasks. Drain on separate
    // main-loop turns, without blocking AppKit or shutting down inside CEF.
    if (draining && ++drained == 10) {
        lab_stop();
        [window performClose:nil];
    }
}

void sizeChild(Page &page) {
    if (!page.browser) return;
    auto host = page.browser->get_host(page.browser);
    NSView *view = (__bridge NSView *)host->get_window_handle(host);
    view.frame = page.container.bounds;
    view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    host->base.release(&host->base);
}

void detach(Page &page) {
    if (!page.browser) return;
    auto host = page.browser->get_host(page.browser);
    NSView *child = (__bridge NSView *)host->get_window_handle(host);
    [child removeFromSuperview];
    host->base.release(&host->base);
}

bool create(Page &page, NSString *url) {
    page.container = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 400, 400)];
    page.container.hidden = YES;
    [window.contentView addSubview:page.container];

    page.client.get_focus_handler = [](cef_client_t *client) -> cef_focus_handler_t * {
        Page &p = client == &pages[0].client ? pages[0] : pages[1];
        p.focus.base.add_ref(&p.focus.base);
        return &p.focus;
    };
    page.focus.on_set_focus = [](cef_focus_handler_t *self, cef_browser_t *browser, cef_focus_source_t source) -> int {
        browser->base.release(&browser->base);
        int i = self == &pages[0].focus ? 0 : 1;
        return i != selected || source == FOCUS_SOURCE_NAVIGATION;
    };
    page.client.get_life_span_handler = [](cef_client_t *client) -> cef_life_span_handler_t * {
        Page &p = client == &pages[0].client ? pages[0] : pages[1];
        p.life.base.add_ref(&p.life.base);
        return &p.life;
    };
    page.life.on_after_created = [](cef_life_span_handler_t *self, cef_browser_t *browser) {
        Page &p = self == &pages[0].life ? pages[0] : pages[1];
        p.browser = browser;
        if (closing) { detach(p); return; }
        sizeChild(p);
        if (selected >= 0 && p.container.hidden) [p.container removeFromSuperview];
    };
    page.life.on_before_close = [](cef_life_span_handler_t *self, cef_browser_t *browser) {
        Page &p = self == &pages[0].life ? pages[0] : pages[1];
        p.browser->base.release(&p.browser->base);
        browser->base.release(&browser->base);
        p.browser = nullptr;
        --outstanding;
    };

    cef_window_info_t info{};
    info.size = sizeof(info);
    info.parent_view = (__bridge void *)page.container;
    info.bounds = {0, 0, 400, 400};
    info.runtime_style = CEF_RUNTIME_STYLE_ALLOY;
    cef_browser_settings_t prefs{};
    prefs.size = sizeof(prefs);
    cef_request_context_settings_t profile{};
    profile.size = sizeof(profile);
    auto context = cef_request_context_create_context(&profile, nullptr);
    if (!context) return false;
    cef_string_t address{};
    cef_string_from_utf8(url.UTF8String, strlen(url.UTF8String), &address);
    // The CEF C API takes one reference to both client and context.
    page.client.base.add_ref(&page.client.base);
    int ok = cef_browser_host_create_browser(&info, &page.client, &address, &prefs, nullptr, context);
    cef_string_clear(&address);
    if (ok) ++outstanding;
    return ok;
}
} // namespace

extern "C" bool lab_start(void *native, unsigned short port, const char *root, bool verify, bool cdp) {
    verifying = verify;
    enableCdp = verify && cdp;
    window = (__bridge NSWindow *)native;
    if (!prepareApplication() || !prepareWindow()) return false;
    if (!loader.LoadInMain() || !cef_api_hash(CEF_API_VERSION, 0)) return false;
    cef_main_args_t args{*_NSGetArgc(), *_NSGetArgv()};
    cef_settings_t settings{};
    settings.size = sizeof(settings);
    settings.command_line_args_disabled = 1;
    settings.external_message_pump = 1;
    app.on_before_command_line_processing = configure;
    app.get_browser_process_handler = [](cef_app_t *) -> cef_browser_process_handler_t * {
        process.base.add_ref(&process.base);
        return &process;
    };
    process.on_schedule_message_pump_work = schedule;
    cef_string_from_utf8("/dev/stderr", 11, &settings.log_file);
    cef_string_from_utf8(root, strlen(root), &settings.root_cache_path);
    app.base.add_ref(&app.base);
    running = cef_initialize(&args, &settings, &app, nullptr);
    cef_string_clear(&settings.root_cache_path);
    cef_string_clear(&settings.log_file);
    if (!running) return false;
    // Continue handling work during AppKit tracking, including live resize.
    pump = [NSTimer timerWithTimeInterval:kMaxDelay repeats:YES block:^(NSTimer *) {
        doWork();
    }];
    [NSRunLoop.mainRunLoop addTimer:pump forMode:NSRunLoopCommonModes];
    for (int i = 0; i < 2; ++i) {
        auto url = [NSString stringWithFormat:@"http://127.0.0.1:%u/%c", port, 'a' + i];
        if (!create(pages[i], url)) return false;
    }
    return true;
}

extern "C" void lab_layout(int index, double x, double bottom, double width, double height) {
    if (!running || closing) return;
    NSView *parent = window.contentView;
    // WebKit may inset the top of the viewport below the native title bar.
    // Anchor to the shared bottom edge rather than assuming a title bar height.
    double top = NSHeight(parent.bounds) - bottom - height;
    NSRect rect = NSMakeRect(x, parent.isFlipped ? top : bottom, width, height);
    selected = index;
    for (int i = 0; i < 2; ++i) {
        pages[i].container.frame = rect;
        if (i == index && !pages[i].container.superview)
            [parent addSubview:pages[i].container];
        pages[i].container.hidden = i != index;
        // CDP activation bypasses CEF's focus handler. Detach the *container*
        // from NSWindow while preserving the child and its live browser.
        if (i != index && pages[i].browser) [pages[i].container removeFromSuperview];
        sizeChild(pages[i]);
    }
    if (!verifying) return;
    printf("LAB {\"project\":%d,\"x\":%.0f,\"y\":%.0f,\"width\":%.0f,\"height\":%.0f,\"window\":%ld}\n",
           index, x, top, width, height, (long)window.windowNumber);
    fflush(stdout);
}

extern "C" bool lab_can_exit() {
    if (!running) return true;
    if (closing) return false;
    if (!outstanding) return true;
    closing = true;
    dispatch_async(dispatch_get_main_queue(), ^{
        for (Page &page : pages) detach(page);
    });
    return false;
}

extern "C" void lab_stop() {
    if (!running) return;
    running = false;
    [pump invalidate];
    cef_shutdown();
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
    NSString *expected = &page == &pages[0] ? @"项目 A" : @"项目 B";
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
    NSView *view = pages[selected].container;
    NSResponder *responder = window.firstResponder;
    NSString *action = [NSString stringWithUTF8String:command];
    static NSPoint drag;
    double x, y, delta;
    if ([action isEqual:@"app-quit"]) {
        dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
    } else if ([action isEqual:@"drop-b"] && selected == 0) {
        detach(pages[1]);
    } else if ([action isEqual:@"state"]) {
        int owner = -1;
        if ([responder isKindOfClass:[NSView class]]) {
            for (int i = 0; i < 2; ++i)
                if ([(NSView *)responder isDescendantOf:pages[i].container]) owner = i;
        }
        int loaded = 0, mounted = 0;
        for (Page &p : pages) {
            if (fixtureReady(p)) ++loaded;
            if (p.container.window == window) ++mounted;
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
