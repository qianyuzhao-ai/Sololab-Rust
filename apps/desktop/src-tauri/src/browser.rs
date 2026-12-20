//! `agent-browser` bridge for the right-sidebar browser pane.
//!
//! Spawns and manages `agent-browser` CLI commands per workspace session and bridges
//! each session's loopback WebSocket stream (without an `Origin` header, as required
//! by `agent-browser`'s loopback origin guard) to the frontend via Tauri Channels.

pub mod automation;
mod context;
#[cfg(sololab_chromium)]
pub(crate) mod native;

use crate::commands::DesktopHostState;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sololab_env::browser::{
    detect_agent_browser, install_agent_browser, resolve_agent_browser_binary,
    workspace_browser_session, AgentBrowserEnvStatus, AGENT_BROWSER_ARGS_ENV, STREAM_MAX_HEIGHT,
    STREAM_MAX_WIDTH, STREAM_QUALITY, STREAM_RETINA_ARGS,
};
use sololab_env::shell_path::resolve_login_shell_path;
use sololab_storage::BrowserSecurityConfig;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{ipc::Channel, State, Url};
use tokio::process::Command;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_tungstenite::{connect_async, tungstenite::Message};

const CLI_TIMEOUT: Duration = Duration::from_secs(25);

#[derive(Default)]
pub struct AgentBrowserManager {
    automation: Mutex<HashMap<String, std::sync::Arc<automation::Workspace>>>,
    streams: Mutex<HashMap<String, StreamHandle>>,
    managed_sessions: Mutex<HashSet<String>>,
    recordings: Mutex<HashMap<String, PathBuf>>,
    routes: Mutex<HashMap<String, Vec<BrowserNetworkRoute>>>,
    har_sessions: Mutex<HashSet<String>>,
    diff_baselines: Mutex<HashMap<String, PathBuf>>,
    security_env: Mutex<HashMap<String, String>>,
}

struct StreamHandle {
    session_name: String,
    outbound: mpsc::Sender<BrowserInput>,
    reader_task: JoinHandle<()>,
    writer_task: JoinHandle<()>,
}

impl StreamHandle {
    fn abort(self) {
        self.reader_task.abort();
        self.writer_task.abort();
    }
}

impl AgentBrowserManager {
    /// Detaches all active WebSocket preview streams without killing `agent-browser`
    /// daemons (safe for page reloads / Vite HMR).
    pub fn detach_all_streams(&self) {
        let handles = std::mem::take(&mut *self.streams.lock().unwrap());
        for (_, handle) in handles {
            handle.abort();
        }
    }

    /// Detaches all streams and closes any `agent-browser` sessions launched by Sololab.
    pub async fn close_all_sessions(&self) {
        self.detach_all_streams();
        let active_recordings: Vec<String> = {
            let mut guard = self.recordings.lock().unwrap();
            guard.drain().map(|(k, _)| k).collect()
        };
        let baseline_paths: Vec<PathBuf> = {
            let mut guard = self.diff_baselines.lock().unwrap();
            guard.drain().map(|(_, p)| p).collect()
        };
        self.routes.lock().unwrap().clear();
        self.har_sessions.lock().unwrap().clear();
        for path in baseline_paths {
            let _ = tokio::fs::remove_file(path).await;
        }
        let sessions: Vec<String> = {
            let mut guard = self.managed_sessions.lock().unwrap();
            guard.drain().collect()
        };
        if sessions.is_empty() && active_recordings.is_empty() {
            return;
        }
        let Some(binary) = resolve_agent_browser_binary() else {
            return;
        };
        let path_env = resolve_login_shell_path();
        for session in active_recordings {
            let _ = tokio::time::timeout(
                Duration::from_secs(3),
                Command::new(&binary)
                    .args(["--session", &session, "record", "stop"])
                    .env("PATH", &path_env)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status(),
            )
            .await;
        }
        for session in sessions {
            let _ = tokio::time::timeout(
                Duration::from_secs(3),
                Command::new(&binary)
                    .args(["--session", &session, "close"])
                    .env("PATH", &path_env)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status(),
            )
            .await;
        }
    }

