use objc2::{msg_send, rc::Retained, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSAppearance, NSAppearanceCustomization, NSAppearanceNameDarkAqua, NSBackingStoreType, NSColor,
    NSEvent, NSPanel, NSPopUpMenuWindowLevel, NSScreen, NSWindow, NSWindowCollectionBehavior,
    NSWindowStyleMask,
};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use std::{cell::RefCell, ffi::c_void};
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    App, Emitter, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

// 748pt body + 14pt concave hardware-merging ears on left & right.
const PANEL_WIDTH: f64 = 776.;
const PANEL_HEIGHT: f64 = 242.;

extern "C" {
    fn sololab_notch_wrap_usage(window: *mut c_void, webview: *mut c_void);
    fn sololab_notch_install_peek(callback: extern "C" fn());
    fn sololab_notch_set_usage_visible(visible: bool);
    fn sololab_voice_is_active() -> bool;
}

// A nonactivating panel can receive keyboard events without bringing the
// main application or its Space forward. Set the style at initialization.
objc2::define_class!(
    #[unsafe(super(NSPanel))]
    #[name = "SoloLabUsagePanel"]
    struct UsagePanel;

    impl UsagePanel {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool { true }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main(&self) -> bool { false }

        // Escape can reach AppKit before the web view has a first responder.
        #[unsafe(method(cancelOperation:))]
        fn cancel_operation(&self, _sender: Option<&objc2::runtime::AnyObject>) {
            self.orderOut(None);
            unsafe { sololab_notch_set_usage_visible(false) };
        }

        #[unsafe(method(resignKeyWindow))]
        fn resign_key(&self) {
            // SAFETY: forward the NSWindow override before dismissing.
            unsafe { let _: () = msg_send![super(self), resignKeyWindow]; }
            if self.isVisible() {
                self.orderOut(None);
                unsafe { sololab_notch_set_usage_visible(false) };
            }
        }
    }
);

thread_local! {
    static PANEL: RefCell<Option<Retained<UsagePanel>>> = const { RefCell::new(None) };
    static WEBVIEW: RefCell<Option<WebviewWindow>> = const { RefCell::new(None) };
}

fn make_panel(mtm: MainThreadMarker, frame: NSRect) -> Retained<UsagePanel> {
    let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
    // SAFETY: NSPanel's designated initializer on the main thread. The
    // retained reference below owns the panel even when it is dismissed.
    let panel: Retained<UsagePanel> = unsafe {
        msg_send![super(UsagePanel::alloc(mtm).set_ivars(())), initWithContentRect: frame,
            styleMask: style, backing: NSBackingStoreType::Buffered, defer: false]
    };
    unsafe {
        panel.setReleasedWhenClosed(false);
        // Scope dark vibrancy to this NSPanel alone; tao's window `.theme(...)`
        // mutates NSApplication.appearance globally and breaks the main window's
        // system-appearance tracking.
        if let Some(dark) = NSAppearance::appearanceNamed(NSAppearanceNameDarkAqua) {
            panel.setAppearance(Some(&dark));
        }
    }
    panel.setFloatingPanel(true);
    panel.setHidesOnDeactivate(false);
    panel.setLevel(NSPopUpMenuWindowLevel);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Transient
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(true);
    panel
}

pub fn hide() {
    PANEL.with_borrow(|panel| {
        if let Some(panel) = panel {
            if panel.isVisible() {
                panel.orderOut(None);
            }
        }
    });
    unsafe { sololab_notch_set_usage_visible(false) };
}

/// Called from Swift (`VoiceHud`) on the main thread so voice input strictly
/// preempts and hides any visible usage display in the notch.
#[no_mangle]
pub extern "C" fn sololab_hide_usage_panel() {
    hide();
}

extern "C" fn open_from_notch_peek() {
    WEBVIEW.with_borrow(|webview| {
        if let Some(panel) = webview {
            if let Err(error) = show_in_notch(panel, None) {
                tracing::warn!(%error, "Usage notch panel unavailable from hover peek");
            }
        }
    });
}

