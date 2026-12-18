use std::{
    ffi::{c_char, CStr, CString},
    sync::OnceLock,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn screenshot_install(callback: extern "C" fn(*const c_char, *const c_char));
    fn screenshot_action(action: *const c_char, argument: *const c_char) -> i32;
    fn screenshot_get_config() -> *mut c_char;
    fn screenshot_free_string(ptr: *mut c_char);
}

extern "C" fn update(phase: *const c_char, message: *const c_char) {
    // Swift supplies non-null C strings valid for the duration of this synchronous callback.
    let read = |s| unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned();
    if let Some(window) = APP.get().and_then(|app| app.get_webview_window("main")) {
        let _ = window.emit(
            "sololab://screenshot",
            serde_json::json!({
                "phase": read(phase),
                "message": read(message),
            }),
        );
    }
}

pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    unsafe { screenshot_install(update) }
}

pub fn reset() {
    unsafe {
        screenshot_action(c"recordShortcut".as_ptr(), c"off".as_ptr());
        screenshot_action(c"cancel".as_ptr(), c"".as_ptr());
    }
}

pub fn close_pins() {
    unsafe {
        screenshot_action(c"closePins".as_ptr(), c"".as_ptr());
    }
}

#[tauri::command]
pub fn screenshot(
    window: WebviewWindow,
    action: String,
    arg: Option<String>,
) -> Result<i32, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let action = CString::new(action).map_err(|_| "无效截屏操作")?;
    let arg = CString::new(arg.unwrap_or_default()).map_err(|_| "无效参数")?;
    // Synchronous Tauri commands execute on the main thread.
    Ok(unsafe { screenshot_action(action.as_ptr(), arg.as_ptr()) })
}

#[tauri::command]
pub fn screenshot_config(window: WebviewWindow) -> Result<String, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let ptr = unsafe { screenshot_get_config() };
    if ptr.is_null() {
        return Err("无法读取截屏配置".into());
    }
    let json = unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .into_owned();
    unsafe { screenshot_free_string(ptr) };
    Ok(json)
}
