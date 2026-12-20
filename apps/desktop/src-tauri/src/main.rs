#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(unix)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--memory-mcp")) {
        if let Err(error) = sololab_desktop_lib::memory::run_stdio() {
            eprintln!("memory MCP: {error}");
        }
        return;
    }

    #[cfg(unix)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--notes-mcp")) {
        if let Err(error) = sololab_desktop_lib::notes::run_stdio() {
            eprintln!("notes MCP: {error}");
        }
        return;
    }
    #[cfg(unix)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--canvas-mcp")) {
        if let Err(error) = sololab_desktop_lib::canvas_mcp::run_stdio() {
            eprintln!("canvas MCP: {error}");
        }
        return;
    }
    #[cfg(unix)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--browser-mcp")) {
        if let Err(error) = sololab_desktop_lib::run_browser_stdio() {
            eprintln!("browser MCP: {error}");
        }
        return;
    }
    #[cfg(all(target_os = "macos", debug_assertions))]
    enter_dev_bundle().expect("无法启动 Sololab 开发应用");
    sololab_desktop_lib::run()
}

// Tauri dev launches a standalone binary. Chromium's sandbox needs the main
// executable and its helpers inside the same real bundle. Keep the PID, stdio
// and working directory so hot reload, shutdown and stdio MCP still work.
#[cfg(all(target_os = "macos", debug_assertions))]
fn enter_dev_bundle() -> std::io::Result<()> {
    use std::{env, fs, os::unix::process::CommandExt, path::Path, process};
    let exe = env::current_exe()?;
    if exe
        .parent()
        .is_some_and(|dir| dir.ends_with("Contents/MacOS"))
    {
        return Ok(());
    }
    let dir = Path::new(env!("OUT_DIR")).join("Sololab.app/Contents/MacOS");
    let temp = tempfile::tempdir_in(&dir)?;
    let staged = temp.path().join("sololab-desktop");
    if fs::hard_link(&exe, &staged).is_err() {
        fs::copy(&exe, &staged)?;
    }
    let binary = dir.join("sololab-desktop");
    fs::rename(staged, &binary)?;
    drop(temp);
    Err(process::Command::new(binary)
        .args(env::args_os().skip(1))
        .exec())
}
