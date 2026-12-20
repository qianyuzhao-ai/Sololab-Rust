#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
#import <WebKit/WebKit.h>
#include <atomic>
#include <cmath>
#include <string>
#include <map>
#include <signal.h>
#include <crt_externs.h>
#include "include/capi/cef_app_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/cef_application_mac.h"
#include "include/wrapper/cef_library_loader.h"

extern "C" void chromium_stop();

namespace {
using Event = void (*)(int, const char *, const char *, size_t);
using DevToolsReply = void (*)(int, int, bool, const char *, size_t);
Event notify;
DevToolsReply reply;
using PermitRequest = bool (*)(const unsigned char *, size_t, int);
PermitRequest permitRequest;
void emit(int id, const char *event, const char *data = "") {
    if (notify) notify(id, event, data, strlen(data));
}

void emitString(int id, const char *event, const cef_string_t *str) {
    if (!notify || !str) return;
    cef_string_utf8_t value{};
    cef_string_to_utf8(str->str, str->length, &value);
    if (value.str) notify(id, event, value.str, value.length);
    cef_string_utf8_clear(&value);
}

template<class T> void release(T *value) {
    if (value) value->base.release(&value->base);
}

bool handleShortcut(NSEvent *event);
// Tao owns NSApplication. Extend only its subclass in this isolated executable,
// preserving Tao's command-key handling around AppKit event dispatch.
BOOL handling;
IMP sendEvent;
void dispatchEvent(id self, SEL cmd, NSEvent *event) {
    CefScopedSendingEvent scope;
    if (handleShortcut(event)) return;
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

// Each C API interface on a page shares its lifetime. CEF owns one reference
// per returned interface. UI objects are cleared on the main thread at close.
struct Lifetime {
    std::atomic<int> refs{1};
    virtual ~Lifetime() = default;
    int drop() {
        if (--refs != 0) return 0;
        delete this;
        return 1;
    }
};

template <class T> struct Handler : T {
    Lifetime *lifetime;
    explicit Handler(Lifetime *owner) : T{}, lifetime(owner) {
        this->base.size = sizeof(T);
        this->base.add_ref = [](cef_base_ref_counted_t *p) { ++from(p)->refs; };
        this->base.release = [](cef_base_ref_counted_t *p) { return from(p)->drop(); };
        this->base.has_one_ref = [](cef_base_ref_counted_t *p) -> int { return from(p)->refs == 1; };
        this->base.has_at_least_one_ref = [](cef_base_ref_counted_t *p) -> int { return from(p)->refs > 0; };
    }
    T *retain() { ++lifetime->refs; return this; }
    static Lifetime *from(cef_base_ref_counted_t *p) {
        return static_cast<Handler *>(reinterpret_cast<T *>(p))->lifetime;
    }
};

struct Transfer {
    NSString *name;
    cef_download_item_callback_t *control;
};

struct Page : Lifetime {
    std::map<uint32_t, Transfer> downloads;
    int id, group;
    NSView *container;
    cef_browser_t *browser = nullptr;
    cef_request_context_t *context = nullptr;
    cef_registration_t *observer = nullptr;
    bool removed = false;
    bool finding = false;
    int search = -1, matches = 0, ordinal = 0, zoom = 100;
    Handler<cef_client_t> client{this};
    Handler<cef_life_span_handler_t> life{this};
    Handler<cef_focus_handler_t> focus{this};
    Handler<cef_find_handler_t> find{this};
    Handler<cef_display_handler_t> display{this};
    Handler<cef_load_handler_t> load{this};
    Handler<cef_request_handler_t> request{this};
    Handler<cef_resource_request_handler_t> resource{this};
    Handler<cef_download_handler_t> download{this};
    Handler<cef_dialog_handler_t> dialog{this};
    Handler<cef_dev_tools_message_observer_t> tools{this};
    Page(int key, int workspace) : id(key), group(workspace) {}
};

template<class T> Page &owner(T *self) {
    return *static_cast<Page *>(static_cast<Handler<T> *>(self)->lifetime);
}

std::map<int, Page *> pages;
NSWindow *window;
Lifetime permanent;
Handler<cef_app_t> app{&permanent};
Handler<cef_browser_process_handler_t> process{&permanent};
NSTimer *pump;
CefScopedLibraryLoader loader;
bool running, closing, pumping;
int drained;
int selected = -1;
cef_color_variant_t appearance = CEF_COLOR_VARIANT_SYSTEM;

void applyAppearance(Page &page) {
    if (page.browser && !page.removed) {
        page.context->set_chrome_color_scheme(page.context, appearance, 0);
        // macOS can keep Blink's media query on the system appearance even
        // after a per-profile change. Set only the color preference, leaving
        // the site's styles intact. Rust requests use strictly positive IDs.
        const char *message = appearance == CEF_COLOR_VARIANT_DARK
            ? R"({"id":0,"method":"Emulation.setEmulatedMedia","params":{"features":[{"name":"prefers-color-scheme","value":"dark"}]}})"
            : R"({"id":0,"method":"Emulation.setEmulatedMedia","params":{"features":[{"name":"prefers-color-scheme","value":"light"}]}})";
        auto host = page.browser->get_host(page.browser);
        host->send_dev_tools_message(host, message, strlen(message));
        release(host);
    }
}

WKWebView *workbench(NSView *parent) {
    if ([parent isKindOfClass:WKWebView.class]) return (WKWebView *)parent;
    for (NSView *child in parent.subviews) {
        if (auto view = workbench(child)) return view;
    }
    return nil;
}

bool handleShortcut(NSEvent *event) {
    if (!notify || selected < 0 || event.type != NSEventTypeKeyDown ||
        (event.modifierFlags & (NSEventModifierFlagControl | NSEventModifierFlagOption)) ||
        ![window.firstResponder isKindOfClass:NSView.class]) return false;
    auto it = pages.find(selected);
    if (it == pages.end() || ![(NSView *)window.firstResponder isDescendantOf:it->second->container])
        return false;
    NSString *key = event.charactersIgnoringModifiers.lowercaseString;
    if (!(event.modifierFlags & NSEventModifierFlagCommand)) {
        if (event.keyCode != 53 || !it->second->finding) return false;
        key = @"escape";
    } else if (event.modifierFlags & NSEventModifierFlagShift) {
        if ([key isEqual:@"t"]) key = @"restore";
        else if ([key isEqual:@"g"]) key = @"previous";
        else if ([key isEqual:@"+"] || [key isEqual:@"="]) key = @"+";
        else return false;
    } else if (![@[@"l", @"t", @"r", @"w", @"[", @"]", @"f", @"g", @"d", @"+", @"=", @"-", @"0"]
                    containsObject:key]) return false;
    if (event.isARepeat && ![@[@"+", @"=", @"-", @"g", @"previous"] containsObject:key]) return true;
    if ([@[@"l", @"t", @"f", @"restore"] containsObject:key]) {
        if (auto view = workbench(window.contentView)) [window makeFirstResponder:view];
    }
    emit(selected, "shortcut", key.UTF8String);
    return true;
}

// A CDP tab activation may ask AppKit for focus directly. Protect the
// workbench input while allowing the user's AppKit events to move focus.
IMP makeFirstResponder;
BOOL focus(id self, SEL cmd, NSResponder *candidate) {
    if (self == window && !handling && [window.firstResponder isKindOfClass:WKWebView.class] &&
        [candidate isKindOfClass:NSView.class]) {
        for (auto [_, page] : pages) {
            if (page->container && [(NSView *)candidate isDescendantOf:page->container]) return NO;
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
        for (auto flag : {
#if defined(SOLOLAB_CHROMIUM_SMOKE) || defined(SOLOLAB_CHROMIUM_LAB)
                          "use-mock-keychain",
#endif
                          "disable-background-networking",
                          "disable-component-update", "no-first-run"}) {
            cef_string_t key{};
            cef_string_from_utf8(flag, strlen(flag), &key);
            cmd->append_switch(cmd, &key);
            cef_string_clear(&key);
        }
#ifdef SOLOLAB_CHROMIUM_LAB
        configureLab(cmd);
#endif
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
    bool draining = closing && pages.empty();
    pumping = true;
    cef_do_message_loop_work();
    pumping = false;
    // on_before_close precedes the final CEF cleanup tasks. Drain on separate
    // main-loop turns, without blocking AppKit or shutting down inside CEF.
    if (draining && ++drained == 10) {
        chromium_stop();
        if (notify) emit(0, "stopped");
        else [window performClose:nil];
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

void cancelDownloads(Page &page) {
    std::map<uint32_t, Transfer> pending;
    page.downloads.swap(pending);
    for (auto &[_, item] : pending) {
        if (item.control) item.control->cancel(item.control);
        release(item.control);
    }
}

// AppKit can leave the window itself as first responder when a focused
// Chromium child disappears. Subsequent workbench keys (notably ⇧⌘T) would
// then never reach WKWebView. Don't disturb focus for a background tab.
void returnFocus(Page &page) {
    if (!notify || closing || ![window.firstResponder isKindOfClass:NSView.class] ||
        ![(NSView *)window.firstResponder isDescendantOf:page.container]) return;
    if (auto view = workbench(window.contentView)) [window makeFirstResponder:view];
}

void detach(Page &page) {
    returnFocus(page);
    page.removed = true;
    cancelDownloads(page);
    if (!page.browser) return;
    auto host = page.browser->get_host(page.browser);
    NSView *child = (__bridge NSView *)host->get_window_handle(host);
    [child removeFromSuperview];
    host->base.release(&host->base);
}

void discard(Page &page, bool created = true) {
    if (selected == page.id) selected = -1;
    pages.erase(page.id);
    returnFocus(page);
    cancelDownloads(page);
    [page.container removeFromSuperview];
    page.container = nil;
    release(page.observer);
    release(page.browser);
    if (page.context) page.context->base.base.release(&page.context->base.base);
    if (created) emit(page.id, "closed");
    page.drop();
}

bool permitted(const cef_string_t *raw, int kind) {
    if (!permitRequest) return true;
    if (!raw) return permitRequest(nullptr, 0, kind);
    cef_string_utf8_t utf8{};
    cef_string_to_utf8(raw->str, raw->length, &utf8);
    bool ok = permitRequest(reinterpret_cast<const unsigned char *>(utf8.str), utf8.length, kind);
    cef_string_utf8_clear(&utf8);
    return ok;
}

#include "downloads.hpp"

// Chromium exposes logarithmic zoom levels. Read the effective level after
// navigation too, as a site may already have a saved per-profile preference.
void reportZoom(Page &p) {
    if (!p.browser || p.removed || !notify) return;
    auto host = p.browser->get_host(p.browser);
    int percent = int(std::lround(100 * std::pow(1.2, host->get_zoom_level(host))));
    release(host);
    if (percent != p.zoom) {
        p.zoom = percent;
        emit(p.id, "zoom", std::to_string(percent).c_str());
    }
}

void setupClient(Page &page) {
    page.client.get_find_handler = [](cef_client_t *c) { return owner(c).find.retain(); };
    page.find.on_find_result = [](cef_find_handler_t *self, cef_browser_t *browser, int identifier,
                                    int count, const cef_rect_t *, int ordinal, int finalUpdate) {
        auto &p = owner(self);
        if (p.finding && identifier >= p.search) {
            p.search = identifier;
            if (count >= 0) p.matches = count;
            if (ordinal >= 0) p.ordinal = ordinal;
            if (finalUpdate) {
                auto result = std::to_string(p.ordinal) + "/" + std::to_string(p.matches);
                emit(p.id, "matches", result.c_str());
            }
        }
        release(browser);
    };
    page.client.get_focus_handler = [](cef_client_t *c) { return owner(c).focus.retain(); };
    page.focus.on_set_focus = [](cef_focus_handler_t *self, cef_browser_t *browser, cef_focus_source_t source) -> int {
        release(browser);
        return owner(self).id != selected || source == FOCUS_SOURCE_NAVIGATION;
    };
    page.client.get_life_span_handler = [](cef_client_t *c) { return owner(c).life.retain(); };
    page.life.on_after_created = [](cef_life_span_handler_t *self, cef_browser_t *browser) {
        auto &p = owner(self);
        p.browser = browser;
        if (closing || p.removed) { detach(p); return; }
        sizeChild(p);
        if (p.container.hidden) [p.container removeFromSuperview];
        if (notify) {
            auto host = browser->get_host(browser);
            p.observer = host->add_dev_tools_message_observer(host, p.tools.retain());
            release(host);
            if (appearance != CEF_COLOR_VARIANT_SYSTEM) applyAppearance(p);
            emit(p.id, "ready");
        }
    };
    page.life.on_before_close = [](cef_life_span_handler_t *self, cef_browser_t *browser) {
        release(browser);
        discard(owner(self));
    };
    page.life.on_before_popup = [](cef_life_span_handler_t *self, cef_browser_t *browser, cef_frame_t *frame,
        int, const cef_string_t *url, const cef_string_t *, cef_window_open_disposition_t, int gesture,
        const cef_popup_features_t *, cef_window_info_t *, cef_client_t **, cef_browser_settings_t *,
        cef_dictionary_value_t **, int *) {
        if (gesture) emitString(owner(self).id, "popup", url);
        release(browser);
        release(frame);
        return 1; // No untracked popup windows or implicit shared targets.
    };
    page.client.get_request_handler = [](cef_client_t *c) { return owner(c).request.retain(); };
    page.request.on_before_browse = [](cef_request_handler_t *self, cef_browser_t *browser, cef_frame_t *frame,
                                        cef_request_t *request, int, int) -> int {
        bool allow = true;
        if (frame->is_main(frame)) {
            auto raw = request->get_url(request);
            NSString *url = raw ? [[NSString alloc] initWithCharacters:reinterpret_cast<const unichar *>(raw->str)
                                                                  length:raw->length] : nil;
            NSURLComponents *parts = [NSURLComponents componentsWithString:url ?: @""];
            allow = [url isEqualToString:@"about:blank"] ||
                (([parts.scheme isEqualToString:@"http"] || [parts.scheme isEqualToString:@"https"]) &&
                 parts.host.length && !parts.user && !parts.password);
            allow = allow && permitted(raw, 1);
            if (!allow && notify) {
                emit(owner(self).id, "error", "浏览器安全设置已阻止此导航");
            }
            if (raw) cef_string_userfree_free(raw);
        }
        release(browser);
        release(frame);
        release(request);
        return !allow;
    };
    page.request.get_resource_request_handler = [](cef_request_handler_t *self, cef_browser_t *browser,
        cef_frame_t *frame, cef_request_t *request, int, int, const cef_string_t *, int *) {
        release(browser);
        release(frame);
        release(request);
        return owner(self).resource.retain();
    };
    page.resource.on_before_resource_load = [](cef_resource_request_handler_t *, cef_browser_t *browser,
        cef_frame_t *frame, cef_request_t *request, cef_callback_t *callback) {
        auto url = request->get_url(request);
        bool ok = permitted(url, 0);
        if (url) cef_string_userfree_free(url);
        release(browser);
        release(frame);
        release(request);
        release(callback);
        return ok ? RV_CONTINUE : RV_CANCEL;
    };
    page.resource.on_resource_redirect = [](cef_resource_request_handler_t *, cef_browser_t *browser,
        cef_frame_t *frame, cef_request_t *request, cef_response_t *response, cef_string_t *url) {
        if (!permitted(url, 0)) {
            cef_string_clear(url);
            cef_string_from_utf8("about:blank", 11, url);
        }
        release(browser);
        release(frame);
        release(request);
        release(response);
    };
    setupDownloads(page);
    page.client.get_dialog_handler = [](cef_client_t *c) { return owner(c).dialog.retain(); };
    page.dialog.on_file_dialog = []([[maybe_unused]] cef_dialog_handler_t *self, cef_browser_t *browser,
        cef_file_dialog_mode_t mode, const cef_string_t *, [[maybe_unused]] const cef_string_t *suggested,
        cef_string_list_t, cef_string_list_t, cef_string_list_t,
        cef_file_dialog_callback_t *callback) -> int {
        bool handled = !permitted(nullptr, mode == FILE_DIALOG_SAVE ? 4 : 3);
        if (handled) callback->cancel(callback);
#ifdef SOLOLAB_CHROMIUM_SMOKE
        else if (mode == FILE_DIALOG_SAVE) {
            chooseTestDownload(owner(self), suggested, callback);
            handled = true;
        }
#endif
        release(browser);
        release(callback);
        return handled;
    };
    page.client.get_display_handler = [](cef_client_t *c) { return owner(c).display.retain(); };
    page.display.on_address_change = [](cef_display_handler_t *self, cef_browser_t *browser, cef_frame_t *frame,
                                        const cef_string_t *url) {
        if (frame->is_main(frame)) emitString(owner(self).id, "address", url);
        release(frame);
        release(browser);
    };
    page.display.on_title_change = [](cef_display_handler_t *self, cef_browser_t *browser, const cef_string_t *title) {
        emitString(owner(self).id, "title", title);
        release(browser);
    };
    page.client.get_load_handler = [](cef_client_t *c) { return owner(c).load.retain(); };
    // The main document is committed before subresources finish. Record it
    // now, so a user can immediately close and restore a still-loading tab.
    page.load.on_load_start = [](cef_load_handler_t *self, cef_browser_t *browser,
                                 cef_frame_t *frame, cef_transition_type_t) {
        if (frame->is_main(frame)) {
            auto url = frame->get_url(frame);
            emitString(owner(self).id, "committed", url);
            if (url) cef_string_userfree_free(url);
        }
        release(frame);
        release(browser);
    };
    page.load.on_loading_state_change = [](cef_load_handler_t *self, cef_browser_t *browser,
                                            int loading, int back, int forward) {
        char flags[] = {char('0' + loading), char('0' + back), char('0' + forward), 0};
        emit(owner(self).id, "loading", flags);
        if (!loading) reportZoom(owner(self));
        release(browser);
    };
    page.load.on_load_error = [](cef_load_handler_t *self, cef_browser_t *browser, cef_frame_t *frame,
                                 cef_errorcode_t code, const cef_string_t *message, const cef_string_t *) {
        if (frame->is_main(frame) && code != ERR_ABORTED) emitString(owner(self).id, "error", message);
        release(frame);
        release(browser);
    };
    // CEF splits the envelope. Hand large replies to the waiting Rust task
    // without parsing JSON or encoding screenshot bytes on the AppKit thread.
    page.tools.on_dev_tools_method_result = [](cef_dev_tools_message_observer_t *self, cef_browser_t *browser,
                                              int seq, int ok, const void *data, size_t size) {
        if (reply) reply(owner(self).id, seq, ok, static_cast<const char *>(data), size);
        release(browser);
    };
    page.tools.on_dev_tools_event = [](cef_dev_tools_message_observer_t *self, cef_browser_t *browser,
                                      const cef_string_t *method, const void *data, size_t size) {
        if (method && data) {
            cef_string_utf8_t name{};
            cef_string_to_utf8(method->str, method->length, &name);
            if (name.str && size <= 256 * 1024) {
                notify(owner(self).id, name.str, static_cast<const char *>(data), size);
            } else if (name.str && !strcmp(name.str, "Fetch.requestPaused")) {
                // A skipped Fetch event would leave a live request paused.
                notify(owner(self).id, name.str, "", 0);
            }
            cef_string_utf8_clear(&name);
        }
        release(browser);
    };
}
} // namespace

extern "C" bool chromium_start(void *native, const char *root, Event callback,
                               DevToolsReply response = nullptr,
                               PermitRequest permit = nullptr) {
    // Initializing CEF or installing the AppKit overrides twice is unsupported.
    static bool attempted;
    if (attempted) return false;
    attempted = true;
    notify = callback;
    reply = response;
    permitRequest = permit;
    window = (__bridge NSWindow *)native;
    if (!loader.LoadInMain() || !cef_api_hash(CEF_API_VERSION, 0)) return false;
    if (!prepareApplication() || !prepareWindow()) return false;
    cef_main_args_t args{*_NSGetArgc(), *_NSGetArgv()};
    cef_settings_t settings{};
    settings.size = sizeof(settings);
    if (notify) {
        NSString *bundle = NSBundle.mainBundle.bundlePath;
        NSString *helper = [bundle stringByAppendingPathComponent:@"Contents/Frameworks/Sololab Helper.app/Contents/MacOS/Sololab Helper"];
        const char *path = helper.fileSystemRepresentation;
        cef_string_from_utf8(path, strlen(path), &settings.browser_subprocess_path);
    }
    // The embedding process owns its signal handlers. In particular Tokio
    // uses SIGCHLD to reap its ACP, terminal and MCP children on macOS.
    settings.disable_signal_handlers = 1;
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
    // CEF 156 still installs its own SIGCHLD action during initialization
    // on macOS. Keep the host's existing reaper or closing a live ACP child
    // can leave a zombie and stall shutdown indefinitely.
    struct sigaction previous{}, installed{};
    bool saved = sigaction(SIGCHLD, nullptr, &previous) == 0;
    running = cef_initialize(&args, &settings, &app, nullptr);
    if (saved && previous.sa_handler != SIG_DFL && sigaction(SIGCHLD, nullptr, &installed) == 0 &&
        installed.sa_handler != previous.sa_handler) {
        sigaction(SIGCHLD, &previous, nullptr);
    }
    cef_string_clear(&settings.browser_subprocess_path);
    cef_string_clear(&settings.root_cache_path);
    cef_string_clear(&settings.log_file);
    if (!running) return false;
    // Continue handling work during AppKit tracking, including live resize.
    pump = [NSTimer timerWithTimeInterval:kMaxDelay repeats:YES block:^(NSTimer *) {
        doWork();
    }];
    [NSRunLoop.mainRunLoop addTimer:pump forMode:NSRunLoopCommonModes];
    return true;
}

// Native calls are confined to the AppKit main thread. IDs are never reused.
extern "C" bool chromium_create(int id, int group, const char *url, const char *path = "") {
    if (!running || closing || pages.count(id)) return false;
    auto p = new Page(id, group);
    p->container = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 640, 480)];
    p->container.hidden = YES;
    [window.contentView addSubview:p->container];
    setupClient(*p);
    for (auto [_, other] : pages) {
        if (!other->removed && other->group == group) {
            p->context = other->context;
            p->context->base.base.add_ref(&p->context->base.base);
            break;
        }
    }
    if (!p->context) {
        cef_request_context_settings_t profile{};
        profile.size = sizeof(profile);
        // Private tabs get an empty (in-memory) profile. Leave session-only
        // cookies ephemeral even in regular, persistent project profiles.
        if (*path) cef_string_from_utf8(path, strlen(path), &profile.cache_path);
        p->context = cef_request_context_create_context(&profile, nullptr);
        cef_string_clear(&profile.cache_path);
    }
    if (!p->context) { discard(*p, false); return false; }
    pages[id] = p;
    cef_window_info_t info{};
    info.size = sizeof(info);
    info.parent_view = (__bridge void *)p->container;
    info.bounds = {0, 0, 640, 480};
    info.runtime_style = CEF_RUNTIME_STYLE_ALLOY;
    cef_browser_settings_t prefs{};
    prefs.size = sizeof(prefs);
    cef_string_t address{};
    cef_string_from_utf8(url, strlen(url), &address);
    p->context->base.base.add_ref(&p->context->base.base);
    int ok = cef_browser_host_create_browser(&info, p->client.retain(), &address, &prefs, nullptr, p->context);
    cef_string_clear(&address);
    if (!ok) discard(*p, false);
    return ok;
}

extern "C" bool chromium_command(int id, const char *action, const char *data) {
    auto it = pages.find(id);
    if (!running || closing || it == pages.end() || it->second->removed) return false;
    Page &p = *it->second;
    if (!strcmp(action, "close")) {
        detach(p);
        return true;
    }
    auto browser = p.browser;
    if (!browser) return false;
    if (!strcmp(action, "cdp")) {
        auto host = browser->get_host(browser);
        bool ok = host->send_dev_tools_message(host, data, strlen(data));
        release(host);
        return ok;
    }
    if (!strncmp(action, "download", 8)) return controlDownload(p, action, data);
    if (!strcmp(action, "focus")) {
        if (selected == id && p.container.window == window) {
            auto host = browser->get_host(browser);
            CefScopedSendingEvent scope;
            host->set_focus(host, 1);
            release(host);
        }
        return true;
    }
    if (!strcmp(action, "zoomIn") || !strcmp(action, "zoomOut") || !strcmp(action, "zoomReset")) {
        auto host = browser->get_host(browser);
        auto command = !strcmp(action, "zoomIn") ? CEF_ZOOM_COMMAND_IN :
            !strcmp(action, "zoomOut") ? CEF_ZOOM_COMMAND_OUT : CEF_ZOOM_COMMAND_RESET;
        if (host->can_zoom(host, command)) host->zoom(host, command);
        release(host);
        for (auto [_, other] : pages) if (p.group == other->group) reportZoom(*other);
        return true;
    }
    if (!strcmp(action, "find") || !strcmp(action, "findNext") || !strcmp(action, "findPrevious")) {
        auto host = browser->get_host(browser);
        p.finding = *data;
        if (!p.finding) {
            host->stop_finding(host, 1);
            emit(id, "matches");
        } else {
            bool next = strcmp(action, "find") != 0;
            if (!next) p.matches = p.ordinal = 0;
            cef_string_t query{};
            cef_string_from_utf8(data, strlen(data), &query);
            // In this Chromium build passing false only counts matches
            // without selecting one. A changed query starts a new search.
            host->find(host, &query, strcmp(action, "findPrevious") != 0, 0, 1);
            cef_string_clear(&query);
        }
        release(host);
        return true;
    }
    if (!strcmp(action, "back")) browser->go_back(browser);
    else if (!strcmp(action, "forward")) browser->go_forward(browser);
    else if (!strcmp(action, "reload")) browser->reload(browser);
    else if (!strcmp(action, "stop")) browser->stop_load(browser);
    else if (!strcmp(action, "navigate")) {
        auto frame = browser->get_main_frame(browser);
        if (!frame) return false;
        cef_string_t url{};
        cef_string_from_utf8(data, strlen(data), &url);
        frame->load_url(frame, &url);
        cef_string_clear(&url);
        release(frame);
    } else return false;
    return true;
}

extern "C" void chromium_layout(int id, double x, double bottom, double width, double height, bool dark = false) {
    if (!running || closing) return;
    auto it = pages.find(id);
    if (it == pages.end() || it->second->removed) return;
    // A stale cleanup from a previously selected tab must not hide the new one.
    if (width <= 0 || height <= 0) {
        if (selected == id) {
            returnFocus(*it->second);
            selected = -1;
            it->second->container.hidden = YES;
            [it->second->container removeFromSuperview];
        }
        return;
    }
    // Give adaptive websites the same preferred appearance as the workbench.
    auto variant = dark ? CEF_COLOR_VARIANT_DARK : CEF_COLOR_VARIANT_LIGHT;
    if (notify && appearance != variant) {
        appearance = variant;
        for (auto [key, page] : pages) applyAppearance(*page);
    }
    NSView *parent = window.contentView;
    // WKWebView can be inset by the native titlebar. Both share the bottom edge.
    double top = NSHeight(parent.bounds) - bottom - height;
    NSRect rect = NSMakeRect(x, parent.isFlipped ? top : bottom, width, height);
    if (selected != id) reportZoom(*it->second);
    selected = id;
    for (auto [key, p] : pages) {
        if (p->removed) continue;
        p->container.frame = rect;
        if (key == id && !p->container.superview) [parent addSubview:p->container];
        if (key != id && p->container.superview) returnFocus(*p);
        p->container.hidden = key != id;
        // Leave the Chromium child attached to its container. Detaching only
        // the container preserves the live tab without granting keyboard focus.
        if (key != id && p->browser) [p->container removeFromSuperview];
        sizeChild(*p);
    }
}

extern "C" bool chromium_can_exit() {
    if (!running) return true;
    if (closing) return false;
    if (pages.empty() && !notify) return true;
    closing = true;
    dispatch_async(dispatch_get_main_queue(), ^{
        for (auto [_, page] : pages) if (!page->removed) detach(*page);
    });
    return false;
}

extern "C" void chromium_stop() {
    if (!running) return;
    running = false;
    [pump invalidate];
    cef_shutdown();
}
