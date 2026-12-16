use sololab_acp::session::{AcpSessionManager, ActiveSessionSummary, StartSessionRequest};
use sololab_env::detector::{
    build_transport_for_agent, detect_all_agents, verify_agent_handshake,
};
use sololab_env::installer::{install_isolated_adapter, AdapterInstallOutcome};
use sololab_env::shell_path::build_acp_child_env;
use sololab_protocol::{
    AgentHealthStatus, AgentProviderId, CustomAgentConfig, FileChangeRecord, PromptContentBlock,
    PromptResult, RequestPermissionOutcome, SavedSessionRecord, WorkspaceProject,
};
use sololab_storage::LocalStore;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::State;

pub struct DesktopHostState {
    pub session_manager: Arc<AcpSessionManager>,
    pub store: Mutex<LocalStore>,
}

impl Default for DesktopHostState {
    fn default() -> Self {
        Self {
            session_manager: Arc::new(AcpSessionManager::new(build_acp_child_env())),
            store: Mutex::new(LocalStore::load_or_default(LocalStore::default_data_dir())),
        }
    }
}

#[tauri::command]
pub async fn list_agent_presets(
    state: State<'_, DesktopHostState>,
) -> Result<Vec<AgentHealthStatus>, String> {
    let custom_agents = state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .list_custom_agents();
    Ok(detect_all_agents(&custom_agents).await)
}

#[tauri::command]
pub async fn probe_agent_handshake(
    agent: AgentHealthStatus,
) -> Result<AgentHealthStatus, String> {
    Ok(verify_agent_handshake(&agent).await)
}

