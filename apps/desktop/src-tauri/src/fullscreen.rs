use block2::RcBlock;
use objc2_app_kit::{
    NSWindow, NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification,
    NSWindowWillExitFullScreenNotification,
};
use objc2_foundation::{NSNotification, NSNotificationCenter};
use std::ptr::NonNull;
use tauri::{Emitter, Manager};

pub fn observe(app: &tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let center = NSNotificationCenter::defaultCenter();
    // SAFETY: setup runs on the main thread, and Tauri owns this live NSWindow.
    let native = unsafe { &*window.ns_window()?.cast::<NSWindow>() };
    // Move away before the traffic lights reappear. The final notification also
    // covers a webview loaded during the transition.
    let transitions = unsafe {
        [
            (NSWindowDidEnterFullScreenNotification, true),
            (NSWindowWillExitFullScreenNotification, false),
            (NSWindowDidExitFullScreenNotification, false),
        ]
    };
    for (name, fullscreen) in transitions {
        let handle = app.handle().clone();
        let notify = RcBlock::new(move |_: NonNull<NSNotification>| {
            let _ = handle.emit("sololab://fullscreen", fullscreen);
        });
        // SAFETY: the observer is scoped to the main NSWindow and captures only
        // Send + Sync data. The center retains it for the lifetime of the app.
        unsafe {
            let _ = center.addObserverForName_object_queue_usingBlock(
                Some(name),
                Some(native),
                None,
                &notify,
            );
        }
    }
    Ok(())
}
