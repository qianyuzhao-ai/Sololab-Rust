//! Optional macOS browser. The UI only gets typed operations and tab metadata.
//! CDP stays inside CEF; neither a debug port nor an arbitrary script IPC exists.
mod cdp;
pub(crate) mod commands;
mod interaction;
#[cfg(feature = "chromium-smoke")]
pub(crate) mod smoke;

use super::{allowed, AgentBrowserManager, BrowserTabInfo};
use crate::commands::DesktopHostState;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    ffi::{c_char, c_void, CStr, CString},
    path::PathBuf,
    sync::{Mutex, OnceLock},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

const GONE: &str = "此标签页已关闭，请重新打开网页。";
const CHANNEL: &str = "sololab://native-browser";
static ENGINE: OnceLock<Engine> = OnceLock::new();
type Reply = oneshot::Sender<Result<Vec<u8>, String>>;

extern "C" {
    fn chromium_start(
        window: *mut c_void,
        root: *const c_char,
        callback: extern "C" fn(i32, *const c_char, *const u8, usize),
        debugging: bool,
        reply: extern "C" fn(i32, i32, bool, *const u8, usize),
    ) -> bool;
    fn chromium_create(id: i32, group: i32, url: *const c_char) -> bool;
    fn chromium_command(id: i32, action: *const c_char, data: *const c_char) -> bool;
    fn chromium_layout(id: i32, x: f64, bottom: f64, width: f64, height: f64);
    fn chromium_can_exit() -> bool;
    fn chromium_stop();
}

pub(crate) fn preference() -> PathBuf {
    sololab_storage::LocalStore::default_data_dir().join("chromium-preview-classic")
}

pub(crate) fn plugin(host: &DesktopHostState) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let enabled = !preference().exists();
    // A custom agent-browser policy must not silently become ineffective.
    let policy = host
        .store
        .lock()
        .map_or(true, |s| s.browser_security() != Default::default());
    let bundled = std::env::current_exe()
        .ok()
        .and_then(|p| {
            p.parent()?.parent().map(|dir| {
                dir.join("Frameworks/Chromium Embedded Framework.framework")
                    .is_dir()
            })
        })
        .unwrap_or(false);
    let reason = if policy {
        Some("已配置浏览器安全策略，继续使用原有引擎。")
    } else if !bundled {
        Some("未找到 Chromium 框架，请使用完整实验应用。")
    } else if std::env::var_os("SOLOLAB_CLASSIC_BROWSER").is_some() {
        Some("本次启动已指定使用原有引擎。")
    } else {
        None
    };
    let active = enabled && reason.is_none();
    let config = json!({"active":active, "enabled":enabled, "reason":reason});
    tauri::plugin::Builder::new("chromium-preview")
        .js_init_script(format!("Object.defineProperty(window, '__SOLOLAB_CHROMIUM__', {{value: Object.freeze({config})}});"))
        .setup(move |app, _| {
            if active {
                let _ = ENGINE.set(Engine { app: app.clone(), state: Default::default(), profile: Default::default() });
            }
            Ok(())
        }).build()
}

pub(crate) fn engine() -> Option<&'static Engine> {
    ENGINE.get()
}

pub(crate) fn prevent_exit() -> bool {
    engine().is_some() && !unsafe { chromium_can_exit() }
}

pub(crate) fn reset() {
    let Some(e) = engine() else { return };
    let ids: Vec<_> = e.state.lock().unwrap().tabs.keys().copied().collect();
    for id in ids {
        tauri::async_runtime::spawn(async move {
            let _ = e.close(&format!("t{id}")).await;
        });
    }
}

