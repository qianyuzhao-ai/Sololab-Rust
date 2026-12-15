use sololab_acp::session::AcpSessionManager;
use sololab_env::detector::default_agent_presets;
use sololab_protocol::{AgentHealthStatus, WorkspaceProject};
use sololab_storage::LocalStore;
use std::sync::Mutex;
use tauri::State;

pub struct DesktopHostState {
    pub session_manager: Mutex<AcpSessionManager>,
    pub store: Mutex<LocalStore>,
}

impl Default for DesktopHostState {
    fn default() -> Self {
        Self {
            session_manager: Mutex::new(AcpSessionManager::new()),
            store: Mutex::new(LocalStore::new(LocalStore::default_data_dir())),
        }
    }
}

#[tauri::command]
pub fn list_agent_presets() -> Vec<AgentHealthStatus> {
    default_agent_presets()
}

#[tauri::command]
pub fn list_workspaces(_state: State<'_, DesktopHostState>) -> Vec<WorkspaceProject> {
    Vec::new()
}
