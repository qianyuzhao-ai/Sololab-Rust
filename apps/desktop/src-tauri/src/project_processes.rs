use crate::{commands::DesktopHostState, project_context::workspace};
use sololab_acp::terminal::RunningProcess;
use tauri::State;

#[tauri::command]
pub async fn list_project_processes(
    state: State<'_, DesktopHostState>,
    workspace_id: String,
) -> Result<Vec<RunningProcess>, String> {
    let root = workspace(&state, &workspace_id)?;
    state.session_manager.project_processes(&root).await
}

#[tauri::command]
pub async fn stop_project_process(
    state: State<'_, DesktopHostState>,
    workspace_id: String,
    id: String,
) -> Result<(), String> {
    let root = workspace(&state, &workspace_id)?;
    state.session_manager.stop_project_process(&root, id).await
}
