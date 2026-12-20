//! Serialize focus changes with MCP actions in a workspace. Agent tabs share the
//! browser profile, but an agent never inherits another conversation's target.
use super::{require_session_name, AgentBrowserManager, BrowserTabInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::State;
use tokio::sync::watch;
use uuid::Uuid;

#[cfg(unix)]
mod dispatch;
#[cfg(unix)]
mod tools;
#[cfg(unix)]
pub(crate) use dispatch::registration;
#[cfg(unix)]
pub use tools::run_stdio;

#[derive(Clone, Default, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Pause {
    #[serde(skip)]
    request: Option<Uuid>,
    session_id: Option<String>,
    reason: Option<String>,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Action {
    id: Uuid,
    session_name: String,
    workspace_id: Option<String>,
    session_id: String,
    tool: String,
    tab_action: Option<String>,
    phase: &'static str,
    timestamp: i64,
    duration_ms: Option<u64>,
    tab_id: Option<String>,
    reveal: bool,
}

struct Owner {
    connection: Uuid,
    session_id: String,
    tab_id: String,
    refs_ready: bool,
}

#[derive(Default)]
struct Bindings {
    // Keys are Chrome target IDs, not the t1/t2 labels reused on daemon restart.
    owners: HashMap<String, Owner>,
    selected: HashMap<Uuid, String>,
}

#[derive(Default)]
pub(super) struct Workspace {
    pub(super) serial: tokio::sync::Mutex<()>,
    bindings: Mutex<Bindings>,
    marker: std::sync::OnceLock<std::path::PathBuf>,
    pause: watch::Sender<Option<Pause>>,
    history: Mutex<Vec<Action>>,
}

impl AgentBrowserManager {
    pub(crate) fn configure_pause(&self, name: &str, env: &mut HashMap<String, String>) {
        env.insert(
            sololab_env::browser::SOLOLAB_BROWSER_PAUSE_ENV.into(),
            self.workspace(name).marker().to_string_lossy().into_owned(),
        );
    }

    pub(super) fn workspace(&self, name: &str) -> Arc<Workspace> {
        self.automation
            .lock()
            .unwrap()
            .entry(name.to_owned())
            .or_default()
            .clone()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pause: Option<Pause>,
    owners: HashMap<String, String>,
    actions: Vec<Action>,
}

impl Drop for Workspace {
    fn drop(&mut self) {
        if let Some(path) = self.marker.get() {
            let _ = std::fs::remove_dir(path);
        }
    }
}

impl Workspace {
    #[cfg(sololab_chromium)]
    pub(super) fn remove_tab(&self, id: &str) {
        self.bindings
            .lock()
            .unwrap()
            .owners
            .retain(|_, owner| owner.tab_id != id);
    }

    pub(super) fn sync_tabs(&self, tabs: &[BrowserTabInfo]) {
        if tabs.iter().any(|tab| tab.target_id.is_none()) {
            return;
        }
        // Keep missing selected IDs as tombstones. A lost target must never
        // silently redirect the next action to the user's active tab.
        self.bindings.lock().unwrap().owners.retain(|key, owner| {
            if let Some(tab) = tabs.iter().find(|t| t.target_id.as_ref() == Some(key)) {
                owner.tab_id.clone_from(&tab.id);
                owner.refs_ready &= tab.active;
                true
            } else {
                false
            }
        });
    }

    fn marker(&self) -> &std::path::Path {
        // Unique per host + workspace. A crash cannot block a subsequent launch.
        self.marker
            .get_or_init(|| std::env::temp_dir().join(format!("sololab-pause-{}", Uuid::new_v4())))
    }

    fn take_control(&self, request: Pause) -> Result<bool, String> {
        let mut result = Ok(());
        let acquired = self.pause.send_if_modified(|pause| {
            if pause.is_some() {
                return false;
            }
            if let Err(error) = std::fs::create_dir(self.marker()) {
                result = Err(format!("无法暂停浏览器命令：{error}"));
                return false;
            }
            *pause = Some(request);
            true
        });
        result.map(|_| acquired)
    }

    fn resume(&self) -> Result<(), String> {
        let mut result = Ok(());
        self.pause.send_if_modified(|pause| {
            if pause.is_none() {
                return false;
            }
            if let Err(error) = std::fs::remove_dir(self.marker()) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    result = Err(format!("无法恢复浏览器命令：{error}"));
                    return false;
                }
            }
            for owner in self.bindings.lock().unwrap().owners.values_mut() {
                owner.refs_ready = false;
            }
            *pause = None;
            true
        });
        result
    }

    pub(super) fn reset(&self) {
        self.bindings.lock().unwrap().owners.clear();
        let _ = self.resume();
        self.history.lock().unwrap().clear();
    }

    fn snapshot(&self) -> Snapshot {
        let owners = self
            .bindings
            .lock()
            .unwrap()
            .owners
            .values()
            .map(|owner| (owner.tab_id.clone(), owner.session_id.clone()))
            .collect();
        Snapshot {
            pause: self.pause.borrow().clone(),
            owners,
            actions: self.history.lock().unwrap().clone(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Control {
    Status,
    Pause,
    Resume,
    Clear,
}

#[tauri::command]
pub async fn browser_control(
    window: tauri::Window,
    manager: State<'_, AgentBrowserManager>,
    session_name: String,
    action: Control,
) -> Result<Snapshot, String> {
    if window.label() != "main" {
        return Err("请在主窗口操作浏览器".into());
    }
    require_session_name(&session_name)?;
    let workspace = manager.workspace(&session_name);
    match action {
        Control::Status => (),
        Control::Clear => workspace
            .history
            .lock()
            .unwrap()
            .retain(|a| matches!(a.phase, "started" | "waiting")),
        Control::Pause => {
            // Close the gate before waiting for the current action to finish.
            workspace.take_control(Pause::default())?;
            let _settled = workspace.serial.lock().await;
        }
        Control::Resume => {
            let _settled = workspace.serial.lock().await;
            workspace.resume()?;
        }
    }
    Ok(workspace.snapshot())
}
