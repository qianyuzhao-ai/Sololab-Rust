use sololab_acp::session::{
    AcpSessionManager, ActiveSessionSummary, StartSessionRequest, AGY_FULL_ACCESS,
};
use sololab_env::detector::{
    build_transport_for_agent, default_agent_presets, detect_all_agents, verify_agent_handshake,
};
use sololab_env::installer::{install_isolated_adapter, AdapterInstallOutcome};
use sololab_env::shell_path::build_acp_child_env;
use sololab_protocol::{
    AcpSessionInfo, AgentHealthStatus, AgentProviderId, CustomAgentConfig, ElicitationResult,
    FileChangeRecord, PromptContentBlock, PromptResult, RequestPermissionOutcome, WorkbenchEvent,
    WorkspaceProject,
};
use sololab_storage::LocalStore;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

pub struct DesktopHostState {
    pub(crate) memory_undo: crate::memory::UndoCache,
    pub session_manager: Arc<AcpSessionManager>,
    pub store: Mutex<LocalStore>,
    pub(crate) images: crate::message_image::SessionImages,
    pub(crate) attachments: Arc<crate::attachments::AttachmentRegistry>,
}

impl Default for DesktopHostState {
    fn default() -> Self {
        Self {
            memory_undo: Default::default(),
            images: Default::default(),
            attachments: Arc::new(Default::default()),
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
pub async fn probe_agent_handshake(agent: AgentHealthStatus) -> Result<AgentHealthStatus, String> {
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
        return Err(format!(
            "不允许在终端自动执行非白名单登录命令: {login_command}"
        ));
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
pub fn list_workspaces(
    state: State<'_, DesktopHostState>,
) -> Result<Vec<WorkspaceProject>, String> {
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
pub async fn list_acp_sessions(provider: AgentProviderId) -> Result<Vec<AcpSessionInfo>, String> {
    let agent = builtin_agent(&provider)?;
    let config = build_transport_for_agent(&agent, None, HashMap::new())?;
    let mut sessions = if provider == AgentProviderId::Codex {
        AcpSessionManager::list_codex_sessions(&config).await
    } else {
        AcpSessionManager::list_sessions(&config).await
    }
    .map_err(|e| e.to_string())?;
    let preview = LocalStore::default_data_dir().join("chats/preview");
    sessions.retain(|s| !s.session_id.is_empty() && std::path::Path::new(&s.cwd) != preview);
    Ok(sessions)
}

#[tauri::command]
pub async fn set_codex_archived(acp_session_id: String, archived: bool) -> Result<(), String> {
    let agent = builtin_agent(&AgentProviderId::Codex)?;
    let config = build_transport_for_agent(&agent, None, HashMap::new())?;
    AcpSessionManager::set_codex_archived(&config, &acp_session_id, archived)
        .await
        .map_err(|e| e.to_string())
}

fn builtin_agent(provider: &AgentProviderId) -> Result<AgentHealthStatus, String> {
    default_agent_presets()
        .into_iter()
        .find(|a| &a.provider == provider)
        .ok_or_else(|| "仅内置 CLI 支持同步历史会话".to_string())
}

#[derive(serde::Serialize)]
pub struct LoadedSession {
    summary: ActiveSessionSummary,
    history: Vec<WorkbenchEvent>,
}

fn configure_browser(
    app: &AppHandle,
    env: &mut HashMap<String, String>,
    name: &str,
    security: HashMap<String, String>,
) {
    use tauri::Manager;
    sololab_env::browser::apply_managed_browser_env(env, name.to_owned(), security);
    app.state::<crate::browser::AgentBrowserManager>()
        .configure_pause(name, env);
}

fn session_servers(
    app: AppHandle,
    id: &str,
    workspace_id: Option<String>,
    browser_session: String,
    preview: bool,
    provider: &AgentProviderId,
    env: &mut HashMap<String, String>,
) -> Vec<sololab_acp::session::SessionMcp> {
    if preview {
        return vec![];
    }
    #[cfg(unix)]
    {
        let browser = crate::browser::automation::registration(
            app.clone(),
            id.to_owned(),
            workspace_id.clone(),
            browser_session,
        );
        if let (AgentProviderId::Pi, Some(server)) = (provider, &browser) {
            if let Err(error) = sololab_env::browser::configure_pi_browser(env, &server.config) {
                tracing::warn!(%error, "Cannot install Pi browser extension");
            }
        }
        [
            browser,
            crate::canvas_mcp::registration(app.clone(), id.to_string(), workspace_id),
            crate::memory::registration(app.clone(), id.to_string()),
            crate::notes::registration(app, id.to_string()),
        ]
        .into_iter()
        .flatten()
        .collect()
    }
    #[cfg(not(unix))]
    {
        let _ = (app, id, workspace_id, browser_session, provider, env);
        vec![]
    }
}

#[tauri::command]
pub async fn load_acp_session(
    app: AppHandle,
    provider: AgentProviderId,
    session_id: String,
    acp_session_id: String,
    cwd: String,
    preview: Option<bool>,
    mode_id: Option<String>,
    speed: Option<String>,
    state: State<'_, DesktopHostState>,
) -> Result<LoadedSession, String> {
    let workspace_root = PathBuf::from(&cwd);
    if !workspace_root.is_absolute() || !workspace_root.is_dir() {
        return Err(format!("原会话工作目录不可用：{cwd}"));
    }
    let normalized_cwd = cwd.trim_end_matches('/');
    let (matched_workspace, security_env) = state
        .store
        .lock()
        .ok()
        .map(|store| {
            let matched = store
                .list_workspaces()
                .into_iter()
                .find(|w| w.root_path.trim_end_matches('/') == normalized_cwd);
            (matched, store.browser_security_env())
        })
        .unwrap_or_default();
    let mut extra_env = HashMap::new();
    let browser_session = sololab_env::browser::workspace_browser_session(
        matched_workspace.as_ref().map(|w| w.root_path.as_str()),
    );
    configure_browser(&app, &mut extra_env, &browser_session, security_env);
    let agent = builtin_agent(&provider)?;
    let mut transport = build_transport_for_agent(&agent, Some(cwd), extra_env)?;
    let preview = preview.unwrap_or(false);
    let full_access =
        !preview && provider == AgentProviderId::Agy && mode_id.as_deref() == Some(AGY_FULL_ACCESS);
    let server = session_servers(
        app,
        &session_id,
        matched_workspace.map(|w| w.id),
        browser_session,
        preview,
        &provider,
        &mut transport.env,
    );
    let request = StartSessionRequest {
        workbench_session_id: Some(session_id),
        provider: provider.clone(),
        transport,
        workspace_root,
        auto_approve: false,
    };
    let manager = &state.session_manager;
    let (mut summary, history) = if preview {
        manager.preview_history(request, acp_session_id).await
    } else {
        manager
            .open_with_mcp(request, Some(acp_session_id), full_access, server)
            .await
    }
    .map_err(|e| e.to_string())?;
    if !preview && !summary.read_only && provider != AgentProviderId::Pi {
        if let Some(mode) = mode_id.filter(|mode| mode != AGY_FULL_ACCESS) {
            if let Some(modes) = summary.modes.as_mut() {
                let supported = modes.available_modes.is_empty()
                    || modes.available_modes.iter().any(|m| m.id == mode);
                if supported && modes.current_mode_id != mode {
                    if let Ok(Ok(())) = tokio::time::timeout(
                        std::time::Duration::from_secs(10),
                        manager.set_mode(&summary.session_id, mode.clone()),
                    )
                    .await
                    {
                        modes.current_mode_id = mode;
                    }
                }
            }
        }
    }
    if !preview && !summary.read_only {
        if let Some(speed_value) = speed {
            if let Some(current_speed) = summary.speed.as_ref() {
                let supported = current_speed
                    .available_options
                    .iter()
                    .any(|opt| opt.value == speed_value);
                if supported && current_speed.current_value != speed_value {
                    if let Ok(Ok(Some(updated))) = tokio::time::timeout(
                        std::time::Duration::from_secs(10),
                        manager.set_speed(
                            &summary.session_id,
                            current_speed.config_id.clone(),
                            speed_value,
                        ),
                    )
                    .await
                    {
                        summary.speed = Some(updated);
                    }
                }
            }
        }
    }
    state
        .images
        .register(&summary.session_id, &summary.cwd, &history);
    Ok(LoadedSession { summary, history })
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

#[cfg(target_os = "macos")]
pub(crate) fn native_theme(preference: &str) -> Option<tauri::Theme> {
    match preference {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    }
}

#[tauri::command]
pub fn set_theme_preference(
    theme: String,
    window: tauri::WebviewWindow,
    state: State<'_, DesktopHostState>,
) -> Result<(), String> {
    state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .set_theme_preference(theme.clone())
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    window
        .set_theme(native_theme(&theme))
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}

#[tauri::command]
pub fn get_agy_plan_preference(
    state: State<'_, DesktopHostState>,
) -> Result<Option<String>, String> {
    Ok(state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?
        .agy_plan()
        .map(str::to_string))
}

#[tauri::command]
pub fn set_agy_plan_preference(
    plan: Option<String>,
    app: AppHandle,
    state: State<'_, DesktopHostState>,
) -> Result<Option<String>, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Store lock poisoned".to_string())?;
    store.set_agy_plan(plan).map_err(|e| e.to_string())?;
    let saved = store.agy_plan().map(str::to_string);
    drop(store);
    let _ = app.emit("sololab://agy-plan-changed", &saved);
    Ok(saved)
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionOptions {
    workspace_id: Option<String>,
    provider: AgentProviderId,
    model_id: Option<String>,
    mode_id: Option<String>,
    speed: Option<String>,
    #[serde(default)]
    auto_approve: bool,
    #[serde(default)]
    preview: bool,
}

#[tauri::command]
pub async fn start_acp_session(
    app: AppHandle,
    options: SessionOptions,
    state: State<'_, DesktopHostState>,
) -> Result<ActiveSessionSummary, String> {
    let SessionOptions {
        workspace_id,
        provider,
        model_id,
        mode_id,
        speed,
        auto_approve,
        preview,
    } = options;
    let id = uuid::Uuid::new_v4().to_string();
    let (workspace_root, custom_agents, security_env) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Store lock poisoned".to_string())?;
        let root = match &workspace_id {
            Some(wid) => {
                store
                    .list_workspaces()
                    .into_iter()
                    .find(|w| &w.id == wid)
                    .ok_or("项目已被移除")?
                    .root_path
            }
            None => {
                let dir =
                    store
                        .root_dir()
                        .join("chats")
                        .join(if preview { "preview" } else { &id });
                std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                dir.to_string_lossy().into_owned()
            }
        };
        (
            root,
            store.list_custom_agents(),
            store.browser_security_env(),
        )
    };

    // Startup already probed every CLI. Resolve the configured executable
    // directly instead of running all version checks again for each preview.
    let agent_status = if matches!(provider, AgentProviderId::Custom(_)) {
        detect_all_agents(&custom_agents)
            .await
            .into_iter()
            .find(|a| a.provider == provider)
            .ok_or_else(|| format!("未找到对应的 Agent 配置: {}", provider.key()))?
    } else {
        builtin_agent(&provider)?
    };

    let mut extra_env = match &provider {
        AgentProviderId::Custom(id) => custom_agents
            .into_iter()
            .find(|c| &c.id == id)
            .map(|c| c.env)
            .unwrap_or_default(),
        _ => HashMap::new(),
    };
    let browser_session = sololab_env::browser::workspace_browser_session(
        workspace_id.as_ref().map(|_| workspace_root.as_str()),
    );
    configure_browser(&app, &mut extra_env, &browser_session, security_env);

    let mut transport =
        build_transport_for_agent(&agent_status, Some(workspace_root.clone()), extra_env)?;

    let full_access =
        !preview && provider == AgentProviderId::Agy && mode_id.as_deref() == Some(AGY_FULL_ACCESS);
    let server = session_servers(
        app,
        &id,
        workspace_id,
        browser_session,
        preview,
        &provider,
        &mut transport.env,
    );
    let (mut summary, _) = state
        .session_manager
        .open_with_mcp(
            StartSessionRequest {
                workbench_session_id: Some(id),
                provider: provider.clone(),
                transport,
                workspace_root: PathBuf::from(&workspace_root),
                auto_approve: auto_approve && !preview,
            },
            None,
            full_access,
            server,
        )
        .await
        .map_err(|e| e.to_string())?;

    // Capability queries must never create a sidebar entry or keep a CLI running.
    let manager = &state.session_manager;
    let configure = async {
        if let Some(model) = model_id {
            let models = summary.models.as_mut().ok_or("此 CLI 不支持切换模型")?;
            if models.current_model_id != model {
                if let Some(modes) = manager
                    .set_model(&summary.session_id, model.clone())
                    .await
                    .map_err(|e| e.to_string())?
                {
                    summary.modes = Some(modes);
                }
                models.current_model_id = model;
                summary.speed = manager.session_speed(&summary.session_id);
            }
        }
        if let Some(mode) = mode_id.filter(|mode| mode != AGY_FULL_ACCESS) {
            let modes = summary.modes.as_mut().ok_or("此 CLI 不支持切换权限模式")?;
            if provider == AgentProviderId::Pi
                && !modes.available_modes.iter().any(|m| m.id == mode)
            {
                return Err(format!("当前 Pi 模型不支持思考强度 {mode}，请重新选择"));
            }
            if modes.current_mode_id != mode {
                manager
                    .set_mode(&summary.session_id, mode.clone())
                    .await
                    .map_err(|e| e.to_string())?;
                modes.current_mode_id = mode;
            }
        }
        if let Some(speed_value) = speed {
            if let Some(current_speed) = summary.speed.as_ref() {
                if current_speed
                    .available_options
                    .iter()
                    .any(|opt| opt.value == speed_value)
                    && current_speed.current_value != speed_value
                {
                    if let Some(updated) = manager
                        .set_speed(
                            &summary.session_id,
                            current_speed.config_id.clone(),
                            speed_value,
                        )
                        .await
                        .map_err(|e| e.to_string())?
                    {
                        summary.speed = Some(updated);
                    }
                }
            }
        }
        Ok::<_, String>(())
    };
    let configured = tokio::time::timeout(std::time::Duration::from_secs(20), configure)
        .await
        .unwrap_or_else(|_| Err("设置模型或权限超时".into()));
    if preview {
        manager.close_session(&summary.session_id).await;
        return configured.map(|_| summary);
    }
    if let Err(e) = configured {
        manager.close_session(&summary.session_id).await;
        return Err(e);
    }

    state
        .images
        .register(&summary.session_id, &summary.cwd, &[]);
    Ok(summary)
}

#[tauri::command]
pub async fn send_acp_prompt(
    window: tauri::Window,
    session_id: String,
    mut text: String,
    prepared: tauri::ipc::Channel<String>,
    attachments: Option<Vec<PromptContentBlock>>,
    notes: Option<Vec<sololab_protocol::notes::NoteReference>>,
    state: State<'_, DesktopHostState>,
) -> Result<PromptResult, String> {
    if window.label() != "main" {
        return Err("请在主窗口发送消息".into());
    }
    let mut blocks = Vec::new();
    let selected = crate::notes::prompt_context(notes.unwrap_or_default()).await?;
    let mut context = crate::memory::prompt_context(&state, &session_id, &text).await;
    context.suffix = selected + &context.suffix;
    text.push_str(&context.suffix);
    // Capture the final text before the CLI runs. Attachments already live on the turn.
    let _ = prepared.send(text.clone());
    if !text.trim().is_empty() {
        blocks.push(PromptContentBlock::Text { text });
    }
    blocks.extend(attachments.unwrap_or_default());
    if blocks.is_empty() {
        return Err("消息不能为空".into());
    }
    let result = state
        .session_manager
        .send_prompt(&session_id, blocks)
        .await
        .map_err(|e| e.to_string())?;
    crate::memory::complete_turn(&window, &session_id, context, &result.stop_reason).await;
    Ok(result)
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
) -> Result<Option<sololab_protocol::SessionModesState>, String> {
    state
        .session_manager
        .set_model(&session_id, model_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_acp_speed(
    session_id: String,
    config_id: String,
    value: String,
    state: State<'_, DesktopHostState>,
) -> Result<Option<sololab_protocol::SessionSpeedState>, String> {
    state
        .session_manager
        .set_speed(&session_id, config_id, value)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_session_auto_approve(
    session_id: String,
    enabled: bool,
    state: State<'_, DesktopHostState>,
) {
    state.session_manager.set_auto_approve(&session_id, enabled);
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
pub fn resolve_acp_elicitation(
    elicitation_id: String,
    response: ElicitationResult,
    state: State<'_, DesktopHostState>,
) -> bool {
    state
        .session_manager
        .resolve_elicitation(&elicitation_id, response)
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
    state.images.remove(&session_id);
    Ok(())
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn title_bar_double_click(window: tauri::WebviewWindow) -> tauri::Result<()> {
    use objc2::{msg_send, runtime::NSObjectProtocol, sel};
    use objc2_app_kit::NSWindow;
    use objc2_foundation::{NSString, NSUserDefaults};

    // SAFETY: synchronous Tauri commands run on the main thread and the
    // invoking webview window owns the NSWindow for this call.
    let native = unsafe { &*window.ns_window()?.cast::<NSWindow>() };
    if window.is_fullscreen()? {
        return Ok(());
    }
    let action = NSUserDefaults::standardUserDefaults()
        .stringForKey(&NSString::from_str("AppleActionOnDoubleClick"))
        .map(|value| value.to_string());
    match action.as_deref() {
        Some("Minimize") => native.performMiniaturize(None),
        Some("None") => {}
        Some("Fill") if native.respondsToSelector(sel!(_zoomFill:)) => {
            // SAFETY: AppKit's Fill action takes a sender and returns void.
            unsafe {
                let _: () = msg_send![native, _zoomFill: native];
            }
        }
        _ => native.performZoom(None),
    }
    Ok(())
}