#[tauri::command]
pub async fn install_acp_adapter(package_name: String) -> Result<AdapterInstallOutcome, String> {
    install_isolated_adapter(&package_name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn launch_cli_login_in_terminal(login_command: String) -> Result<(), String> {
    let allowed = matches!(
        login_command.as_str(),
        "agy login" | "grok login" | "codex login" | "pi auth login"
    );
    if !allowed {
        return Err(format!("不允许在终端自动执行非白名单登录命令: {login_command}"));
    }

    #[cfg(target_os = "macos")]
    {
        let script = format!(
            "tell application \"Terminal\"\nactivate\ndo script \"{}\"\nend tell",
            login_command
        );
        let status = tokio::process::Command::new("osascript")
            .args(["-e", &script])
            .status()
            .await
            .map_err(|e| format!("无法唤起 macOS 终端: {e}"))?;
        if !status.success() {
            return Err("唤起 macOS Terminal.app 失败".to_string());
        }
        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("当前仅支持在 macOS 上自动唤起 Terminal.app".to_string())
    }
}

#[tauri::command]
pub async fn pick_workspace_directory() -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let output = tokio::process::Command::new("osascript")
            .args([
                "-e",
                "POSIX path of (choose folder with prompt \"选择项目工作区文件夹\")",
            ])
            .output()
            .await
            .map_err(|e| format!("无法打开文件夹选择器: {e}"))?;

        if !output.status.success() {
            // User pressed Cancel (-128)
            return Ok(None);
        }
        let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let trimmed = chosen.trim_end_matches('/').to_string();
        return Ok(if trimmed.is_empty() {
            Some("/".to_string())
        } else {
            Some(trimmed)
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(None)
    }
}

#[tauri::command]
pub fn list_workspaces(state: State<'_, DesktopHostState>) -> Result<Vec<WorkspaceProject>, String> {
    Ok(state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .list_workspaces())
}

#[tauri::command]
pub fn add_workspace(
    root_path: String,
    custom_name: Option<String>,
    state: State<'_, DesktopHostState>,
) -> Result<WorkspaceProject, String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .add_workspace(&root_path, custom_name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_workspace(
    workspace_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<bool, String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .remove_workspace(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_saved_sessions(
    workspace_id: Option<String>,
    state: State<'_, DesktopHostState>,
) -> Result<Vec<SavedSessionRecord>, String> {
    Ok(state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .list_sessions(workspace_id.as_deref()))
}

#[tauri::command]
pub async fn remove_saved_session(
    session_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<bool, String> {
    state.session_manager.close_session(&session_id).await;
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .remove_session(&session_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_custom_agent(
    agent_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<bool, String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .remove_custom_agent(&agent_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_theme_preference(state: State<'_, DesktopHostState>) -> Result<String, String> {
    Ok(state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .theme_preference()
        .to_string())
}

#[tauri::command]
pub fn set_theme_preference(
    theme: String,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .set_theme_preference(theme)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_custom_agent(
    agent: CustomAgentConfig,
    state: State<'_, DesktopHostState>,
) -> Result<CustomAgentConfig, String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .upsert_custom_agent(agent)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn start_acp_session(
    workspace_id: String,
    workspace_root: String,
    provider: AgentProviderId,
    title: Option<String>,
    auto_approve: bool,
    state: State<'_, DesktopHostState>,
) -> Result<ActiveSessionSummary, String> {
    let custom_agents = state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .list_custom_agents();

    let detected = detect_all_agents(&custom_agents).await;
    let agent_status = detected
        .into_iter()
        .find(|a| a.provider == provider)
        .ok_or_else(|| format!("未找到对应的 Agent 配置: {}", provider.key()))?;

    let extra_env = match &provider {
        AgentProviderId::Custom(id) => custom_agents
            .into_iter()
            .find(|c| &c.id == id)
            .map(|c| c.env)
            .unwrap_or_default(),
        _ => HashMap::new(),
    };

    let transport = build_transport_for_agent(&agent_status, Some(workspace_root.clone()), extra_env)?;

    let summary = state
        .session_manager
        .start_session(StartSessionRequest {
            workbench_session_id: None,
            provider: provider.clone(),
            transport,
            workspace_root: PathBuf::from(&workspace_root),
            auto_approve,
        })
        .await
        .map_err(|e| e.to_string())?;

    let now = chrono::Utc::now().to_rfc3339();
    let record = SavedSessionRecord {
        id: summary.session_id.clone(),
        acp_session_id: Some(summary.acp_session_id.clone()),
        workspace_id,
        provider,
        title: title.unwrap_or_else(|| format!("{} 会话", agent_status.display_name)),
        cwd: workspace_root,
        current_mode_id: summary.modes.as_ref().map(|m| m.current_mode_id.clone()),
        current_model_id: summary.models.as_ref().map(|m| m.current_model_id.clone()),
        created_at: now.clone(),
        updated_at: now,
    };

    let _ = state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .upsert_session(record);

    Ok(summary)
}

#[tauri::command]
pub async fn send_acp_prompt(
    session_id: String,
    text: String,
    attachments: Option<Vec<PromptContentBlock>>,
    state: State<'_, DesktopHostState>,
) -> Result<PromptResult, String> {
    let mut blocks = Vec::new();
    if !text.trim().is_empty() {
        blocks.push(PromptContentBlock::Text { text });
    }
    blocks.extend(attachments.unwrap_or_default());
    if blocks.is_empty() {
        return Err("消息不能为空".into());
    }
    state
        .session_manager
        .send_prompt(&session_id, blocks)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_acp_prompt(
    session_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state
        .session_manager
        .cancel_prompt(&session_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_acp_mode(
    session_id: String,
    mode_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state
        .session_manager
        .set_mode(&session_id, mode_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_acp_model(
    session_id: String,
    model_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state
        .session_manager
        .set_model(&session_id, model_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_session_auto_approve(
    session_id: String,
    enabled: bool,
    state: State<'_, DesktopHostState>,
) {
    state
        .session_manager
        .set_auto_approve(&session_id, enabled);
}

#[tauri::command]
pub fn resolve_acp_permission(
    approval_id: String,
    option_id: Option<String>,
    state: State<'_, DesktopHostState>,
) -> bool {
    let outcome = match option_id {
        Some(id) => RequestPermissionOutcome::Selected { option_id: id },
        None => RequestPermissionOutcome::Cancelled,
    };
    state
        .session_manager
        .resolve_permission(&approval_id, outcome)
}

#[tauri::command]
pub async fn rollback_acp_file_change(
    session_id: String,
    change_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<FileChangeRecord, String> {
    state
        .session_manager
        .rollback_file_change(&session_id, &change_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn close_acp_session(
    session_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state.session_manager.close_session(&session_id).await;
    Ok(())
}
