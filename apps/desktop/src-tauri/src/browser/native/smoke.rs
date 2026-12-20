//! Test-only channel for the isolated workbench. No input is treated as JS
//! or passed to CDP. The real browser actions enter via ACP and MCP stdio.
use std::io::{self, BufRead};
use tauri::{Manager, WebviewWindow};

extern "C" {
    fn chromium_mounted() -> i32;
    fn chromium_test_shortcut(letter: u8);
    fn chromium_test_present();
}

pub(crate) fn isolated() -> bool {
    let Some(root) = std::env::var_os("HOME").map(std::path::PathBuf::from) else {
        return false;
    };
    std::env::var_os("SOLOLAB_SMOKE").is_some()
        && root
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.starts_with("sololab-workbench-"))
        && sololab_storage::LocalStore::default_data_dir().starts_with(root)
}

pub(crate) fn start(app: &tauri::App) -> tauri::Result<()> {
    let window = app.get_webview_window("main").unwrap();
    window.show()?;
    window.set_focus()?;
    let raw = window.ns_window()?.cast::<objc2_app_kit::NSWindow>();
    // SAFETY: called while setting up the live main window on the UI thread.
    let number = unsafe { (*raw).windowNumber() };
    println!("SMOKE_WINDOW {number}");
    std::thread::spawn(move || {
        let _ = monitor(window);
    });
    Ok(())
}

fn monitor(window: WebviewWindow) -> tauri::Result<()> {
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        match line.as_str() {
            "quit" => break,
            "continue" => window.eval("window.dispatchEvent(new Event('smoke-next'))")?,
            "present" => window.run_on_main_thread(|| unsafe { chromium_test_present() })?,
            "l" | "f" | "d" | "=" | "w" | "t" | "T" => {
                let key = line.as_bytes()[0];
                window.run_on_main_thread(move || unsafe { chromium_test_shortcut(key) })?;
            }
            "status" => {
                window.run_on_main_thread(|| {
                    println!("SMOKE_VIEW {}", unsafe { chromium_mounted() })
                })?;
                window.eval_with_callback(
                    "window.__chromiumSmoke || {phase:'boot', ready:document.readyState}",
                    |s| println!("SMOKE_STATE {s}"),
                )?;
            }
            _ => {}
        }
    }
    window.close()
}
