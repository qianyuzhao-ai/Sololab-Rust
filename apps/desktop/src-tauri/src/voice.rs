use std::{
    ffi::{c_char, CStr, CString},
    sync::OnceLock,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn voice_install(callback: extern "C" fn(*const c_char, *const c_char, *const c_char));
    fn voice_action(action: *const c_char, id: *const c_char) -> i32;
}

extern "C" fn update(id: *const c_char, phase: *const c_char, text: *const c_char) {
    // Swift supplies non-null strings valid for this synchronous callback only.
    let read = |s| unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned();
    if let Some(window) = APP.get().and_then(|app| app.get_webview_window("main")) {
        let _ = window.emit(
            "sololab://voice",
            serde_json::json!({
                "id": read(id), "phase": read(phase), "text": read(text)
            }),
        );
    }
}

pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    unsafe { voice_install(update) }
}

pub fn reset_composer() {
    unsafe {
        voice_action(c"reset".as_ptr(), c"".as_ptr());
    }
}

#[tauri::command]
pub fn voice(window: WebviewWindow, action: String, id: String) -> Result<i32, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let action = CString::new(action).map_err(|_| "无效操作")?;
    let id = CString::new(id).map_err(|_| "无效会话")?;
    // Synchronous Tauri commands execute on the main thread.
    Ok(unsafe { voice_action(action.as_ptr(), id.as_ptr()) })
}
