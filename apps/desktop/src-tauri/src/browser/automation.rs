//! Serialize focus changes with MCP actions in a workspace. Agent tabs share the
//! browser profile, but an agent never inherits another conversation's target.
use super::{require_session_name, BrowserManager};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::State;
use tokio::sync::watch;
use uuid::Uuid;

#[cfg(target_os = "macos")]
mod dispatch;
#[cfg(unix)]
mod tools;
#[cfg(target_os = "macos")]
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
    refs_ready: bool,
}

#[derive(Default)]
struct Bindings {
    // A selected target remains as a tombstone when its tab closes.
    owners: HashMap<String, Owner>,
    selected: HashMap<Uuid, String>,
}

#[derive(Default)]
pub(super) struct Workspace {
    pub(super) serial: tokio::sync::Mutex<()>,
    bindings: Mutex<Bindings>,
    pause: watch::Sender<Option<Pause>>,
    history: Mutex<Vec<Action>>,
}

impl BrowserManager {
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

impl Workspace {
    #[cfg(target_os = "macos")]
    pub(super) fn remove_tab(&self, id: &str) {
        self.bindings.lock().unwrap().owners.remove(id);
    }

    fn take_control(&self, request: Pause) -> bool {
        self.pause.send_if_modified(|pause| {
            if pause.is_some() {
                return false;
            }
            *pause = Some(request);
            true
        })
    }

    fn resume(&self) {
        self.pause.send_if_modified(|pause| {
            if pause.is_none() {
                return false;
            }
            for owner in self.bindings.lock().unwrap().owners.values_mut() {
                owner.refs_ready = false;
            }
            *pause = None;
            true
        });
    }

    fn snapshot(&self) -> Snapshot {
        let owners = self
            .bindings
            .lock()
            .unwrap()
            .owners
            .iter()
            .map(|(id, owner)| (id.clone(), owner.session_id.clone()))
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
    manager: State<'_, BrowserManager>,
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
            workspace.take_control(Pause::default());
            let _settled = workspace.serial.lock().await;
        }
        Control::Resume => {
            let _settled = workspace.serial.lock().await;
            workspace.resume();
        }
    }
    Ok(workspace.snapshot())
}
