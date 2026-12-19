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
    sololab_desktop_lib::run()
}
