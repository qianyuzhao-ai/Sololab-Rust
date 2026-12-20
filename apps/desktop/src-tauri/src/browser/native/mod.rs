//! Native macOS browser. The UI only gets typed operations and tab metadata.
//! CDP stays inside CEF; neither a debug port nor an arbitrary script IPC exists.
mod cdp;
pub(crate) mod commands;
mod diff;
mod downloads;
mod interaction;
mod library;
mod network;
mod policy;
mod profiles;
mod recording;
#[cfg(feature = "chromium-smoke")]
pub(crate) mod smoke;
mod tools;

use super::{allowed, BrowserManager, BrowserTabInfo};
use crate::commands::DesktopHostState;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    ffi::{c_char, c_void, CStr, CString},
    sync::RwLock,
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
        reply: extern "C" fn(i32, i32, bool, *const u8, usize),
        permit: extern "C" fn(*const u8, usize, i32) -> bool,
    ) -> bool;
    fn chromium_create(id: i32, group: i32, url: *const c_char, path: *const c_char) -> bool;
    fn chromium_command(id: i32, action: *const c_char, data: *const c_char) -> bool;
    fn chromium_layout(id: i32, x: f64, bottom: f64, width: f64, height: f64, dark: bool);
    fn chromium_can_exit() -> bool;
    fn chromium_stop();
}

pub(crate) fn setup(app: &tauri::App) -> Result<(), String> {
    let host = app.state::<DesktopHostState>();
    let store = host.store.lock().map_err(|_| "无法读取浏览器安全配置")?;
    ENGINE
        .set(Engine {
            app: app.handle().clone(),
            state: Default::default(),
            data_dir: store.root_dir().join(if cfg!(debug_assertions) {
                "browser-dev-v1"
            } else {
                "browser-v1"
            }),
            profiles: OnceLock::new(),
            policy: RwLock::new(store.browser_security()),
        })
        .map_err(|_| "浏览器已初始化".to_string())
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
        if let Some(files) = e.profiles.get() {
            if let Err(error) = files.library.flush() {
                tracing::warn!("{error}");
            }
            files.clear_scheduled();
        }
    }
}

pub(in crate::browser) enum SnapshotFor {
    Agent,
    Drawer,
    Text,
}

pub(in crate::browser) enum Profile {
    Workspace,
    Isolated,
    IsolatedPopup(i32),
}

#[derive(Clone, Serialize)]
#[cfg_attr(test, derive(Default))]
#[serde(rename_all = "camelCase")]
struct Page {
    id: String,
    workspace_id: Option<String>,
    session_id: Option<String>,
    inspector_id: Option<u32>,
    isolated: bool,
    url: String,
    title: String,
    loading: bool,
    recording: bool,
    back: bool,
    forward: bool,
    error: Option<String>,
    revision: u64,
    document_id: u64,
    zoom: u16,
    matches: Option<(u32, u32)>,
}

struct Tab {
    page: Page,
    workspace: String,
    project: String,
    group: i32,
    ready: bool,
    closing: bool,
    refs: HashMap<String, i64>,
    ui_refs: HashMap<String, i64>,
    recording: Option<recording::Recording>,
    baseline: Option<diff::Baseline>,
    next_ref: u64,
    logs: VecDeque<Value>,
    network: network::Network,
}

#[derive(Default)]
struct State {
    tabs: BTreeMap<i32, Tab>,
    next_id: i32,
    visible: Option<i32>,
    last_layout: u64,
    pending: HashMap<(i32, i32), Reply>,
    next_call: i32,
    downloads: VecDeque<downloads::Download>,
}

