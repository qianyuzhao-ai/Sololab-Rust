//! `agent-browser` bridge for the right-sidebar browser pane.
//!
//! Spawns and manages `agent-browser` CLI commands per workspace session and bridges
//! each session's loopback WebSocket stream (without an `Origin` header, as required
//! by `agent-browser`'s loopback origin guard) to the frontend via Tauri Channels.

use crate::commands::DesktopHostState;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sololab_env::browser::{
    detect_agent_browser, install_agent_browser, resolve_agent_browser_binary,
    workspace_browser_session, AgentBrowserEnvStatus,
};
use sololab_env::shell_path::resolve_login_shell_path;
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

const STREAM_QUALITY: &str = "80";
const STREAM_MAX_WIDTH: &str = "1440";
const STREAM_MAX_HEIGHT: &str = "1440";
const CLI_TIMEOUT: Duration = Duration::from_secs(25);

#[derive(Default)]
pub struct AgentBrowserManager {
    streams: Mutex<HashMap<u32, StreamHandle>>,
    managed_sessions: Mutex<HashSet<String>>,
}

struct StreamHandle {
    session_name: String,
    outbound: mpsc::Sender<String>,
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
        let sessions: Vec<String> = {
            let mut guard = self.managed_sessions.lock().unwrap();
            guard.drain().collect()
        };
        let Some(binary) = resolve_agent_browser_binary() else {
            return;
        };
        let path_env = resolve_login_shell_path();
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
        let ids: Vec<u32> = guard
            .iter()
            .filter(|(_, h)| h.session_name == session_name)
            .map(|(id, _)| *id)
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
    pub id: String,
    pub label: Option<String>,
    pub url: String,
    pub title: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAttachResult {
    pub session_name: String,
    pub stream_port: u16,
    pub url: String,
    pub title: String,
    pub tabs: Vec<BrowserTabInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCommandResult {
    pub url: Option<String>,
    pub title: Option<String>,
    pub tabs: Option<Vec<BrowserTabInfo>>,
    pub notice: Option<String>,
    pub matched: Option<bool>,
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
#[serde(tag = "type", rename_all = "camelCase")]
pub enum BrowserStreamEvent {
    Frame {
        seq: u64,
        data: String,
        metadata: FrameMetadata,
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
#[serde(tag = "type", rename_all = "camelCase")]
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

    fn is_droppable(&self) -> bool {
        matches!(
            self,
            BrowserInput::Mouse { event_type, .. } if event_type == "mouseMoved"
        )
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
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
    Find {
        text: String,
        backwards: bool,
    },
    Zoom {
        factor: f64,
    },
    ExportPdf,
    CloseSession,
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

async fn run_cli_json(session_name: &str, args: &[&str]) -> Result<Value, String> {
    require_session_name(session_name)?;
    let (binary, path_env) = require_binary()?;
    let output = tokio::time::timeout(
        CLI_TIMEOUT,
        Command::new(&binary)
            .arg("--session")
            .arg(session_name)
            .arg("--json")
            .args(args)
            .env("PATH", &path_env)
            .env("AGENT_BROWSER_STREAM_QUALITY", STREAM_QUALITY)
            .env("AGENT_BROWSER_STREAM_MAX_WIDTH", STREAM_MAX_WIDTH)
            .env("AGENT_BROWSER_STREAM_MAX_HEIGHT", STREAM_MAX_HEIGHT)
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
        return Ok(parsed.get("data").cloned().unwrap_or(parsed));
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

fn parse_string_field(value: &Value, keys: &[&str]) -> String {
    if let Some(s) = value.as_str() {
        return s.trim().to_string();
    }
    let root = value.get("data").unwrap_or(value);
    for key in keys {
        if let Some(s) = root.get(*key).and_then(Value::as_str) {
            return s.trim().to_string();
        }
    }
    String::new()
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
            params: value.get("params").cloned().unwrap_or(Value::Null),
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

    let current = run_cli_json(session_name, &["stream", "status"])
        .await
        .ok()
        .map(|v| parse_stream_status(&v))
        .unwrap_or_default();

    if !current.connected || current.port.is_none() {
        manager.track_session(session_name);
        if let Some(url) = initial_url {
            run_cli_json(session_name, &["open", url]).await?;
        } else {
            run_cli_json(session_name, &["open"]).await?;
        }
    } else if let Some(url) = initial_url {
        run_cli_json(session_name, &["open", url]).await?;
    }

    let status = run_cli_json(session_name, &["stream", "status"])
        .await
        .map(|v| parse_stream_status(&v))
        .unwrap_or_default();

    if let Some(port) = status.port.filter(|_| status.enabled) {
        return Ok(port);
    }

    let enabled = run_cli_json(session_name, &["stream", "enable"]).await?;
    if let Some(port) = parse_stream_status(&enabled).port {
        return Ok(port);
    }

    let retry = run_cli_json(session_name, &["stream", "status"]).await?;
    parse_stream_status(&retry)
        .port
        .ok_or_else(|| "无法获取 agent-browser 实时画面端口".to_string())
}

async fn fetch_session_info(session_name: &str) -> (String, String, Vec<BrowserTabInfo>) {
    let (url_res, title_res, tabs_res) = tokio::join!(
        run_cli_json(session_name, &["get", "url"]),
        run_cli_json(session_name, &["get", "title"]),
        run_cli_json(session_name, &["tab"]),
    );
    let url = url_res
        .ok()
        .map(|v| parse_string_field(&v, &["url", "result", "value"]))
        .unwrap_or_default();
    let title = title_res
        .ok()
        .map(|v| parse_string_field(&v, &["title", "result", "value"]))
        .unwrap_or_default();
    let tabs = tabs_res
        .ok()
        .map(|v| parse_tab_list(&v))
        .unwrap_or_default();
    (url, title, tabs)
}

async fn apply_viewport(session_name: &str, viewport: &ViewportSpec) -> Result<(), String> {
    let width = viewport.width.clamp(240, 3840).to_string();
    let height = viewport.height.clamp(200, 3840).to_string();
    if let Some(scale) = viewport.scale.filter(|s| s.is_finite() && *s > 0.0) {
        let clamped = format!("{:.2}", scale.clamp(1.0, 2.0));
        run_cli_json(
            session_name,
            &["set", "viewport", &width, &height, &clamped],
        )
        .await?;
    } else {
        run_cli_json(session_name, &["set", "viewport", &width, &height]).await?;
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
        Some(wid) => state
            .store
            .lock()
            .map_err(|_| "无法读取项目配置".to_string())?
            .list_workspaces()
            .into_iter()
            .find(|w| w.id == wid)
            .map(|w| w.root_path),
        None => None,
    };
    Ok(workspace_browser_session(root_path.as_deref()))
}

#[tauri::command]
pub async fn browser_attach(
    manager: State<'_, AgentBrowserManager>,
    tab_id: u32,
    session_name: String,
    initial_url: Option<String>,
    viewport: Option<ViewportSpec>,
    on_event: Channel<BrowserStreamEvent>,
) -> Result<BrowserAttachResult, String> {
    require_session_name(&session_name)?;

    // Detach any existing stream for this UI tab before connecting a new one.
    if let Some(prev) = manager.streams.lock().unwrap().remove(&tab_id) {
        prev.abort();
    }

    let url_arg = initial_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let port = ensure_stream_port(&manager, &session_name, url_arg).await?;

    if let Some(vp) = viewport.as_ref() {
        let _ = apply_viewport(&session_name, vp).await;
    }

    let ws_url = format!("ws://127.0.0.1:{port}/?pacing=ack&maxFps=30");
    let (ws_stream, _) = connect_async(&ws_url)
        .await
        .map_err(|e| format!("连接浏览器实时流失败 ({ws_url}): {e}"))?;

    let (mut ws_sink, mut ws_reader) = ws_stream.split();
    let (tx, mut rx) = mpsc::channel::<String>(128);

    let writer_task = tokio::spawn(async move {
        while let Some(payload) = rx.recv().await {
            if ws_sink.send(Message::Text(payload.into())).await.is_err() {
                break;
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

    let (url, title, tabs) = fetch_session_info(&session_name).await;
    Ok(BrowserAttachResult {
        session_name,
        stream_port: port,
        url,
        title,
        tabs,
    })
}

#[tauri::command]
pub fn browser_detach(manager: State<'_, AgentBrowserManager>, tab_id: u32) -> Result<(), String> {
    if let Some(handle) = manager.streams.lock().unwrap().remove(&tab_id) {
        handle.abort();
    }
    Ok(())
}

#[tauri::command]
pub async fn browser_input(
    manager: State<'_, AgentBrowserManager>,
    tab_id: u32,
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
    let payload = input.to_wire_json().to_string();
    if input.is_droppable() {
        let _ = tx.try_send(payload);
    } else {
        let _ = tx.send(payload).await;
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

#[tauri::command]
pub async fn browser_command(
    window: tauri::Window,
    manager: State<'_, AgentBrowserManager>,
    session_name: String,
    command: BrowserCommand,
) -> Result<BrowserCommandResult, String> {
    require_session_name(&session_name)?;
    match command {
        BrowserCommand::Navigate { url } => {
            if !allowed(&url) {
                return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
            }
            manager.track_session(&session_name);
            run_cli_json(&session_name, &["open", &url]).await?;
            let (cur_url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(if cur_url.is_empty() { url } else { cur_url }),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::Back => {
            run_cli_json(&session_name, &["back"]).await?;
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::Forward => {
            run_cli_json(&session_name, &["forward"]).await?;
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::Reload => {
            run_cli_json(&session_name, &["reload"]).await?;
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::SetViewport {
            width,
            height,
            scale,
        } => {
            apply_viewport(
                &session_name,
                &ViewportSpec {
                    width,
                    height,
                    scale,
                },
            )
            .await?;
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: None,
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::ListTabs => {
            let value = run_cli_json(&session_name, &["tab"]).await?;
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: Some(parse_tab_list(&value)),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::NewTab { url } => {
            if let Some(ref u) = url {
                if !allowed(u) {
                    return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
                }
                run_cli_json(&session_name, &["tab", "new", u]).await?;
            } else {
                run_cli_json(&session_name, &["tab", "new"]).await?;
            }
            let (cur_url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(cur_url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::SwitchTab { target } => {
            run_cli_json(&session_name, &["tab", &target]).await?;
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::CloseTab { target } => {
            if let Some(ref t) = target {
                run_cli_json(&session_name, &["tab", "close", t]).await?;
            } else {
                run_cli_json(&session_name, &["tab", "close"]).await?;
            }
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::GetInfo => {
            let (url, title, tabs) = fetch_session_info(&session_name).await;
            Ok(BrowserCommandResult {
                url: Some(url),
                title: Some(title),
                tabs: Some(tabs),
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::Find { text, backwards } => {
            let encoded = serde_json::to_string(&text).map_err(|e| e.to_string())?;
            let script = format!("window.find({encoded}, false, {backwards}, true)");
            let val = run_cli_json(&session_name, &["eval", &script]).await?;
            let matched = val
                .as_bool()
                .or_else(|| val.get("result").and_then(Value::as_bool))
                .unwrap_or(true);
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: None,
                notice: if matched {
                    None
                } else {
                    Some("未找到匹配文字".into())
                },
                matched: Some(matched),
            })
        }
        BrowserCommand::Zoom { factor } => {
            let clamped = factor.clamp(0.5, 2.0);
            let script = format!("document.documentElement.style.zoom = '{clamped:.2}'");
            run_cli_json(&session_name, &["eval", &script]).await?;
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: None,
                notice: None,
                matched: None,
            })
        }
        BrowserCommand::ExportPdf => {
            let Some(path) = pick_pdf_path(&window)? else {
                return Ok(BrowserCommandResult {
                    url: None,
                    title: None,
                    tabs: None,
                    notice: None,
                    matched: None,
                });
            };
            let path_str = path.to_string_lossy().into_owned();
            run_cli_json(&session_name, &["pdf", &path_str]).await?;
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: None,
                notice: Some(format!("已导出 PDF：{}", path.display())),
                matched: None,
            })
        }
        BrowserCommand::CloseSession => {
            manager.detach_streams_for_session(&session_name);
            manager.untrack_session(&session_name);
            let _ = run_cli_json(&session_name, &["close"]).await;
            Ok(BrowserCommandResult {
                url: None,
                title: None,
                tabs: None,
                notice: Some("已停止当前浏览器会话".into()),
                matched: None,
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
}