pub fn setup(app: &App) -> tauri::Result<()> {
    let panel = WebviewWindowBuilder::new(app, "usage", WebviewUrl::App("index.html#usage".into()))
        .title("SoloLab · 用量统计")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT)
        .decorations(false)
        .transparent(true)
        .accept_first_mouse(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .resizable(false)
        .shadow(false)
        .build()?;
    let mtm = MainThreadMarker::new().expect("setup runs on the main thread");
    // Keep the hidden Tauri window for WebView lifecycle and IPC. Only
    // the NSPanel containing its notch-masked view is ever presented.
    // SAFETY: Tauri owns the live host and setup runs on the main thread.
    let host = unsafe { &*panel.ns_window()?.cast::<NSWindow>() };
    let content = host
        .contentView()
        .ok_or_else(|| std::io::Error::other("Missing usage webview"))?;
    let native = make_panel(mtm, host.frame());
    host.setContentView(None);
    unsafe {
        let win_ptr = Retained::as_ptr(&native) as *mut c_void;
        let view_ptr = Retained::as_ptr(&content) as *mut c_void;
        sololab_notch_wrap_usage(win_ptr, view_ptr);
    }
    PANEL.set(Some(native));
    WEBVIEW.set(Some(panel.clone()));
    unsafe { sololab_notch_install_peek(open_from_notch_peek) };

    let Some(icon) = app.default_window_icon() else {
        return Ok(());
    };
    TrayIconBuilder::with_id("usage")
        .icon(icon.clone())
        .tooltip("SoloLab · 用量")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Err(error) = toggle(&panel, tray) {
                    tracing::warn!(%error, "Usage notch panel unavailable");
                }
            }
        })
        .build(app)?;
    Ok(())
}

// AppKit uses points with a bottom-left origin, including for displays with
// negative coordinates. Anchor flush to top-center of the screen bezel (notch).
fn notch_frame(screen_frame: NSRect) -> NSRect {
    let width = PANEL_WIDTH.min(screen_frame.size.width);
    let height = PANEL_HEIGHT.min(screen_frame.size.height);
    let left = (screen_frame.origin.x + (screen_frame.size.width - width) / 2.).round();
    let bottom = (screen_frame.origin.y + screen_frame.size.height - height).round();
    NSRect::new(NSPoint::new(left, bottom), NSSize::new(width, height))
}

fn contains(frame: NSRect, point: NSPoint) -> bool {
    point.x >= frame.origin.x
        && point.x < frame.origin.x + frame.size.width
        && point.y >= frame.origin.y
        && point.y < frame.origin.y + frame.size.height
}

fn show_in_notch(
    panel: &WebviewWindow,
    fallback_screen: Option<Retained<NSScreen>>,
) -> tauri::Result<bool> {
    // Voice input strictly preempts usage display.
    if unsafe { sololab_voice_is_active() } {
        return Ok(false);
    }
    let native = PANEL
        .with_borrow(Clone::clone)
        .ok_or_else(|| std::io::Error::other("Missing usage panel"))?;
    if native.isVisible() {
        native.orderOut(None);
        unsafe { sololab_notch_set_usage_visible(false) };
        return Ok(false);
    }
    let mtm = MainThreadMarker::new().expect("Usage notch runs on the main thread");
    let mouse = NSEvent::mouseLocation();
    let screen = NSScreen::screens(mtm)
        .iter()
        .find(|s| contains(s.frame(), mouse))
        .or(fallback_screen)
        .or_else(|| NSScreen::mainScreen(mtm))
        .ok_or_else(|| std::io::Error::other("No screen for usage notch panel"))?;

    native.setFrame_display(notch_frame(screen.frame()), false);
    unsafe { sololab_notch_set_usage_visible(true) };
    native.makeKeyAndOrderFront(None);
    panel.emit("usage-open", ())?;
    Ok(true)
}

fn toggle(panel: &WebviewWindow, tray: &TrayIcon) -> tauri::Result<()> {
    let panel_clone = panel.clone();
    tray.with_inner_tray_icon(move |inner| -> tauri::Result<()> {
        let mtm = MainThreadMarker::new().expect("Tauri runs tray callbacks on the main thread");
        let fallback_screen = inner
            .ns_status_item()
            .and_then(|item| item.button(mtm))
            .and_then(|button| button.window())
            .and_then(|window| window.screen());
        let _ = show_in_notch(&panel_clone, fallback_screen)?;
        Ok(())
    })??;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(w, h))
    }

    #[test]
    fn anchors_flush_to_top_center_of_primary_display() {
        let frame = notch_frame(rect(0., 0., 1512., 982.));
        assert_eq!(frame, rect(368., 740., PANEL_WIDTH, PANEL_HEIGHT));
    }

    #[test]
    fn anchors_on_left_display_with_negative_origin() {
        let frame = notch_frame(rect(-1920., 0., 1920., 1080.));
        assert_eq!(frame, rect(-1348., 838., PANEL_WIDTH, PANEL_HEIGHT));
    }

    #[test]
    fn clamps_width_to_narrow_display() {
        let frame = notch_frame(rect(0., 0., 640., 480.));
        assert_eq!(frame, rect(0., 238., 640., PANEL_HEIGHT));
    }
}