pub(crate) struct Engine {
    app: AppHandle,
    state: Mutex<State>,
    data_dir: std::path::PathBuf,
    profiles: OnceLock<profiles::Profiles>,
    policy: RwLock<sololab_storage::BrowserSecurityConfig>,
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
        self.app.state::<BrowserManager>().workspace(name)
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
        if self.profiles.get().is_some() {
            return Ok(());
        }
        let window = self
            .app
            .get_webview_window("main")
            .ok_or("找不到工作台窗口")?;
        let files = profiles::Profiles::new(&self.data_dir)?;
        let root =
            CString::new(files.root.as_os_str().as_encoded_bytes()).map_err(|e| e.to_string())?;
        let handle = window.ns_window().map_err(|e| e.to_string())?;
        if !unsafe {
            chromium_start(
                handle,
                root.as_ptr(),
                event,
                cdp::reply,
                policy::permit_request,
            )
        } {
            return Err("无法初始化 Chromium，请重新启动 SoloLab 或重新安装完整应用。".into());
        }
        self.profiles
            .set(files)
            .map_err(|_| "浏览器已初始化".to_owned())
    }

    fn with_tab<R>(&self, id: i32, read: impl FnOnce(&mut Tab) -> R) -> Result<R, String> {
        let mut state = self.state.lock().unwrap();
        let tab = state.tabs.get_mut(&id).filter(|t| !t.closing).ok_or(GONE)?;
        Ok(read(tab))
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
                    && !t.page.isolated
                    && t.page.session_id.as_deref() == Some(chat)
            })
            .map(|(&id, t)| BrowserTabInfo {
                id: t.page.id.clone(),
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
        profile: Profile,
        url: Option<&str>,
    ) -> Result<String, String> {
        if let Some(address) = url {
            self.authorize("navigate", Some(address))?;
        }
        if url.is_some_and(|u| !allowed(u)) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
        let url = url.unwrap_or("about:blank").to_owned();
        let workspace_name = name.to_owned();
        let id = self
            .main(move || {
                self.start()?;
                let address = CString::new(url.as_str()).map_err(|e| e.to_string())?;
                let isolated = !matches!(profile, Profile::Workspace);
                let project = profiles::project_key(&workspace_name, workspace.as_deref());
                let path = if isolated {
                    CString::default()
                } else {
                    self.profiles.get().ok_or(GONE)?.prepare(&project)?
                };
                let mut state = self.state.lock().unwrap();
                if let Some(panel) = inspector {
                    if let Some((&id, _)) = state.tabs.iter().find(|(_, t)| {
                        !t.closing
                            && t.page.isolated == isolated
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
                let group = match profile {
                    Profile::Isolated => id,
                    Profile::IsolatedPopup(group) => group,
                    Profile::Workspace => state
                        .tabs
                        .values()
                        .find(|t| {
                            t.workspace == workspace_name
                                && t.page.workspace_id == workspace
                                && !t.page.isolated
                                && !t.closing
                        })
                        .map_or(id, |t| t.group),
                };
                let page = Page {
                    id: format!("t{id}"),
                    workspace_id: workspace,
                    session_id: chat,
                    inspector_id: inspector,
                    isolated,
                    loading: url != "about:blank",
                    recording: false,
                    url,
                    title: String::new(),
                    error: None,
                    back: false,
                    forward: false,
                    revision: 0,
                    document_id: 0,
                    zoom: 100,
                    matches: None,
                };
                state.tabs.insert(
                    id,
                    Tab {
                        page: page.clone(),
                        workspace: workspace_name,
                        project,
                        group,
                        ready: false,
                        closing: false,
                        next_ref: 0,
                        refs: Default::default(),
                        ui_refs: Default::default(),
                        recording: None,
                        baseline: None,
                        logs: Default::default(),
                        network: Default::default(),
                    },
                );
                drop(state);
                if !unsafe { chromium_create(id, group, address.as_ptr(), path.as_ptr()) } {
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
        self.authorize("navigate", Some(url))?;
        if !allowed(url) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
        let id = key(tab)?;
        self.wait_ready(id, false).await?;
        {
            let mut state = self.state.lock().unwrap();
            let t = state.tabs.get_mut(&id).ok_or(GONE)?;
            t.refs.clear();
            t.ui_refs.clear();
            t.page.loading = true;
            t.page.error = None;
        }
        self.send(id, "navigate", url.into()).await
    }

    pub(in crate::browser) async fn close(&'static self, tab: &str) -> Result<(), String> {
        let id = key(tab)?;
        let (project, page) = {
            let mut state = self.state.lock().unwrap();
            let Some(t) = state.tabs.get_mut(&id) else {
                return Ok(());
            };
            if t.closing {
                return Ok(());
            }
            t.closing = true;
            (t.project.clone(), t.page.clone())
        };
        // Record the explicit close immediately so a following ⇧⌘T can
        // restore it. CEF shutdown bypasses this and leaves the open set intact.
        self.track(id, &project, &page, b"closed");
        self.send(id, "close", String::new()).await
    }
}

// CEF owns these pointers until the callback returns. Never send raw CDP messages
// to a webview, and only publish the state for this exact page.
extern "C" fn event(id: i32, kind: *const c_char, bytes: *const u8, len: usize) {
    let Some(e) = engine() else { return };
    let name = unsafe { CStr::from_ptr(kind) }.to_bytes();
    let data = unsafe { std::slice::from_raw_parts(bytes, len) };
    if name == b"download" {
        e.download_update(id, data);
        return;
    }
    if name == b"stopped" {
        // The last webview can be gone already (Tauri's onCloseRequested
        // calls destroy after the pending note writes have finished).
        tauri::async_runtime::spawn(async move {
            recording::flush().await;
            e.app.exit(0);
        });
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
            e.downloads_closed(id, &tab.page);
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
                t.ui_refs.clear();
            }
        }
        b"committed" | b"address" if allowed(&value) || value == "about:blank" => {
            if t.page.url != value {
                t.page.document_id += 1;
                t.refs.clear();
                t.ui_refs.clear();
                t.page.title.clear();
                t.page.url = value.into_owned();
            }
        }
        b"zoom" => t.page.zoom = value.parse().unwrap_or(100),
        b"matches" => {
            t.page.matches = value
                .split_once('/')
                .and_then(|(n, total)| Some((n.parse().ok()?, total.parse().ok()?)))
        }
        b"title" => t.page.title = value.chars().take(300).collect(),
        b"error" => t.page.error = Some(value.chars().take(256).collect()),
        b"popup" if allowed(&value) => {
            let page = t.page.clone();
            let name = t.workspace.clone();
            let address = value.into_owned();
            let profile = if page.isolated {
                Profile::IsolatedPopup(t.group)
            } else {
                Profile::Workspace
            };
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
                        profile,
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
    let project = t.project.clone();
    drop(state);
    e.track(id, &project, &page, name);
    e.emit("updated", &page);
}