pub(crate) fn shutdown() {
    if let Some(e) = engine() {
        unsafe { chromium_stop() };
        e.profile.lock().unwrap().take();
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    id: String,
    workspace_id: Option<String>,
    session_id: Option<String>,
    inspector_id: Option<u32>,
    url: String,
    title: String,
    loading: bool,
    back: bool,
    forward: bool,
    error: Option<String>,
    revision: u64,
    document_id: u64,
}

struct Tab {
    page: Page,
    workspace: String,
    group: i32,
    ready: bool,
    closing: bool,
    refs: HashMap<String, i64>,
    next_ref: u64,
    logs: VecDeque<Value>,
    network: VecDeque<Value>,
}

#[derive(Default)]
struct State {
    tabs: BTreeMap<i32, Tab>,
    next_id: i32,
    visible: Option<i32>,
    last_layout: u64,
    pending: HashMap<(i32, i32), Reply>,
    next_call: i32,
}

pub(crate) struct Engine {
    app: AppHandle,
    state: Mutex<State>,
    profile: Mutex<Option<tempfile::TempDir>>,
}

fn key(id: &str) -> Result<i32, String> {
    id.strip_prefix('t')
        .and_then(|s| s.parse().ok())
        .filter(|n| *n > 0 && format!("t{n}") == id)
        .ok_or_else(|| GONE.to_owned())
}

impl Engine {
    fn emit(&self, kind: &str, page: &Page) {
        let _ = self
            .app
            .emit_to("main", CHANNEL, json!({"type":kind, "page":page}));
    }

    fn workspace(&self, name: &str) -> std::sync::Arc<super::automation::Workspace> {
        self.app.state::<AgentBrowserManager>().workspace(name)
    }

    async fn main<T: Send + 'static>(
        &'static self,
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let (send, recv) = oneshot::channel();
        self.app
            .run_on_main_thread(move || {
                let _ = send.send(work());
            })
            .map_err(|e| e.to_string())?;
        recv.await.map_err(|_| "浏览器窗口已关闭".to_string())?
    }

    // Executed on Tao's main thread on first use, never during normal app launch.
    fn start(&self) -> Result<(), String> {
        let mut profile = self.profile.lock().unwrap();
        if profile.is_some() {
            return Ok(());
        }
        let window = self
            .app
            .get_webview_window("main")
            .ok_or("找不到工作台窗口")?;
        let dir = tempfile::Builder::new()
            .prefix("sololab-preview-")
            .tempdir()
            .map_err(|e| e.to_string())?;
        let root =
            CString::new(dir.path().as_os_str().as_encoded_bytes()).map_err(|e| e.to_string())?;
        let handle = window.ns_window().map_err(|e| e.to_string())?;
        if !unsafe { chromium_start(handle, root.as_ptr(), event, false, cdp::reply) } {
            return Err("未能启动 Chromium。请在设置的「对话」中关闭原生浏览器后重启应用。".into());
        }
        *profile = Some(dir);
        Ok(())
    }

    fn page(&self, id: i32) -> Result<Page, String> {
        self.state
            .lock()
            .unwrap()
            .tabs
            .get(&id)
            .filter(|t| !t.closing)
            .map(|t| t.page.clone())
            .ok_or_else(|| GONE.into())
    }

    pub(super) fn has_page(&self, name: &str) -> bool {
        self.state
            .lock()
            .unwrap()
            .tabs
            .values()
            .any(|t| t.workspace == name && !t.closing && allowed(&t.page.url))
    }

    // Filter before handing any metadata to MCP. A user-created tab remains
    // associated with the originating chat even while its ACP connection restarts.
    pub(in crate::browser) fn tabs(
        &self,
        name: &str,
        workspace_id: Option<&str>,
        chat: &str,
    ) -> Vec<BrowserTabInfo> {
        let state = self.state.lock().unwrap();
        let mut tabs: Vec<_> = state
            .tabs
            .iter()
            .filter(|(_, t)| {
                t.workspace == name
                    && t.page.workspace_id.as_deref() == workspace_id
                    && !t.closing
                    && t.page.session_id.as_deref() == Some(chat)
            })
            .map(|(&id, t)| BrowserTabInfo {
                id: t.page.id.clone(),
                label: None,
                target_id: Some(format!("native{id}")),
                active: state.visible == Some(id),
                url: t.page.url.clone(),
                title: t.page.title.clone(),
            })
            .collect();
        if !tabs.iter().any(|t| t.active) {
            if let Some(last) = tabs.last_mut() {
                last.active = true;
            }
        }
        tabs
    }

    pub(in crate::browser) async fn open(
        &'static self,
        name: &str,
        workspace: Option<String>,
        chat: Option<String>,
        inspector: Option<u32>,
        url: Option<&str>,
    ) -> Result<String, String> {
        if url.is_some_and(|u| !allowed(u)) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
        let url = url.unwrap_or("about:blank").to_owned();
        let workspace_name = name.to_owned();
        let id = self
            .main(move || {
                self.start()?;
                let address = CString::new(url.as_str()).map_err(|e| e.to_string())?;
                let mut state = self.state.lock().unwrap();
                if let Some(panel) = inspector {
                    if let Some((&id, _)) = state.tabs.iter().find(|(_, t)| {
                        !t.closing
                            && t.page.inspector_id == Some(panel)
                            && t.workspace == workspace_name
                            && t.page.workspace_id == workspace
                            && t.page.session_id == chat
                    }) {
                        return Ok(id);
                    }
                }
                state.next_id += 1;
                let id = state.next_id;
                let group = state
                    .tabs
                    .values()
                    .find(|t| {
                        t.workspace == workspace_name
                            && t.page.workspace_id == workspace
                            && !t.closing
                    })
                    .map_or(id, |t| t.group);
                let page = Page {
                    id: format!("t{id}"),
                    workspace_id: workspace,
                    session_id: chat,
                    inspector_id: inspector,
                    loading: url != "about:blank",
                    url,
                    title: String::new(),
                    error: None,
                    back: false,
                    forward: false,
                    revision: 0,
                    document_id: 0,
                };
                state.tabs.insert(
                    id,
                    Tab {
                        page: page.clone(),
                        workspace: workspace_name,
                        group,
                        ready: false,
                        closing: false,
                        next_ref: 0,
                        refs: Default::default(),
                        logs: Default::default(),
                        network: Default::default(),
                    },
                );
                drop(state);
                if !unsafe { chromium_create(id, group, address.as_ptr()) } {
                    self.state.lock().unwrap().tabs.remove(&id);
                    return Err("未能创建 Chromium 标签页".into());
                }
                self.emit("opened", &page);
                Ok(id)
            })
            .await?;
        self.wait_ready(id, false).await?;
        Ok(format!("t{id}"))
    }

    pub(in crate::browser) async fn wait_loaded(&self, tab: &str) -> Result<(), String> {
        self.wait_ready(key(tab)?, true).await
    }

    async fn wait_ready(&self, id: i32, loaded: bool) -> Result<(), String> {
        tokio::time::timeout(Duration::from_secs(15), async {
            loop {
                {
                    let state = self.state.lock().unwrap();
                    let tab = state.tabs.get(&id).filter(|t| !t.closing).ok_or(GONE)?;
                    if tab.ready && (!loaded || !tab.page.loading) {
                        if loaded {
                            if let Some(message) = &tab.page.error {
                                return Err(message.clone());
                            }
                        }
                        return Ok(());
                    }
                }
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
        })
        .await
        .map_err(|_| "等待 Chromium 网页超时".to_owned())?
    }

    async fn send(
        &'static self,
        id: i32,
        action: &'static str,
        data: String,
    ) -> Result<(), String> {
        self.main(move || {
            // A close request can overtake a command queued on the UI thread.
            if action != "close" {
                self.page(id)?;
            }
            let payload = CString::new(data).map_err(|e| e.to_string())?;
            let action = CString::new(action).unwrap();
            if unsafe { chromium_command(id, action.as_ptr(), payload.as_ptr()) } {
                Ok(())
            } else {
                Err(GONE.into())
            }
        })
        .await
    }

    pub(in crate::browser) async fn navigate(
        &'static self,
        tab: &str,
        url: &str,
    ) -> Result<(), String> {
        if !allowed(url) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
        let id = key(tab)?;
        self.wait_ready(id, false).await?;
        {
            let mut state = self.state.lock().unwrap();
            let t = state.tabs.get_mut(&id).ok_or(GONE)?;
            t.refs.clear();
            t.page.loading = true;
            t.page.error = None;
        }
        self.send(id, "navigate", url.into()).await
    }

    pub(in crate::browser) async fn close(&'static self, tab: &str) -> Result<(), String> {
        let id = key(tab)?;
        {
            let mut state = self.state.lock().unwrap();
            let Some(t) = state.tabs.get_mut(&id) else {
                return Ok(());
            };
            if t.closing {
                return Ok(());
            }
            t.closing = true;
        }
        self.send(id, "close", String::new()).await
    }
}

// CEF owns these pointers until the callback returns. Never send raw CDP messages
// to a webview, and only publish the state for this exact page.
extern "C" fn event(id: i32, kind: *const c_char, bytes: *const u8, len: usize) {
    let Some(e) = engine() else { return };
    let name = unsafe { CStr::from_ptr(kind) }.to_bytes();
    let data = unsafe { std::slice::from_raw_parts(bytes, len) };
    if name == b"stopped" {
        // The last webview can be gone already (Tauri's onCloseRequested
        // calls destroy after the pending note writes have finished).
        e.app.exit(0);
        return;
    }
    if name.contains(&b'.') {
        e.diagnostic_event(id, name, data);
        return;
    }
    let value = String::from_utf8_lossy(data);
    let mut state = e.state.lock().unwrap();
    if name == b"closed" {
        if let Some(tab) = state.tabs.remove(&id) {
            if state.visible == Some(id) {
                state.visible = None;
            }
            state.pending.retain(|(target, _), _| *target != id);
            drop(state);
            e.emit("closed", &tab.page);
            e.workspace(&tab.workspace).remove_tab(&tab.page.id);
        }
        return;
    }
    let Some(t) = state.tabs.get_mut(&id).filter(|t| !t.closing) else {
        return;
    };
    match name {
        b"ready" => {
            t.ready = true;
            tauri::async_runtime::spawn(async move {
                // Subscribe only to the events used in the bounded, redacted
                // diagnostics buffer. Never retain headers, bodies or cookies.
                for method in ["Network.enable", "Runtime.enable"] {
                    let _ = e.cdp(id, method, json!({})).await;
                }
            });
        }
        b"loading" if len == 3 => {
            t.page.loading = data[0] == b'1';
            t.page.back = data[1] == b'1';
            t.page.forward = data[2] == b'1';
            if t.page.loading {
                t.page.error = None;
                t.page.document_id += 1;
                t.refs.clear();
            }
        }
        b"address" if allowed(&value) || value == "about:blank" => {
            if t.page.url != value {
                t.page.document_id += 1;
                t.refs.clear();
                t.page.title.clear();
                t.page.url = value.into_owned();
            }
        }
        b"title" => t.page.title = value.chars().take(300).collect(),
        b"error" => t.page.error = Some(value.chars().take(256).collect()),
        b"popup" if allowed(&value) => {
            let page = t.page.clone();
            let name = t.workspace.clone();
            let address = value.into_owned();
            drop(state);
            tauri::async_runtime::spawn(async move {
                let workspace = e.workspace(&name);
                let _lock = workspace.serial.lock().await;
                if e.page(id).is_err() {
                    return;
                }
                if let Ok(new_id) = e
                    .open(
                        &name,
                        page.workspace_id,
                        page.session_id,
                        None,
                        Some(&address),
                    )
                    .await
                {
                    let _ = e.app.emit_to(
                        "main",
                        CHANNEL,
                        json!({"type":"popup","source":page.id,"id":new_id}),
                    );
                }
            });
            return;
        }
        b"shortcut" => {
            drop(state);
            let _ = e.app.emit_to(
                "main",
                "sololab://native-browser-shortcut",
                json!({"id":format!("t{id}"),"key":value}),
            );
            return;
        }
        _ => return,
    }
    t.page.revision += 1;
    let page = t.page.clone();
    drop(state);
    e.emit("updated", &page);
}
