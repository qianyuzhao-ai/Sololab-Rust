use objc2::{msg_send, rc::Retained, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSAppearance, NSAppearanceCustomization, NSAppearanceNameDarkAqua, NSBackingStoreType, NSColor,
    NSPanel, NSPopUpMenuWindowLevel, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_app_kit::{NSEvent, NSScreen, NSWindow};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use std::cell::RefCell;
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    utils::{config::WindowEffectsConfig, WindowEffect, WindowEffectState},
    App, Emitter, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const PANEL_WIDTH: f64 = 522.;
const PANEL_HEIGHT: f64 = 528.;
const PANEL_RADIUS: f64 = 16.;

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
        }

        #[unsafe(method(resignKeyWindow))]
        fn resign_key(&self) {
            // SAFETY: forward the NSWindow override before dismissing.
            unsafe { let _: () = msg_send![super(self), resignKeyWindow]; }
            if self.isVisible() { self.orderOut(None); }
        }
    }
);

thread_local! {
    static PANEL: RefCell<Option<Retained<UsagePanel>>> = const { RefCell::new(None) };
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
            panel.orderOut(None);
        }
    });
}

pub fn setup(app: &App) -> tauri::Result<()> {
    let panel = WebviewWindowBuilder::new(app, "usage", WebviewUrl::App("index.html#usage".into()))
        .title("SoloLab · 用量统计")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT)
        .decorations(false)
        .transparent(true)
        .effects(WindowEffectsConfig {
            effects: vec![WindowEffect::Popover],
            state: Some(WindowEffectState::Active),
            radius: Some(PANEL_RADIUS),
            ..Default::default()
        })
        .accept_first_mouse(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .resizable(false)
        .shadow(true)
        .build()?;
    let mtm = MainThreadMarker::new().expect("setup runs on the main thread");
    // Keep the hidden Tauri window for WebView lifecycle and IPC. Only
    // the NSPanel containing its view is ever presented.
    // SAFETY: Tauri owns the live host and setup runs on the main thread.
    let host = unsafe { &*panel.ns_window()?.cast::<NSWindow>() };
    let content = host
        .contentView()
        .ok_or_else(|| std::io::Error::other("Missing usage webview"))?;
    let native = make_panel(mtm, host.frame());
    host.setContentView(None);
    native.setContentView(Some(&content));
    PANEL.set(Some(native));
    let Some(icon) = app.default_window_icon() else {
        return Ok(());
    };
    TrayIconBuilder::with_id("usage")
        .icon(icon.clone())
        .tooltip("SoloLab")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Err(error) = toggle(&panel, tray) {
                    tracing::warn!(%error, "Usage panel unavailable");
                }
            }
        })
        .build(app)?;
    Ok(())
}

// AppKit uses points with a bottom-left origin, including for displays with
// negative coordinates. Never convert through the panel's previous scale.
fn panel_frame(icon: NSRect, work: NSRect) -> NSRect {
    let width = PANEL_WIDTH.min(work.size.width);
    let center = icon.origin.x + icon.size.width / 2.;
    let left = (center - width / 2.)
        .round()
        .clamp(work.origin.x, work.origin.x + work.size.width - width);
    let top = icon.origin.y.min(work.origin.y + work.size.height) - 5.;
    let height = PANEL_HEIGHT.min(top - work.origin.y);
    NSRect::new(NSPoint::new(left, top - height), NSSize::new(width, height))
}

fn contains(frame: NSRect, point: NSPoint) -> bool {
    point.x >= frame.origin.x
        && point.x < frame.origin.x + frame.size.width
        && point.y >= frame.origin.y
        && point.y < frame.origin.y + frame.size.height
}

fn toggle(panel: &WebviewWindow, tray: &TrayIcon) -> tauri::Result<()> {
    let opened = tray.with_inner_tray_icon(move |inner| -> tauri::Result<bool> {
        let native = PANEL
            .with_borrow(Clone::clone)
            .ok_or_else(|| std::io::Error::other("Missing usage panel"))?;
        if native.isVisible() {
            native.orderOut(None);
            return Ok(false);
        }
        let mtm = MainThreadMarker::new().expect("Tauri runs tray callbacks on the main thread");
        let mouse = NSEvent::mouseLocation();
        let status = inner
            .ns_status_item()
            .and_then(|item| item.button(mtm))
            .and_then(|button| button.window());
        // macOS can mirror the status item across displays. The button's
        // window may still be on the other display when the click arrives.
        let screen = NSScreen::screens(mtm)
            .iter()
            .find(|s| contains(s.frame(), mouse))
            .or_else(|| status.as_ref().and_then(|w| w.screen()))
            .or_else(|| NSScreen::mainScreen(mtm))
            .ok_or_else(|| std::io::Error::other("No screen for usage panel"))?;
        let work = screen.visibleFrame();
        let icon = status
            .map(|w| w.frame())
            .filter(|r| contains(*r, mouse))
            .unwrap_or_else(|| {
                NSRect::new(
                    NSPoint::new(mouse.x, work.origin.y + work.size.height),
                    NSSize::new(0., 0.),
                )
            });
        native.setFrame_display(panel_frame(icon, work), true);
        native.makeKeyAndOrderFront(None);
        Ok(true)
    })??;
    if opened {
        panel.emit("usage-open", ())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(w, h))
    }

    #[test]
    fn anchors_below_icon_in_points_on_retina() {
        let frame = panel_frame(rect(1100., 875., 32., 25.), rect(0., 60., 1440., 815.));
        assert_eq!(frame, rect(855., 342., 522., 528.));
    }

    #[test]
    fn right_edge_keeps_panel_visible_without_changing_vertical_gap() {
        let frame = panel_frame(rect(1172., 875., 32., 25.), rect(0., 60., 1440., 815.));
        assert_eq!(frame, rect(918., 342., 522., 528.));
    }

    #[test]
    fn stays_on_left_display_with_negative_origin() {
        let frame = panel_frame(
            rect(-45., 1032., 32., 24.),
            rect(-1920., -24., 1920., 1056.),
        );
        assert_eq!(frame, rect(-522., 499., 522., 528.));
    }

    #[test]
    fn fits_small_work_area_above_primary_display() {
        let frame = panel_frame(rect(6., 1400., 30., 25.), rect(0., 900., 1024., 500.));
        assert_eq!(frame, rect(0., 900., 522., 495.));
    }
}
