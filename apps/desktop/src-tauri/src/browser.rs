//! Shared types and commands for the workbench's Chromium browser.
pub mod automation;
mod context;
#[cfg(target_os = "macos")]
pub(crate) mod native;

use crate::commands::DesktopHostState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sololab_env::browser::workspace_browser_session;
use sololab_storage::BrowserSecurityConfig;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{State, Url};

#[derive(Default)]
pub struct BrowserManager {
    automation: Mutex<HashMap<String, Arc<automation::Workspace>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabInfo {
    pub id: String,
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

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct A11yViolationItem {
    pub id: String,
    pub impact: String,
    pub help: String,
    pub description: String,
    pub nodes_count: usize,
    pub targets: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserA11yReport {
    pub violations: Vec<A11yViolationItem>,
    pub incomplete_count: usize,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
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

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCommandResult {
    pub element: Option<Value>,
    pub diagnostics: Option<Value>,
    pub notice: Option<String>,
    pub snapshot: Option<String>,
    pub errors: Option<Vec<String>>,
    pub console_logs: Option<Vec<Value>>,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BrowserCommand {
    ToolStatus,
    ExportPdf,
    Snapshot {
        interactive: bool,
        #[serde(default)]
        references: bool,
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
    },
    Diagnostics {
        source: context::Source,
        errors_only: bool,
        filter: Option<String>,
    },
    Screenshot {
        full_page: bool,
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
    window: tauri::Window,
    config: BrowserSecurityConfig,
) -> Result<BrowserSecurityConfig, String> {
    if window.label() != "main" {
        return Err("请在主窗口修改浏览器安全设置".into());
    }
    let mut store = state.store.lock().map_err(|_| "无法写入浏览器安全配置")?;
    let saved = store
        .set_browser_security(config)
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if let Some(engine) = native::engine() {
        engine.set_policy(saved.clone())?;
    }
    Ok(saved)
}

#[cfg(target_os = "macos")]
async fn pick_pdf_path(window: &tauri::Window) -> Result<Option<PathBuf>, String> {
    #[cfg(feature = "chromium-smoke")]
    if native::smoke::isolated() {
        return Ok(Some(
            dirs::home_dir()
                .ok_or("缺少测试目录")?
                .join("Downloads/page.pdf"),
        ));
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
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
    rx.await.map_err(|_| "保存对话框已取消".to_string())
}

fn default_recording_path() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join(format!(
        "sololab-recording-{}-{}.mp4",
        chrono::Local::now().format("%Y%m%d-%H%M%S"),
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    ))
}

fn default_har_path() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join(format!(
        "sololab-network-{}-{}.har",
        chrono::Local::now().format("%Y%m%d-%H%M%S"),
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    ))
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
}
