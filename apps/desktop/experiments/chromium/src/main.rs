use std::{
    ffi::{c_char, c_void, CString},
    io::{self, BufRead},
    thread,
};

use tauri::{Manager, RunEvent, WebviewWindow, WindowEvent};
use tiny_http::{Header, Method, Response, Server, StatusCode};

extern "C" {
    fn lab_prepare();
    fn lab_start(
        window: *mut c_void,
        port: u16,
        root: *const c_char,
        verify: bool,
        cdp: bool,
    ) -> bool;
    fn lab_layout(index: i32, x: f64, bottom: f64, width: f64, height: f64);
    fn lab_stop();
    fn lab_can_exit() -> bool;
    fn lab_probe(action: *const c_char);
}

// Two paths on the *same* origin make an accidental shared cookie jar observable.
// Only serve the bundled test page and assets. No filesystem or Tauri IPC access.
fn serve_fixtures(app: &tauri::App) -> io::Result<u16> {
    let server = Server::http("127.0.0.1:0").map_err(io::Error::other)?;
    let port = server.server_addr().to_ip().unwrap().port();
    let assets = app.asset_resolver();
    thread::spawn(move || {
        let policy = Header::from_bytes(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
        )
        .unwrap();
        for request in server.incoming_requests() {
            let path = match request.url() {
                "/a" | "/b" => "index.html",
                url if url.starts_with("/assets/") && !url.contains("..") && !url.contains('%') => {
                    url
                }
                _ => "",
            };
            if request.method() == &Method::Get && !path.is_empty() {
                if let Some(asset) = assets.get(path.to_owned()) {
                    let mime = Header::from_bytes("Content-Type", asset.mime_type).unwrap();
                    let response = Response::from_data(asset.bytes)
                        .with_header(mime)
                        .with_header(policy.clone());
                    let _ = request.respond(response);
                    continue;
                }
            }
            let _ = request.respond(Response::empty(StatusCode(404)));
        }
    });
    Ok(port)
}

#[tauri::command]
fn layout(
    window: WebviewWindow,
    project: String,
    x: f64,
    bottom: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let index = match project.as_str() {
        "a" => 0,
        "b" => 1,
        _ => return Err("unknown project".into()),
    };
    // AppKit views and CEF UI objects are confined to Tao's main thread.
    window
        .run_on_main_thread(move || unsafe { lab_layout(index, x, bottom, width, height) })
        .map_err(|e| e.to_string())
}

// Only an explicit --verify launch listens on stdin or enables the CDP port.
fn run_probes(window: WebviewWindow) -> tauri::Result<()> {
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        match line.as_str() {
            "quit" => break,
            "workbench" => window.eval_with_callback(
                r#"(() => {
                    const slot = document.getElementById('viewport').getBoundingClientRect();
                    const input = document.getElementById('host-input');
                    const box = input.getBoundingClientRect();
                    return { x: box.x + 10 - slot.x, y: box.y + box.height / 2 - slot.y,
                        focused: input === document.activeElement, typed: input.value === 'a',
                        dragging: document.documentElement.dataset.resizingPane === 'true' };
                })()"#,
                |state| println!("WORKBENCH {state}"),
            )?,
            "a" => window.eval("document.querySelector('[value=a]').click()")?,
            "b" => window.eval("document.querySelector('[value=b]').click()")?,
            _ => {
                if let Ok(action) = CString::new(line) {
                    window.run_on_main_thread(move || unsafe { lab_probe(action.as_ptr()) })?;
                }
            }
        }
    }
    window.close()
}

fn main() {
    unsafe { lab_prepare() }
    let verify = std::env::args().any(|arg| arg == "--verify");
    let cdp = std::env::args().any(|arg| arg == "--cdp");
    let profile = tempfile::Builder::new()
        .prefix("sololab-cef-")
        .tempdir()
        .expect("temporary CEF profile");
    let path = profile.path().to_owned();
    let mut profile = Some(profile);
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![layout])
        .setup(move |app| {
            let window = app.get_webview_window("main").unwrap();
            let port = serve_fixtures(app)?;
            let root = CString::new(path.as_os_str().as_encoded_bytes())?;
            if !unsafe { lab_start(window.ns_window()?, port, root.as_ptr(), verify, cdp) } {
                return Err("CEF initialization failed".into());
            }
            if verify {
                println!(
                    "READY {}",
                    serde_json::json!({"port": port, "profile": path})
                );
                thread::spawn(move || run_probes(window));
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("cannot build lab")
        .run(move |_, event| match event {
            RunEvent::WindowEvent {
                event: WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                if !unsafe { lab_can_exit() } {
                    api.prevent_close()
                }
            }
            RunEvent::ExitRequested { api, .. } => {
                if !unsafe { lab_can_exit() } {
                    api.prevent_exit()
                }
            }
            RunEvent::Exit => {
                unsafe { lab_stop() }
                // AppKit can exit directly after applicationWillTerminate.
                // Rust code following the event loop may never run in that path.
                if let Some(profile) = profile.take() {
                    if let Err(error) = profile.close() {
                        eprintln!("Could not remove temporary CEF profile: {error}");
                    }
                }
            }
            _ => {}
        });
}