    fn detach_streams_for_session(&self, session_name: &str) {
        let mut guard = self.streams.lock().unwrap();
        let ids: Vec<String> = guard
            .iter()
            .filter(|(_, h)| h.session_name == session_name)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            if let Some(handle) = guard.remove(&id) {
                handle.abort();
            }
        }
    }

    fn track_session(&self, session_name: &str) {
        self.managed_sessions
            .lock()
            .unwrap()
            .insert(session_name.to_string());
    }

    fn untrack_session(&self, session_name: &str) {
        self.managed_sessions.lock().unwrap().remove(session_name);
    }

    fn sync_security_env(&self, host: &DesktopHostState) {
        if let Ok(store) = host.store.lock() {
            *self.security_env.lock().unwrap() = store.browser_security_env();
        }
    }

    fn current_security_env(&self) -> HashMap<String, String> {
        self.security_env.lock().unwrap().clone()
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewportSpec {
    pub width: u32,
    pub height: u32,
    pub scale: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabInfo {
    #[serde(default, skip_serializing)]
    target_id: Option<String>,
    pub id: String,
    pub label: Option<String>,
    pub url: String,
    pub title: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserScreenshotPayload {
    pub data: String,
    pub mime_type: String,
    pub size: usize,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserRecordingState {
    pub active: bool,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct A11yViolationItem {
    pub id: String,
    pub impact: String,
    pub help: String,
    pub description: String,
    pub nodes_count: usize,
    pub targets: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserA11yReport {
    pub violations: Vec<A11yViolationItem>,
    pub incomplete_count: usize,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserVitalsReport {
    pub lcp_ms: Option<f64>,
    pub cls: Option<f64>,
    pub ttfb_ms: Option<f64>,
    pub fcp_ms: Option<f64>,
    pub inp_ms: Option<f64>,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserNetworkRequest {
    pub id: String,
    pub url: String,
    pub method: String,
    pub status: Option<u16>,
    pub error: Option<String>,
    pub resource_type: String,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserNetworkRoute {
    pub url_pattern: String,
    pub abort: bool,
    pub body: Option<String>,
    pub resource_type: Option<String>,
    pub allow_origin: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserDiffSnapshotResult {
    pub diff: String,
    pub changed: bool,
    pub additions: Option<usize>,
    pub removals: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserDiffScreenshotResult {
    pub diff_image_base64: Option<String>,
    pub mismatch_percent: Option<f64>,
    pub diff_pixels: Option<u64>,
    pub total_pixels: Option<u64>,
    pub changed: bool,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAttachResult {
    pub session_name: String,
    pub stream_port: u16,
    pub url: String,
    pub title: String,
    pub tabs: Vec<BrowserTabInfo>,
    pub recording: BrowserRecordingState,
    pub routes: Vec<BrowserNetworkRoute>,
    pub har_recording: bool,
    pub has_diff_baseline: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCommandResult {
    pub element: Option<Value>,
    pub diagnostics: Option<Value>,
    pub url: Option<String>,
    pub title: Option<String>,
    pub tabs: Option<Vec<BrowserTabInfo>>,
    pub notice: Option<String>,
    pub snapshot: Option<String>,
    pub errors: Option<Vec<String>>,
    pub screenshot: Option<BrowserScreenshotPayload>,
    pub recording: Option<BrowserRecordingState>,
    pub a11y: Option<BrowserA11yReport>,
    pub vitals: Option<BrowserVitalsReport>,
    pub network_requests: Option<Vec<BrowserNetworkRequest>>,
    pub network_routes: Option<Vec<BrowserNetworkRoute>>,
    pub har_recording: Option<bool>,
    pub diff_baseline_ready: Option<bool>,
    pub diff_snapshot: Option<BrowserDiffSnapshotResult>,
    pub diff_screenshot: Option<BrowserDiffScreenshotResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameMetadata {
    pub device_width: f64,
    pub device_height: f64,
    #[serde(default = "default_scale")]
    pub page_scale_factor: f64,
    #[serde(default)]
    pub offset_top: f64,
    #[serde(default)]
    pub scroll_offset_x: f64,
    #[serde(default)]
    pub scroll_offset_y: f64,
    #[serde(default)]
    pub timestamp: u64,
}

fn default_scale() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BrowserStreamEvent {
    Frame {
        seq: u64,
        data: String,
        metadata: FrameMetadata,
    },
    Tabs {
        tabs: Vec<BrowserTabInfo>,
    },
    Url {
        url: String,
        timestamp: u64,
    },
    Status {
        connected: bool,
        screencasting: bool,
        viewport_width: u32,
        viewport_height: u32,
    },
    Command {
        id: String,
        action: String,
        params: Value,
        timestamp: u64,
    },
    Result {
        id: String,
        action: String,
        success: bool,
        duration_ms: u64,
        timestamp: u64,
    },
    Console {
        level: String,
        text: String,
        timestamp: u64,
    },
    Error {
        message: String,
    },
    Disconnected {
        reason: String,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BrowserInput {
    Mouse {
        event_type: String,
        x: f64,
        y: f64,
        button: Option<String>,
        click_count: Option<u32>,
        delta_x: Option<f64>,
        delta_y: Option<f64>,
        modifiers: Option<u32>,
    },
    Keyboard {
        event_type: String,
        key: Option<String>,
        code: Option<String>,
        windows_virtual_key_code: Option<u32>,
        text: Option<String>,
        modifiers: Option<u32>,
    },
    Ack {
        seq: u64,
    },
    Config {
        max_fps: Option<u32>,
        pacing: Option<String>,
    },
}

impl BrowserInput {
    fn to_wire_json(&self) -> Value {
        match self {
            BrowserInput::Mouse {
                event_type,
                x,
                y,
                button,
                click_count,
                delta_x,
                delta_y,
                modifiers,
            } => {
                let mut obj = serde_json::Map::new();
                obj.insert("type".into(), json!("input_mouse"));
                obj.insert("eventType".into(), json!(event_type));
                obj.insert("x".into(), json!(x));
                obj.insert("y".into(), json!(y));
                if let Some(b) = button {
                    obj.insert("button".into(), json!(b));
                }
                if let Some(c) = click_count {
                    obj.insert("clickCount".into(), json!(c));
                }
                if let Some(dx) = delta_x {
                    obj.insert("deltaX".into(), json!(dx));
                }
                if let Some(dy) = delta_y {
                    obj.insert("deltaY".into(), json!(dy));
                }
                if let Some(m) = modifiers {
                    if *m != 0 {
                        obj.insert("modifiers".into(), json!(m));
                    }
                }
                Value::Object(obj)
            }
            BrowserInput::Keyboard {
                event_type,
                key,
                code,
                windows_virtual_key_code,
                text,
                modifiers,
            } => {
                let mut obj = serde_json::Map::new();
                obj.insert("type".into(), json!("input_keyboard"));
                obj.insert("eventType".into(), json!(event_type));
                if let Some(k) = key {
                    obj.insert("key".into(), json!(k));
                }
                if let Some(c) = code {
                    obj.insert("code".into(), json!(c));
                }
                if let Some(vk) = windows_virtual_key_code {
                    obj.insert("windowsVirtualKeyCode".into(), json!(vk));
                }
                if let Some(t) = text {
                    obj.insert("text".into(), json!(t));
                }
                if let Some(m) = modifiers {
                    if *m != 0 {
                        obj.insert("modifiers".into(), json!(m));
                    }
                }
                Value::Object(obj)
            }
            BrowserInput::Ack { seq } => json!({ "type": "ack", "seq": seq }),
            BrowserInput::Config { max_fps, pacing } => {
                let mut obj = serde_json::Map::new();
                obj.insert("type".into(), json!("config"));
                if let Some(fps) = max_fps {
                    obj.insert("maxFps".into(), json!(fps));
                }
                if let Some(p) = pacing {
                    obj.insert("pacing".into(), json!(p));
                }
                Value::Object(obj)
            }
        }
    }

    // CDP rejects long text in a single key event. Keep each committed string
    // together in the writer queue and never split a UTF-16 surrogate pair.
    fn wire_messages(&self) -> impl Iterator<Item = Value> + '_ {
        let chars = match self {
            Self::Keyboard {
                event_type,
                text: Some(text),
                ..
            } if event_type == "char" => Some(text.chars()),
            _ => None,
        };
        let single = chars.is_none().then(|| self.to_wire_json());
        single.into_iter().chain(
            chars
                .into_iter()
                .flatten()
                .map(|ch| json!({"type":"input_keyboard","eventType":"char","text":ch})),
        )
    }

    fn is_droppable(&self) -> bool {
        matches!(
            self,
            BrowserInput::Mouse { event_type, .. } if event_type == "mouseMoved"
        )
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BrowserCommand {
    Navigate {
        url: String,
    },
    Back,
    Forward,
    Reload,
    SetViewport {
        width: u32,
        height: u32,
        scale: Option<f64>,
    },
    ListTabs,
    NewTab {
        url: Option<String>,
    },
    SwitchTab {
        target: String,
    },
    CloseTab {
        target: Option<String>,
    },
    GetInfo,
    ExportPdf,
    CloseSession,
    Snapshot {
        interactive: bool,
        compact: bool,
        page: Option<context::Page>,
    },
    Highlight {
        selector: String,
    },
    GetErrors {
        clear: bool,
    },
    ClearConsole,
    InspectElement {
        point: Option<context::Point>,
        page: context::Page,
    },
    Diagnostics {
        source: context::Source,
        errors_only: bool,
        filter: Option<String>,
    },
    Screenshot {
        full_page: bool,
        page: Option<context::Page>,
    },
    RecordStart,
    RecordStop,
    AuditA11y,
    InspectVitals,
    NetworkRequests {
        filter: Option<String>,
        resource_type: Option<String>,
        clear: bool,
    },
    NetworkRouteAdd {
        url_pattern: String,
        abort: bool,
        body: Option<String>,
        resource_type: Option<String>,
        allow_origin: Option<String>,
    },
    NetworkRouteRemove {
        url_pattern: Option<String>,
    },
    NetworkHarStart,
    NetworkHarStop,
    DiffCaptureBaseline,
    DiffSnapshot,
    DiffScreenshot {
        threshold: Option<f64>,
    },
}

fn allowed(url: &str) -> bool {
    Url::parse(url).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

fn valid_session_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn require_session_name(name: &str) -> Result<(), String> {
    if valid_session_name(name) {
        Ok(())
    } else {
        Err("无效的浏览器会话名称".into())
    }
}

fn require_binary() -> Result<(PathBuf, String), String> {
    let path_env = resolve_login_shell_path();
    let binary = resolve_agent_browser_binary()
        .ok_or_else(|| "尚未安装 agent-browser，请先点击一键安装".to_string())?;
    Ok((binary, path_env))
}

async fn run_cli_json(
    manager: &AgentBrowserManager,
    session_name: &str,
    args: &[&str],
) -> Result<Value, String> {
    require_session_name(session_name)?;
    let (binary, path_env) = require_binary()?;
    let security_env = manager.current_security_env();
    let output = tokio::time::timeout(
        CLI_TIMEOUT,
        Command::new(&binary)
            .kill_on_drop(true)
            .arg("--session")
            .arg(session_name)
            .arg("--json")
            .args(args)
            .env("PATH", &path_env)
            .env("AGENT_BROWSER_HEADED", "0")
            .env(AGENT_BROWSER_ARGS_ENV, STREAM_RETINA_ARGS)
            .env("AGENT_BROWSER_STREAM_QUALITY", STREAM_QUALITY)
            .env("AGENT_BROWSER_STREAM_MAX_WIDTH", STREAM_MAX_WIDTH)
            .env("AGENT_BROWSER_STREAM_MAX_HEIGHT", STREAM_MAX_HEIGHT)
            .envs(&security_env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await
    .map_err(|_| {
        format!(
            "agent-browser {} 执行超时",
            args.first().copied().unwrap_or("")
        )
    })?
    .map_err(|e| format!("无法启动 agent-browser: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

    if let Ok(parsed) = serde_json::from_str::<Value>(&stdout) {
        if parsed.get("success").and_then(Value::as_bool) == Some(false) {
            let msg = parsed
                .get("error")
                .and_then(|e| {
                    e.as_str()
                        .or_else(|| e.get("message").and_then(Value::as_str))
                })
                .map(str::to_string)
                .unwrap_or_else(|| {
                    if !stderr.is_empty() {
                        stderr.clone()
                    } else {
                        "浏览器命令执行失败".into()
                    }
                });
            return Err(msg);
        }
        if output.status.success() {
            return Ok(parsed.get("data").cloned().unwrap_or(parsed));
        }
    }

    if !output.status.success() {
        let detail = if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            format!("agent-browser 退出码 {:?}", output.status.code())
        };
        return Err(detail);
    }

    Ok(Value::String(stdout))
}

#[derive(Debug, Default, PartialEq, Eq)]
struct StreamStatus {
    enabled: bool,
    port: Option<u16>,
    connected: bool,
    screencasting: bool,
}

fn parse_stream_status(value: &Value) -> StreamStatus {
    let root = value.get("data").unwrap_or(value);
    StreamStatus {
        enabled: root
            .get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        port: root
            .get("port")
            .and_then(Value::as_u64)
            .and_then(|p| u16::try_from(p).ok())
            .filter(|&p| p > 0),
        connected: root
            .get("connected")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        screencasting: root
            .get("screencasting")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    }
}

fn parse_tab_list(value: &Value) -> Vec<BrowserTabInfo> {
    let root = value.get("data").unwrap_or(value);
    let list = root
        .as_array()
        .or_else(|| root.get("tabs").and_then(Value::as_array));
    let Some(items) = list else {
        return Vec::new();
    };
    items
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            let id = item
                .get("id")
                .or_else(|| item.get("tabId"))
                .or_else(|| item.get("ref"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    item.get("index")
                        .and_then(Value::as_u64)
                        .map(|i| format!("t{}", i + 1))
                })
                .unwrap_or_else(|| format!("t{}", idx + 1));
            let label = item
                .get("label")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let url = item
                .get("url")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let title = item
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let active = item
                .get("active")
                .or_else(|| item.get("isActive"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            BrowserTabInfo {
                target_id: item["targetId"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
                id,
                label,
                url,
                title,
                active,
            }
        })
        .collect()
}

fn parse_ws_event(text: &str) -> Option<BrowserStreamEvent> {
    let value: Value = serde_json::from_str(text).ok()?;
    let kind = value.get("type")?.as_str()?;
    match kind {
        "frame" => {
            let seq = value.get("seq").and_then(Value::as_u64).unwrap_or(0);
            let data = value.get("data")?.as_str()?.to_string();
            let metadata: FrameMetadata =
                serde_json::from_value(value.get("metadata")?.clone()).ok()?;
            Some(BrowserStreamEvent::Frame {
                seq,
                data,
                metadata,
            })
        }
        "tabs" if value.get("tabs")?.is_array() => Some(BrowserStreamEvent::Tabs {
            tabs: parse_tab_list(&value),
        }),
        "url" => Some(BrowserStreamEvent::Url {
            url: value.get("url")?.as_str()?.to_string(),
            timestamp: value.get("timestamp").and_then(Value::as_u64).unwrap_or(0),
        }),
        "status" => Some(BrowserStreamEvent::Status {
            connected: value
                .get("connected")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            screencasting: value
                .get("screencasting")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            viewport_width: value
                .get("viewportWidth")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32,
            viewport_height: value
                .get("viewportHeight")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32,
        }),
        "command" => Some(BrowserStreamEvent::Command {
            id: value
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            action: value
                .get("action")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            params: match value["action"].as_str() {
                Some("fill" | "type" | "keyboard" | "eval") => Value::Null,
                _ => value.get("params").cloned().unwrap_or(Value::Null),
            },
            timestamp: value.get("timestamp").and_then(Value::as_u64).unwrap_or(0),
        }),
        "result" => Some(BrowserStreamEvent::Result {
            id: value
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            action: value
                .get("action")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            success: value
                .get("success")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            duration_ms: value
                .get("duration_ms")
                .or_else(|| value.get("durationMs"))
                .and_then(Value::as_u64)
                .unwrap_or(0),
            timestamp: value.get("timestamp").and_then(Value::as_u64).unwrap_or(0),
        }),
        "console" => Some(BrowserStreamEvent::Console {
            level: value
                .get("level")
                .and_then(Value::as_str)
                .unwrap_or("log")
                .to_string(),
            text: value
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            timestamp: value.get("timestamp").and_then(Value::as_u64).unwrap_or(0),
        }),
        "error" => Some(BrowserStreamEvent::Error {
            message: value
                .get("message")
                .or_else(|| value.get("error"))
                .and_then(Value::as_str)
                .unwrap_or("浏览器流错误")
                .to_string(),
        }),
        _ => None,
    }
}

// "tab" and "open" both start Chrome on a cold session. Only inspect
// the initial tab snapshot sent by an already connected stream.
async fn connected_stream_port(manager: &AgentBrowserManager, session: &str) -> Option<u16> {
    let result = run_cli_json(manager, session, &["stream", "status"])
        .await
        .ok()?;
    let status = parse_stream_status(&result);
    status.port.filter(|_| status.enabled && status.connected)
}

fn has_active_page(snapshot: &Value) -> bool {
    parse_tab_list(snapshot)
        .iter()
        .any(|tab| tab.active && allowed(&tab.url))
}

async fn probe_active_page(manager: &AgentBrowserManager, session: &str) -> Option<bool> {
    let port = connected_stream_port(manager, session).await?;
    let (mut stream, _) = connect_async(format!("ws://127.0.0.1:{port}/?pacing=ack&maxFps=1"))
        .await
        .ok()?;
    while let Some(message) = stream.next().await {
        if let Message::Text(text) = message.ok()? {
            let snapshot: Value = serde_json::from_str(&text).ok()?;
            if snapshot["type"] == "tabs" {
                let _ = stream.close(None).await;
                return Some(has_active_page(&snapshot));
            }
        }
    }
    None
}

#[tauri::command]
pub async fn browser_has_active_page(
    state: State<'_, DesktopHostState>,
    manager: State<'_, AgentBrowserManager>,
    session_name: String,
) -> Result<bool, String> {
    require_session_name(&session_name)?;
    #[cfg(sololab_chromium)]
    if let Some(engine) = native::engine() {
        return Ok(engine.has_page(&session_name));
    }
    manager.sync_security_env(&state);
    Ok(matches!(
        tokio::time::timeout(
            Duration::from_secs(3),
            probe_active_page(&manager, &session_name)
        )
        .await,
        Ok(Some(true))
    ))
}

async fn ensure_stream_port(
    manager: &AgentBrowserManager,
    session_name: &str,
    initial_url: Option<&str>,
) -> Result<u16, String> {
    if let Some(url) = initial_url {
        if !allowed(url) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
    }

    let current = run_cli_json(manager, session_name, &["stream", "status"])
        .await
        .ok()
        .map(|v| parse_stream_status(&v))
        .unwrap_or_default();

    if !current.connected || current.port.is_none() {
        manager.track_session(session_name);
        if let Some(url) = initial_url {
            run_cli_json(manager, session_name, &["open", url]).await?;
        } else {
            run_cli_json(manager, session_name, &["open"]).await?;
        }
    } else if let Some(url) = initial_url {
        run_cli_json(manager, session_name, &["open", url]).await?;
    }

    let status = run_cli_json(manager, session_name, &["stream", "status"])
        .await
        .map(|v| parse_stream_status(&v))
        .unwrap_or_default();

    if let Some(port) = status.port.filter(|_| status.enabled) {
        return Ok(port);
    }

    let enabled = run_cli_json(manager, session_name, &["stream", "enable"]).await?;
    if let Some(port) = parse_stream_status(&enabled).port {
        return Ok(port);
    }

    let retry = run_cli_json(manager, session_name, &["stream", "status"]).await?;
    parse_stream_status(&retry)
        .port
        .ok_or_else(|| "无法获取 agent-browser 实时画面端口".to_string())
}

// The tab list can still contain a URL placeholder after a document finishes
// loading. Only use the document title if both snapshots identify the same page.
fn tabs_with_document_title(batch: &Value) -> Vec<BrowserTabInfo> {
    let before = parse_tab_list(&batch[0]["result"]);
    let mut tabs = parse_tab_list(&batch[2]["result"]);
    if let Some(tab) = tabs.iter_mut().find(|t| t.active) {
        if before
            .iter()
            .any(|old| old.active && old.id == tab.id && old.url == tab.url)
        {
            if let Some(title) = batch[1]["result"]["title"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
            {
                tab.title = title.to_owned();
            }
        }
    }
    tabs
}

async fn fetch_session_info(
    manager: &AgentBrowserManager,
    session_name: &str,
) -> (String, String, Vec<BrowserTabInfo>) {
    // A single snapshot keeps the title and URL tied to the same active tab.
    let tabs = run_cli_json(manager, session_name, &["tab"])
        .await
        .map(|value| parse_tab_list(&value))
        .unwrap_or_default();
    if !tabs.is_empty() {
        manager.workspace(session_name).sync_tabs(&tabs);
    }
    let (url, title) = tabs
        .iter()
        .find(|tab| tab.active)
        .map(|tab| (tab.url.clone(), tab.title.clone()))
        .unwrap_or_default();
    (url, title, tabs)
}

async fn apply_viewport(
    manager: &AgentBrowserManager,
    session_name: &str,
    viewport: &ViewportSpec,
) -> Result<(), String> {
    let width = viewport.width.clamp(240, 3840).to_string();
    let height = viewport.height.clamp(200, 3840).to_string();
    if let Some(scale) = viewport.scale.filter(|s| s.is_finite() && *s > 0.0) {
        let clamped = format!("{:.2}", scale.clamp(1.0, 2.0));
        run_cli_json(
            manager,
            session_name,
            &["set", "viewport", &width, &height, &clamped],
        )
        .await?;
    } else {
        run_cli_json(manager, session_name, &["set", "viewport", &width, &height]).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_env_status() -> Result<AgentBrowserEnvStatus, String> {
    Ok(detect_agent_browser().await)
}

#[tauri::command]
pub async fn browser_install(install_chrome: bool) -> Result<AgentBrowserEnvStatus, String> {
    install_agent_browser(install_chrome)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn browser_resolve_session(
    state: State<'_, DesktopHostState>,
    workspace_id: Option<String>,
) -> Result<String, String> {
    let root_path = match workspace_id {
        Some(wid) => Some(
            state
                .store
                .lock()
                .map_err(|_| "无法读取项目配置".to_string())?
                .list_workspaces()
                .into_iter()
                .find(|w| w.id == wid)
                .ok_or_else(|| "找不到浏览器所属工作区".to_string())?
                .root_path,
        ),
        None => None,
    };
    Ok(workspace_browser_session(root_path.as_deref()))
}

#[tauri::command]
pub fn browser_get_security(
    state: State<'_, DesktopHostState>,
) -> Result<BrowserSecurityConfig, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "无法读取浏览器安全配置".to_string())?;
    Ok(store.browser_security())
}

#[tauri::command]
pub fn browser_set_security(
    state: State<'_, DesktopHostState>,
    manager: State<'_, AgentBrowserManager>,
    config: BrowserSecurityConfig,
) -> Result<BrowserSecurityConfig, String> {
    #[cfg(sololab_chromium)]
    if native::engine().is_some() {
        return Err("请先关闭原生 Chromium 并重新启动应用，再修改浏览器安全策略".into());
    }
    let saved = {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "无法写入浏览器安全配置".to_string())?;
        store
            .set_browser_security(config)
            .map_err(|e| e.to_string())?
    };
    manager.sync_security_env(&state);
    Ok(saved)
}

#[tauri::command]
pub async fn browser_attach(
    state: State<'_, DesktopHostState>,
    manager: State<'_, AgentBrowserManager>,
    tab_id: String,
    session_name: String,
    initial_url: Option<String>,
    existing_only: Option<bool>,
    viewport: Option<ViewportSpec>,
    on_event: Channel<BrowserStreamEvent>,
) -> Result<BrowserAttachResult, String> {
    require_session_name(&session_name)?;
    manager.sync_security_env(&state);

    let workspace = manager.workspace(&session_name);
    let _lock = workspace.serial.lock().await;
    // Each attach attempt has its own ID, including retries for the same UI pane.
    if let Some(prev) = manager.streams.lock().unwrap().remove(&tab_id) {
        prev.abort();
    }

    let url_arg = initial_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let port = if existing_only == Some(true) {
        connected_stream_port(&manager, &session_name)
            .await
            .ok_or("浏览器会话已结束")?
    } else {
        ensure_stream_port(&manager, &session_name, url_arg).await?
    };

    if let Some(vp) = viewport.as_ref() {
        let _ = apply_viewport(&manager, &session_name, vp).await;
    }

    let ws_url = format!("ws://127.0.0.1:{port}/?pacing=ack&maxFps=120");
    let (ws_stream, _) = connect_async(&ws_url)
        .await
        .map_err(|e| format!("连接浏览器实时流失败 ({ws_url}): {e}"))?;

    let (mut ws_sink, mut ws_reader) = ws_stream.split();
    let (tx, mut rx) = mpsc::channel::<BrowserInput>(128);

    let writer_task = tokio::spawn(async move {
        while let Some(input) = rx.recv().await {
            for payload in input.wire_messages() {
                if ws_sink
                    .send(Message::Text(payload.to_string().into()))
                    .await
                    .is_err()
                {
                    return;
                }
            }
        }
    });

    let channel = on_event.clone();
    let reader_task = tokio::spawn(async move {
        let mut disconnect_reason = "连接已关闭".to_string();
        while let Some(item) = ws_reader.next().await {
            match item {
                Ok(Message::Text(text)) => {
                    if let Some(event) = parse_ws_event(&text) {
                        if channel.send(event).is_err() {
                            return;
                        }
                    }
                }
                Ok(Message::Close(_)) => {
                    disconnect_reason = "浏览器流已断开".to_string();
                    break;
                }
                Ok(_) => {}
                Err(err) => {
                    disconnect_reason = format!("浏览器流异常断开: {err}");
                    break;
                }
            }
        }
        let _ = channel.send(BrowserStreamEvent::Disconnected {
            reason: disconnect_reason,
        });
    });

    {
        let mut streams = manager.streams.lock().unwrap();
        if let Some(prev) = streams.insert(
            tab_id,
            StreamHandle {
                session_name: session_name.clone(),
                outbound: tx,
                reader_task,
                writer_task,
            },
        ) {
            prev.abort();
        }
    }

    let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
    let recording_path = manager
        .recordings
        .lock()
        .unwrap()
        .get(&session_name)
        .map(|p| p.to_string_lossy().into_owned());
    let routes = manager
        .routes
        .lock()
        .unwrap()
        .get(&session_name)
        .cloned()
        .unwrap_or_default();
    let har_recording = manager.har_sessions.lock().unwrap().contains(&session_name);
    let has_diff_baseline = manager
        .diff_baselines
        .lock()
        .unwrap()
        .get(&session_name)
        .is_some_and(|p| p.is_file());
    Ok(BrowserAttachResult {
        session_name,
        stream_port: port,
        url,
        title,
        tabs,
        recording: BrowserRecordingState {
            active: recording_path.is_some(),
            path: recording_path,
        },
        routes,
        har_recording,
        has_diff_baseline,
    })
}

#[tauri::command]
pub fn browser_detach(
    manager: State<'_, AgentBrowserManager>,
    tab_id: String,
) -> Result<(), String> {
    if let Some(handle) = manager.streams.lock().unwrap().remove(&tab_id) {
        handle.abort();
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_input(
    manager: State<'_, AgentBrowserManager>,
    tab_id: String,
    input: BrowserInput,
) -> Result<(), String> {
    let sender = manager
        .streams
        .lock()
        .unwrap()
        .get(&tab_id)
        .map(|h| h.outbound.clone());
    let Some(tx) = sender else {
        return Ok(());
    };
    if input.is_droppable() {
        let _ = tx.try_send(input);
    } else {
        let _ = tx.send(input).await;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn pick_pdf_path(window: &tauri::Window) -> Result<Option<PathBuf>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
            use objc2_foundation::{MainThreadMarker, NSString};
            let picked = MainThreadMarker::new().and_then(|mtm| {
                let panel = NSSavePanel::savePanel(mtm);
                panel.setNameFieldStringValue(&NSString::from_str("page.pdf"));
                if panel.runModal() == NSModalResponseOK {
                    panel.URL().and_then(|u| u.to_file_path())
                } else {
                    None
                }
            });
            let _ = tx.send(picked);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|_| "保存对话框已取消".to_string())
}

#[cfg(not(target_os = "macos"))]
fn pick_pdf_path(_window: &tauri::Window) -> Result<Option<PathBuf>, String> {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or("无法定位下载目录")?;
    Ok(Some(base.join(format!(
        "sololab-page-{}.pdf",
        chrono::Utc::now().format("%Y%m%d-%H%M%S")
    ))))
}

fn default_recording_path() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join(format!(
        "sololab-recording-{}.webm",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    ))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

async fn screenshot(
    manager: &AgentBrowserManager,
    session: &str,
    full_page: bool,
    limit: Option<u64>,
) -> Result<BrowserScreenshotPayload, String> {
    struct Capture(PathBuf);
    impl Drop for Capture {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    let path =
        Capture(std::env::temp_dir().join(format!("sololab-browser-{}.png", uuid::Uuid::new_v4())));
    let mut args = vec!["screenshot"];
    if full_page {
        args.push("--full");
    }
    let file = path.0.to_string_lossy();
    args.push(&file);
    run_cli_json(manager, session, &args).await?;
    if let Some(limit) = limit {
        let size = tokio::fs::metadata(&path.0)
            .await
            .map_err(|e| e.to_string())?
            .len();
        if size > limit {
            return Err("截图过大，请缩小浏览器视口后重试".into());
        }
    }
    let bytes = tokio::fs::read(&path.0)
        .await
        .map_err(|e| format!("读取截图文件失败: {e}"))?;
    Ok(BrowserScreenshotPayload {
        data: encode_base64(&bytes),
        mime_type: "image/png".into(),
        size: bytes.len(),
        file_name: format!("browser-{}.png", chrono::Local::now().format("%H%M%S")),
    })
}

fn parse_snapshot_text(value: &Value) -> String {
    if let Some(s) = value.as_str() {
        return s.to_string();
    }
    let root = value.get("data").unwrap_or(value);
    for key in ["snapshot", "tree", "text", "output", "content"] {
        if let Some(s) = root.get(key).and_then(Value::as_str) {
            return s.to_string();
        }
    }
    serde_json::to_string_pretty(root).unwrap_or_default()
}

fn parse_errors_list(value: &Value) -> Vec<String> {
    if let Some(s) = value.as_str() {
        return s
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.eq_ignore_ascii_case("no errors"))
            .map(str::to_string)
            .collect();
    }
    let root = value.get("data").unwrap_or(value);
    let arr = root
        .as_array()
        .or_else(|| root.get("errors").and_then(Value::as_array));
    let Some(items) = arr else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            if let Some(s) = item.as_str() {
                let t = s.trim();
                return (!t.is_empty()).then(|| t.to_string());
            }
            let msg = item
                .get("message")
                .or_else(|| item.get("text"))
                .or_else(|| item.get("error"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())?;
            let loc = item
                .get("url")
                .or_else(|| item.get("source"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty());
            Some(match loc {
                Some(src) => format!("{msg} ({src})"),
                None => msg.to_string(),
            })
        })
        .collect()
}

fn parse_a11y_report(value: &Value) -> BrowserA11yReport {
    if let Some(s) = value.as_str() {
        return BrowserA11yReport {
            violations: Vec::new(),
            incomplete_count: 0,
            raw: Some(s.to_string()),
        };
    }
    let root = value.get("data").unwrap_or(value);
    let violations = root
        .get("violations")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|v| {
                    let id = v
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown")
                        .to_string();
                    let impact = v
                        .get("impact")
                        .and_then(Value::as_str)
                        .unwrap_or("minor")
                        .to_string();
                    let help = v
                        .get("help")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let description = v
                        .get("description")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let nodes = v.get("nodes").and_then(Value::as_array);
                    let nodes_count = nodes.map(Vec::len).unwrap_or(0);
                    let targets = nodes
                        .map(|list| {
                            list.iter()
                                .take(5)
                                .filter_map(|node| {
                                    node.get("target").map(|t| match t {
                                        Value::Array(parts) => parts
                                            .iter()
                                            .map(|p| match p {
                                                Value::String(s) => s.clone(),
                                                other => other.to_string(),
                                            })
                                            .collect::<Vec<_>>()
                                            .join(" >> "),
                                        Value::String(s) => s.clone(),
                                        other => other.to_string(),
                                    })
                                })
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    A11yViolationItem {
                        id,
                        impact,
                        help,
                        description,
                        nodes_count,
                        targets,
                    }
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let incomplete_count = root
        .get("incomplete")
        .and_then(Value::as_array)
        .map(Vec::len)
        .or_else(|| {
            root.get("incompleteCount")
                .and_then(Value::as_u64)
                .map(|n| n as usize)
        })
        .unwrap_or(0);

    let has_structured = root.get("violations").is_some() || root.get("incomplete").is_some();
    BrowserA11yReport {
        violations,
        incomplete_count,
        raw: if has_structured {
            None
        } else {
            serde_json::to_string_pretty(root).ok()
        },
    }
}

fn extract_metric_f64(root: &Value, keys: &[&str]) -> Option<f64> {
    let sources = [
        Some(root),
        root.get("metrics"),
        root.get("vitals"),
        root.get("webVitals"),
    ];
    for source in sources.into_iter().flatten() {
        for key in keys {
            let Some(val) = source.get(*key) else {
                continue;
            };
            if let Some(n) = val.as_f64() {
                return Some(n);
            }
            if let Some(n) = val
                .get("value")
                .or_else(|| val.get("ms"))
                .and_then(Value::as_f64)
            {
                return Some(n);
            }
        }
    }
    None
}

fn parse_vitals_report(value: &Value) -> BrowserVitalsReport {
    if let Some(s) = value.as_str() {
        return BrowserVitalsReport {
            lcp_ms: None,
            cls: None,
            ttfb_ms: None,
            fcp_ms: None,
            inp_ms: None,
            raw: Some(s.to_string()),
        };
    }
    let root = value.get("data").unwrap_or(value);
    let lcp_ms = extract_metric_f64(root, &["lcp", "LCP", "lcpMs", "lcp_ms"]);
    let cls = extract_metric_f64(root, &["cls", "CLS"]);
    let ttfb_ms = extract_metric_f64(root, &["ttfb", "TTFB", "ttfbMs", "ttfb_ms"]);
    let fcp_ms = extract_metric_f64(root, &["fcp", "FCP", "fcpMs", "fcp_ms"]);
    let inp_ms = extract_metric_f64(root, &["inp", "INP", "inpMs", "inp_ms"]);
    let any = lcp_ms.is_some()
        || cls.is_some()
        || ttfb_ms.is_some()
        || fcp_ms.is_some()
        || inp_ms.is_some();
    BrowserVitalsReport {
        lcp_ms,
        cls,
        ttfb_ms,
        fcp_ms,
        inp_ms,
        raw: if any {
            None
        } else {
            serde_json::to_string_pretty(root).ok()
        },
    }
}

fn default_har_path() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join(format!(
        "sololab-network-{}.har",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    ))
}

fn parse_network_requests(value: &Value) -> Vec<BrowserNetworkRequest> {
    let root = value.get("data").unwrap_or(value);
    let arr = root
        .as_array()
        .or_else(|| root.get("requests").and_then(Value::as_array));
    let Some(items) = arr else {
        return Vec::new();
    };
    items
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            let id = item
                .get("id")
                .or_else(|| item.get("requestId"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| format!("req-{idx}"));
            let url = item
                .get("url")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let method = item
                .get("method")
                .and_then(Value::as_str)
                .unwrap_or("GET")
                .to_uppercase();
            let status = item
                .get("status")
                .or_else(|| item.get("statusCode"))
                .and_then(Value::as_u64)
                .and_then(|s| u16::try_from(s).ok());
            let resource_type = item
                .get("resourceType")
                .or_else(|| item.get("type"))
                .and_then(Value::as_str)
                .unwrap_or("other")
                .to_string();
            let duration_ms = item
                .get("durationMs")
                .or_else(|| item.get("duration_ms"))
                .or_else(|| item.get("duration"))
                .and_then(Value::as_u64);
            BrowserNetworkRequest {
                error: item["error"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
                id,
                url,
                method,
                status,
                resource_type,
                duration_ms,
            }
        })
        .collect()
}

fn parse_diff_snapshot(value: &Value) -> BrowserDiffSnapshotResult {
    if let Some(s) = value.as_str() {
        let trimmed = s.trim();
        let additions = trimmed
            .lines()
            .filter(|l| l.starts_with('+') && !l.starts_with("+++"))
            .count();
        let removals = trimmed
            .lines()
            .filter(|l| l.starts_with('-') && !l.starts_with("---"))
            .count();
        return BrowserDiffSnapshotResult {
            diff: trimmed.to_string(),
            changed: !trimmed.is_empty() && (additions > 0 || removals > 0),
            additions: Some(additions),
            removals: Some(removals),
        };
    }
    let root = value.get("data").unwrap_or(value);
    let diff = root
        .get("diff")
        .or_else(|| root.get("text"))
        .or_else(|| root.get("output"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let additions = root
        .get("additions")
        .and_then(Value::as_u64)
        .map(|n| n as usize);
    let removals = root
        .get("removals")
        .and_then(Value::as_u64)
        .map(|n| n as usize);
    let changed = root
        .get("changed")
        .and_then(Value::as_bool)
        .unwrap_or_else(|| {
            additions.unwrap_or(0) > 0 || removals.unwrap_or(0) > 0 || !diff.trim().is_empty()
        });
    BrowserDiffSnapshotResult {
        diff,
        changed,
        additions,
        removals,
    }
}

fn parse_diff_screenshot_meta(
    value: &Value,
) -> (Option<f64>, Option<u64>, Option<u64>, bool, Option<String>) {
    if let Some(s) = value.as_str() {
        return (None, None, None, !s.trim().is_empty(), Some(s.to_string()));
    }
    let root = value.get("data").unwrap_or(value);
    let mismatch_percent = root
        .get("mismatchPercentage")
        .or_else(|| root.get("mismatchPercent"))
        .or_else(|| root.get("diffPercent"))
        .or_else(|| root.get("percentage"))
        .and_then(Value::as_f64);
    let diff_pixels = root
        .get("diffPixels")
        .or_else(|| root.get("differentPixels"))
        .or_else(|| root.get("mismatchedPixels"))
        .and_then(Value::as_u64);
    let total_pixels = root.get("totalPixels").and_then(Value::as_u64);
    let changed = root
        .get("changed")
        .and_then(Value::as_bool)
        .or_else(|| root.get("match").and_then(Value::as_bool).map(|m| !m))
        .unwrap_or_else(|| diff_pixels.unwrap_or(0) > 0 || mismatch_percent.unwrap_or(0.0) > 0.0);
    let raw = if mismatch_percent.is_none() && diff_pixels.is_none() {
        serde_json::to_string_pretty(root).ok()
    } else {
        None
    };
    (mismatch_percent, diff_pixels, total_pixels, changed, raw)
}

#[tauri::command]
pub async fn browser_command(
    window: tauri::Window,
    state: State<'_, DesktopHostState>,
    manager: State<'_, AgentBrowserManager>,
    session_name: String,
    command: BrowserCommand,
) -> Result<BrowserCommandResult, String> {
    require_session_name(&session_name)?;
    manager.sync_security_env(&state);
    // Keep UI tab changes out of MCP's switch-and-act critical section.
    let workspace = manager.workspace(&session_name);
    let _lock = workspace.serial.lock().await;
    match command {
        BrowserCommand::Navigate { url } => {
            if !allowed(&url) {
                return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
            }
            manager.track_session(&session_name);
            run_cli_json(&manager, &session_name, &["open", &url]).await?;
            let (cur_url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(if cur_url.is_empty() { url } else { cur_url }),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::Back => {
            run_cli_json(&manager, &session_name, &["back"]).await?;
            let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::Forward => {
            run_cli_json(&manager, &session_name, &["forward"]).await?;
            let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::Reload => {
            run_cli_json(&manager, &session_name, &["reload"]).await?;
            let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::SetViewport {
            width,
            height,
            scale,
        } => {
            apply_viewport(
                &manager,
                &session_name,
                &ViewportSpec {
                    width,
                    height,
                    scale,
                },
            )
            .await?;
            Ok(BrowserCommandResult::default())
        }
        BrowserCommand::ListTabs => {
            let value = run_cli_json(&manager, &session_name, &["tab"]).await?;
            let tabs = parse_tab_list(&value);
            workspace.sync_tabs(&tabs);
            Ok(BrowserCommandResult {
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::NewTab { url } => {
            if let Some(ref u) = url {
                if !allowed(u) {
                    return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
                }
                run_cli_json(&manager, &session_name, &["tab", "new", u]).await?;
            } else {
                run_cli_json(&manager, &session_name, &["tab", "new"]).await?;
            }
            let (cur_url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(cur_url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::SwitchTab { target } => {
            run_cli_json(&manager, &session_name, &["tab", &target]).await?;
            let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::CloseTab { target } => {
            if let Some(ref t) = target {
                run_cli_json(&manager, &session_name, &["tab", "close", t]).await?;
            } else {
                run_cli_json(&manager, &session_name, &["tab", "close"]).await?;
            }
            let (url, title, tabs) = fetch_session_info(&manager, &session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::GetInfo => {
            let mut tabs = run_cli_json(
                &manager,
                &session_name,
                &["batch", "tab", "get title", "tab"],
            )
            .await
            .map(|batch| tabs_with_document_title(&batch))
            .unwrap_or_default();
            if tabs.is_empty() {
                tabs = parse_tab_list(&run_cli_json(&manager, &session_name, &["tab"]).await?);
            }
            workspace.sync_tabs(&tabs);
            let active = tabs.iter().find(|tab| tab.active);
            Ok(BrowserCommandResult {
                url: active.map(|tab| tab.url.clone()),
                title: active.map(|tab| tab.title.clone()),
                tabs: Some(tabs),
                ..Default::default()
            })
        }
        BrowserCommand::ExportPdf => {
            let Some(path) = pick_pdf_path(&window)? else {
                return Ok(BrowserCommandResult::default());
            };
            let path_str = path.to_string_lossy().into_owned();
            run_cli_json(&manager, &session_name, &["pdf", &path_str]).await?;
            Ok(BrowserCommandResult {
                notice: Some(format!("已导出 PDF：{}", path.display())),
                ..Default::default()
            })
        }
        BrowserCommand::CloseSession => {
            let had_recording = manager
                .recordings
                .lock()
                .unwrap()
                .contains_key(&session_name);
            if had_recording {
                run_cli_json(&manager, &session_name, &["record", "stop"]).await?;
                manager.recordings.lock().unwrap().remove(&session_name);
            }
            let result = run_cli_json(&manager, &session_name, &["close"]).await?;
            if result.get("closed") == Some(&Value::Bool(false)) {
                return Err("浏览器会话未能关闭".into());
            }
            let baseline = manager.diff_baselines.lock().unwrap().remove(&session_name);
            if let Some(base) = baseline {
                let _ = tokio::fs::remove_file(base).await;
            }
            manager.routes.lock().unwrap().remove(&session_name);
            manager.har_sessions.lock().unwrap().remove(&session_name);
            manager.detach_streams_for_session(&session_name);
            manager.untrack_session(&session_name);
            workspace.reset();
            Ok(BrowserCommandResult {
                notice: Some("已停止当前浏览器会话".into()),
                recording: Some(BrowserRecordingState {
                    active: false,
                    path: None,
                }),
                network_routes: Some(Vec::new()),
                har_recording: Some(false),
                diff_baseline_ready: Some(false),
                ..Default::default()
            })
        }
        BrowserCommand::Snapshot {
            interactive,
            compact,
            page,
        } => {
            let mut args = vec!["snapshot"];
            if interactive {
                args.push("-i");
            }
            if compact {
                args.push("-c");
            }
            let val = context::on_page(
                &manager,
                &session_name,
                page.as_ref(),
                run_cli_json(&manager, &session_name, &args),
            )
            .await?;
            Ok(BrowserCommandResult {
                snapshot: Some(parse_snapshot_text(&val)),
                ..Default::default()
            })
        }
        BrowserCommand::Highlight { selector } => {
            let trimmed = selector.trim();
            if trimmed.is_empty() {
                return Err("选择器不能为空".into());
            }
            run_cli_json(&manager, &session_name, &["highlight", trimmed]).await?;
            Ok(BrowserCommandResult {
                notice: Some(format!("已高亮元素 {trimmed}")),
                ..Default::default()
            })
        }
        BrowserCommand::GetErrors { clear } => {
            let args: &[&str] = if clear {
                &["errors", "--clear"]
            } else {
                &["errors"]
            };
            let val = run_cli_json(&manager, &session_name, args).await?;
            Ok(BrowserCommandResult {
                errors: Some(if clear {
                    Vec::new()
                } else {
                    parse_errors_list(&val)
                }),
                ..Default::default()
            })
        }
        BrowserCommand::ClearConsole => {
            run_cli_json(&manager, &session_name, &["console", "--clear"]).await?;
            Ok(BrowserCommandResult::default())
        }
        BrowserCommand::Screenshot { full_page, page } => Ok(BrowserCommandResult {
            screenshot: Some(
                context::on_page(
                    &manager,
                    &session_name,
                    page.as_ref(),
                    screenshot(&manager, &session_name, full_page, None),
                )
                .await?,
            ),
            ..Default::default()
        }),
        BrowserCommand::InspectElement { point, page } => {
            let element = context::inspect(&manager, &session_name, point, &page).await?;
            Ok(BrowserCommandResult {
                element: Some(element),
                ..Default::default()
            })
        }
        BrowserCommand::Diagnostics {
            source,
            errors_only,
            filter,
        } => {
            let diagnostics = context::diagnostics(
                &manager,
                &session_name,
                source,
                errors_only,
                filter.as_deref(),
            )
            .await?;
            Ok(BrowserCommandResult {
                diagnostics: Some(diagnostics),
                ..Default::default()
            })
        }
        BrowserCommand::RecordStart => {
            let path = default_recording_path();
            if let Some(parent) = path.parent() {
                let _ = tokio::fs::create_dir_all(parent).await;
            }
            let path_str = path.to_string_lossy().into_owned();
            run_cli_json(&manager, &session_name, &["record", "start", &path_str]).await?;
            manager
                .recordings
                .lock()
                .unwrap()
                .insert(session_name.clone(), path.clone());
            Ok(BrowserCommandResult {
                recording: Some(BrowserRecordingState {
                    active: true,
                    path: Some(path_str),
                }),
                notice: Some("开始录制浏览器视频…".into()),
                ..Default::default()
            })
        }
        BrowserCommand::RecordStop => {
            run_cli_json(&manager, &session_name, &["record", "stop"]).await?;
            let saved = manager
                .recordings
                .lock()
                .unwrap()
                .remove(&session_name)
                .map(|p| p.to_string_lossy().into_owned());
            Ok(BrowserCommandResult {
                recording: Some(BrowserRecordingState {
                    active: false,
                    path: saved.clone(),
                }),
                notice: Some(match saved {
                    Some(p) => format!("录屏已保存：{p}"),
                    None => "已停止录屏".into(),
                }),
                ..Default::default()
            })
        }
        BrowserCommand::AuditA11y => {
            let val = run_cli_json(&manager, &session_name, &["a11y"]).await?;
            Ok(BrowserCommandResult {
                a11y: Some(parse_a11y_report(&val)),
                ..Default::default()
            })
        }
        BrowserCommand::InspectVitals => {
            let val = run_cli_json(&manager, &session_name, &["vitals"]).await?;
            Ok(BrowserCommandResult {
                vitals: Some(parse_vitals_report(&val)),
                ..Default::default()
            })
        }
        BrowserCommand::NetworkRequests {
            filter,
            resource_type,
            clear,
        } => {
            let mut args: Vec<String> = vec!["network".into(), "requests".into()];
            if clear {
                args.push("--clear".into());
            } else {
                if let Some(f) = filter.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    args.push("--filter".into());
                    args.push(f.to_string());
                }
                if let Some(t) = resource_type
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    args.push("--type".into());
                    args.push(t.to_string());
                }
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let val = run_cli_json(&manager, &session_name, &refs).await?;
            Ok(BrowserCommandResult {
                network_requests: Some(if clear {
                    Vec::new()
                } else {
                    parse_network_requests(&val)
                }),
                ..Default::default()
            })
        }
        BrowserCommand::NetworkRouteAdd {
            url_pattern,
            abort,
            body,
            resource_type,
            allow_origin,
        } => {
            let pattern = url_pattern.trim().to_string();
            if pattern.is_empty() {
                return Err("URL 匹配模式不能为空".into());
            }
            let mut args: Vec<String> = vec!["network".into(), "route".into(), pattern.clone()];
            if abort {
                args.push("--abort".into());
            } else if let Some(ref b) = body {
                args.push("--body".into());
                args.push(b.clone());
            }
            if let Some(rt) = resource_type
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                args.push("--resource-type".into());
                args.push(rt.to_string());
            }
            if let Some(ao) = allow_origin
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                args.push("--allow-origin".into());
                args.push(ao.to_string());
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            run_cli_json(&manager, &session_name, &refs).await?;

            let route = BrowserNetworkRoute {
                url_pattern: pattern.clone(),
                abort,
                body,
                resource_type: resource_type
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                allow_origin: allow_origin
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
            };
            let routes = {
                let mut map = manager.routes.lock().unwrap();
                let list = map.entry(session_name.clone()).or_default();
                list.retain(|r| r.url_pattern != pattern);
                list.push(route);
                list.clone()
            };
            Ok(BrowserCommandResult {
                network_routes: Some(routes),
                notice: Some(format!("已添加网络规则：{pattern}")),
                ..Default::default()
            })
        }
        BrowserCommand::NetworkRouteRemove { url_pattern } => {
            if let Some(pattern) = url_pattern
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                run_cli_json(&manager, &session_name, &["network", "unroute", pattern]).await?;
                let routes = {
                    let mut map = manager.routes.lock().unwrap();
                    let list = map.entry(session_name.clone()).or_default();
                    list.retain(|r| r.url_pattern != pattern);
                    list.clone()
                };
                Ok(BrowserCommandResult {
                    network_routes: Some(routes),
                    notice: Some(format!("已移除网络规则：{pattern}")),
                    ..Default::default()
                })
            } else {
                run_cli_json(&manager, &session_name, &["network", "unroute"]).await?;
                manager.routes.lock().unwrap().remove(&session_name);
                Ok(BrowserCommandResult {
                    network_routes: Some(Vec::new()),
                    notice: Some("已清空全部网络规则".into()),
                    ..Default::default()
                })
            }
        }
        BrowserCommand::NetworkHarStart => {
            run_cli_json(&manager, &session_name, &["network", "har", "start"]).await?;
            manager
                .har_sessions
                .lock()
                .unwrap()
                .insert(session_name.clone());
            Ok(BrowserCommandResult {
                har_recording: Some(true),
                notice: Some("已开始记录 HAR 网络流量…".into()),
                ..Default::default()
            })
        }
        BrowserCommand::NetworkHarStop => {
            let path = default_har_path();
            if let Some(parent) = path.parent() {
                let _ = tokio::fs::create_dir_all(parent).await;
            }
            let path_str = path.to_string_lossy().into_owned();
            run_cli_json(
                &manager,
                &session_name,
                &["network", "har", "stop", &path_str],
            )
            .await?;
            manager.har_sessions.lock().unwrap().remove(&session_name);
            Ok(BrowserCommandResult {
                har_recording: Some(false),
                notice: Some(format!("HAR 已导出：{path_str}")),
                ..Default::default()
            })
        }
        BrowserCommand::DiffCaptureBaseline => {
            let snap_val = run_cli_json(&manager, &session_name, &["snapshot", "-i", "-c"]).await?;
            let baseline_path = std::env::temp_dir().join(format!(
                "sololab-diff-baseline-{}-{}.png",
                session_name,
                uuid::Uuid::new_v4()
            ));
            let base_str = baseline_path.to_string_lossy().into_owned();
            if let Err(err) =
                run_cli_json(&manager, &session_name, &["screenshot", &base_str]).await
            {
                let _ = tokio::fs::remove_file(&baseline_path).await;
                return Err(err);
            }
            let prev = manager
                .diff_baselines
                .lock()
                .unwrap()
                .insert(session_name.clone(), baseline_path);
            if let Some(old) = prev {
                let _ = tokio::fs::remove_file(old).await;
            }
            Ok(BrowserCommandResult {
                snapshot: Some(parse_snapshot_text(&snap_val)),
                diff_baseline_ready: Some(true),
                notice: Some("已记录当前页面为对比基准（快照 + 视觉图）".into()),
                ..Default::default()
            })
        }
        BrowserCommand::DiffSnapshot => {
            let val = run_cli_json(&manager, &session_name, &["diff", "snapshot"]).await?;
            Ok(BrowserCommandResult {
                diff_snapshot: Some(parse_diff_snapshot(&val)),
                ..Default::default()
            })
        }
        BrowserCommand::DiffScreenshot { threshold } => {
            let baseline = manager
                .diff_baselines
                .lock()
                .unwrap()
                .get(&session_name)
                .cloned()
                .filter(|p| p.is_file())
                .ok_or_else(|| "请先点击「设为基准」捕获视觉基准图".to_string())?;
            let diff_out =
                std::env::temp_dir().join(format!("sololab-diff-out-{}.png", uuid::Uuid::new_v4()));
            let base_str = baseline.to_string_lossy().into_owned();
            let out_str = diff_out.to_string_lossy().into_owned();
            let mut args: Vec<String> = vec![
                "diff".into(),
                "screenshot".into(),
                "--baseline".into(),
                base_str,
                "--output".into(),
                out_str,
            ];
            if let Some(t) = threshold.filter(|v| v.is_finite()) {
                args.push("--threshold".into());
                args.push(format!("{:.2}", t.clamp(0.0, 1.0)));
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let val = match run_cli_json(&manager, &session_name, &refs).await {
                Ok(v) => v,
                Err(err) => {
                    let _ = tokio::fs::remove_file(&diff_out).await;
                    return Err(err);
                }
            };
            let diff_image_base64 = tokio::fs::read(&diff_out)
                .await
                .ok()
                .filter(|b| !b.is_empty())
                .map(|bytes| encode_base64(&bytes));
            let _ = tokio::fs::remove_file(&diff_out).await;
            let (mismatch_percent, diff_pixels, total_pixels, changed, raw) =
                parse_diff_screenshot_meta(&val);
            Ok(BrowserCommandResult {
                diff_screenshot: Some(BrowserDiffScreenshotResult {
                    diff_image_base64,
                    mismatch_percent,
                    diff_pixels,
                    total_pixels,
                    changed,
                    raw,
                }),
                ..Default::default()
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_limits_navigation_to_web_pages() {
        assert!(allowed("http://localhost:5173/foo"));
        assert!(allowed("https://example.org"));
        for url in [
            "file:///etc/hosts",
            "tauri://localhost",
            "javascript:alert(1)",
            "data:text/html,hello",
            "https://user:pass@example.org",
        ] {
            assert!(!allowed(url));
        }
    }

    #[tokio::test]
    #[ignore = "requires agent-browser and Chrome"]
    async fn auto_reveal_probes_existing_pages_without_launching_chrome() {
        let manager = AgentBrowserManager::default();
        let session = format!("sololab-probe-{}", std::process::id());
        let cold = probe_active_page(&manager, &session).await;
        let status = connected_stream_port(&manager, &session).await;
        let blank = run_cli_json(&manager, &session, &["open"]).await;
        let empty_page = probe_active_page(&manager, &session).await;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            use std::io::{Read, Write};
            if let Ok((mut stream, _)) = listener.accept() {
                let _ = stream.read(&mut [0; 4096]);
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                );
            }
        });
        let opened = run_cli_json(&manager, &session, &["open", &url]).await;
        let active = probe_active_page(&manager, &session).await;
        let _ = run_cli_json(&manager, &session, &["close"]).await;
        assert_eq!((cold, status), (None, None));
        blank.unwrap();
        assert_eq!(empty_page, Some(false));
        opened.unwrap();
        assert_eq!(active, Some(true));
    }

    #[test]
    fn auto_reveal_requires_an_active_web_page() {
        for url in [
            "about:blank",
            "",
            "chrome-error://chromewebdata/",
            "file:///tmp/test",
        ] {
            assert!(!has_active_page(&json!({"tabs":[
                {"active":true, "url":url},
                {"active":false, "url":"https://example.org/"}
            ]})));
        }
        assert!(has_active_page(
            &json!({"tabs":[{"active":true, "url":"http://localhost:1420/"}]})
        ));
        assert!(!has_active_page(&json!({"tabs":[]})));
    }

    #[test]
    fn validates_session_names() {
        assert!(valid_session_name("sololab-default"));
        assert!(valid_session_name("sololab-my_app-a1b2c3d4"));
        assert!(!valid_session_name(""));
        assert!(!valid_session_name("../evil"));
        assert!(!valid_session_name("has space"));
    }

    #[test]
    fn serializes_ws_input_messages() {
        let click = BrowserInput::Mouse {
            event_type: "mousePressed".into(),
            x: 120.5,
            y: 240.0,
            button: Some("left".into()),
            click_count: Some(1),
            delta_x: None,
            delta_y: None,
            modifiers: Some(0),
        };
        assert_eq!(
            click.to_wire_json(),
            json!({
                "type": "input_mouse",
                "eventType": "mousePressed",
                "x": 120.5,
                "y": 240.0,
                "button": "left",
                "clickCount": 1
            })
        );

        let ack = BrowserInput::Ack { seq: 42 };
        assert_eq!(ack.to_wire_json(), json!({ "type": "ack", "seq": 42 }));

        // Verify camelCase IPC payloads from TypeScript deserialize cleanly
        let parsed_mouse: BrowserInput = serde_json::from_value(json!({
            "type": "mouse",
            "eventType": "mousePressed",
            "x": 100.0,
            "y": 200.0,
            "button": "left",
            "clickCount": 1,
            "modifiers": 0
        }))
        .unwrap();
        assert_eq!(parsed_mouse.to_wire_json()["eventType"], "mousePressed");

        let parsed_wheel: BrowserInput = serde_json::from_value(json!({
            "type": "mouse",
            "eventType": "mouseWheel",
            "x": 50.0,
            "y": 60.0,
            "deltaX": 0.0,
            "deltaY": 120.0
        }))
        .unwrap();
        assert_eq!(parsed_wheel.to_wire_json()["deltaY"], 120.0);

        let parsed_key: BrowserInput = serde_json::from_value(json!({
            "type": "keyboard",
            "eventType": "char",
            "text": "你好"
        }))
        .unwrap();
        assert_eq!(parsed_key.to_wire_json()["text"], "你好");

        let parsed_cfg: BrowserInput = serde_json::from_value(json!({
            "type": "config",
            "maxFps": 120,
            "pacing": "ack"
        }))
        .unwrap();
        assert_eq!(parsed_cfg.to_wire_json()["maxFps"], 120);

        let parsed_cmd: BrowserCommand = serde_json::from_value(json!({
            "type": "screenshot",
            "fullPage": true
        }))
        .unwrap();
        assert!(matches!(
            parsed_cmd,
            BrowserCommand::Screenshot {
                full_page: true,
                page: None
            }
        ));

        let parsed_route: BrowserCommand = serde_json::from_value(json!({
            "type": "networkRouteAdd",
            "urlPattern": "**/api/**",
            "abort": false,
            "body": "{}",
            "resourceType": "fetch",
            "allowOrigin": "https://example.com"
        }))
        .unwrap();
        assert!(matches!(
            parsed_route,
            BrowserCommand::NetworkRouteAdd { .. }
        ));

        let stream_evt = serde_json::to_value(BrowserStreamEvent::Result {
            id: "r1".into(),
            action: "click".into(),
            success: true,
            duration_ms: 45,
            timestamp: 100,
        })
        .unwrap();
        assert_eq!(stream_evt["durationMs"], 45);
    }

    #[test]
    fn parses_stream_status_and_ws_events() {
        let status = parse_stream_status(&json!({
            "success": true,
            "data": { "enabled": true, "port": 9223, "connected": true, "screencasting": true }
        }));
        assert_eq!(
            status,
            StreamStatus {
                enabled: true,
                port: Some(9223),
                connected: true,
                screencasting: true,
            }
        );

        let frame = parse_ws_event(
            r#"{"type":"frame","seq":7,"data":"abc","metadata":{"deviceWidth":800,"deviceHeight":600,"pageScaleFactor":1,"timestamp":1234}}"#,
        );
        assert!(matches!(
            frame,
            Some(BrowserStreamEvent::Frame { seq: 7, .. })
        ));

        let url = parse_ws_event(r#"{"type":"url","url":"https://example.com","timestamp":99}"#);
        assert!(matches!(
            url,
            Some(BrowserStreamEvent::Url { ref url, .. }) if url == "https://example.com"
        ));
    }

    #[test]
    fn sends_committed_text_in_order_and_preserves_virtual_keys() {
        let input: BrowserInput = serde_json::from_value(
            json!({"type":"keyboard","eventType":"char","text":"rust中文😀"}),
        )
        .unwrap();
        let chars: Vec<_> = input
            .wire_messages()
            .map(|m| m["text"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(chars, ["r", "u", "s", "t", "中", "文", "😀"]);
        let key: BrowserInput = serde_json::from_value(json!({"type":"keyboard","eventType":"keyDown","key":"Enter","windowsVirtualKeyCode":13})).unwrap();
        assert_eq!(
            key.wire_messages().next().unwrap()["windowsVirtualKeyCode"],
            13
        );
    }

    #[test]
    fn only_merges_title_for_stable_active_page() {
        let list = json!({"result":{"tabs":[{"tabId":"t1","active":true,"url":"https://example.org/","title":"example.org"}]}});
        let mut batch = json!([list, {"result":{"title":"Example"}}, list]);
        assert_eq!(tabs_with_document_title(&batch)[0].title, "Example");
        batch[2]["result"]["tabs"][0]["url"] = json!("https://example.org/b");
        assert_eq!(tabs_with_document_title(&batch)[0].title, "example.org");
        batch[2]["result"]["tabs"][0]["tabId"] = json!("t2");
        assert_eq!(tabs_with_document_title(&batch)[0].title, "example.org");
    }

    #[test]
    fn forwards_stream_tabs_with_stable_ids_and_active_state() {
        let event = parse_ws_event(r#"{"type":"tabs","tabs":[{"tabId":"t7","active":false},{"tabId":"t9","active":true,"url":"https://example.com","title":"Example"}]}"#).unwrap();
        let wire = serde_json::to_value(event).unwrap();
        assert_eq!(wire["type"], "tabs");
        assert_eq!(wire["tabs"][0]["id"], "t7");
        assert_eq!(wire["tabs"][1]["id"], "t9");
        assert_eq!(wire["tabs"][1]["active"], true);
        assert_eq!(wire["tabs"][1]["title"], "Example");
        assert!(parse_ws_event(r#"{"type":"tabs","tabs":null}"#).is_none());
    }

    #[test]
    fn parses_tab_list_formats() {
        let tabs = parse_tab_list(&json!({
            "tabs": [
                { "id": "t1", "label": "app", "url": "http://localhost:3000", "title": "App", "active": true },
                { "id": "t2", "url": "https://example.com", "title": "Example", "active": false }
            ]
        }));
        assert_eq!(tabs.len(), 2);
        assert_eq!(tabs[0].id, "t1");
        assert_eq!(tabs[0].label.as_deref(), Some("app"));
        assert!(tabs[0].active);
        assert_eq!(tabs[1].id, "t2");
    }

    #[test]
    fn encodes_standard_base64() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn parses_snapshot_errors_a11y_and_vitals() {
        assert_eq!(
            parse_snapshot_text(&json!({ "snapshot": "- button \"Save\" [ref=e1]" })),
            "- button \"Save\" [ref=e1]"
        );

        assert_eq!(
            parse_errors_list(&json!({
                "errors": [
                    { "message": "ReferenceError: x is not defined", "url": "app.js:12" },
                    "TypeError: boom"
                ]
            })),
            vec![
                "ReferenceError: x is not defined (app.js:12)".to_string(),
                "TypeError: boom".to_string()
            ]
        );

        let a11y = parse_a11y_report(&json!({
            "violations": [
                {
                    "id": "color-contrast",
                    "impact": "serious",
                    "help": "Elements must meet minimum color contrast ratio thresholds",
                    "description": "Low contrast",
                    "nodes": [{ "target": ["#submit"] }]
                }
            ],
            "incomplete": [{ "id": "image-alt" }]
        }));
        assert_eq!(a11y.violations.len(), 1);
        assert_eq!(a11y.violations[0].id, "color-contrast");
        assert_eq!(a11y.violations[0].targets, vec!["#submit"]);
        assert_eq!(a11y.incomplete_count, 1);

        let vitals = parse_vitals_report(&json!({
            "lcp": 1240.5,
            "cls": 0.02,
            "ttfb": { "value": 180.0 },
            "fcp": 640.0,
            "inp": 48.0
        }));
        assert_eq!(vitals.lcp_ms, Some(1240.5));
        assert_eq!(vitals.cls, Some(0.02));
        assert_eq!(vitals.ttfb_ms, Some(180.0));
        assert_eq!(vitals.fcp_ms, Some(640.0));
        assert_eq!(vitals.inp_ms, Some(48.0));
    }

    #[test]
    fn parses_network_requests_and_diff_outputs() {
        let reqs = parse_network_requests(&json!({
            "requests": [
                { "id": "r1", "url": "https://api.example.com/users", "method": "post", "status": 201, "resourceType": "fetch", "durationMs": 42 }
            ]
        }));
        assert_eq!(reqs.len(), 1);
        assert_eq!(reqs[0].method, "POST");
        assert_eq!(reqs[0].status, Some(201));
        assert_eq!(reqs[0].resource_type, "fetch");

        let diff = parse_diff_snapshot(&json!({
            "diff": "- button \"Save\"\n+ button \"Saved\"",
            "changed": true,
            "additions": 1,
            "removals": 1
        }));
        assert!(diff.changed);
        assert_eq!(diff.additions, Some(1));
        assert_eq!(diff.removals, Some(1));

        let (pct, px, total, changed, _) = parse_diff_screenshot_meta(&json!({
            "mismatchPercentage": 1.25,
            "diffPixels": 120,
            "totalPixels": 9600,
            "changed": true
        }));
        assert_eq!(pct, Some(1.25));
        assert_eq!(px, Some(120));
        assert_eq!(total, Some(9600));
        assert!(changed);
    }
}
