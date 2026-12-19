//! ACP session lifecycle orchestrator (`initialize`, `session/list`, `session/load`, `session/new`, `session/prompt`,
//! `session/cancel`, `session/set_mode`, `session/set_model`) and `session/update` normalizer.

use crate::elicitations::ElicitationBroker;
use crate::fs_guard::WorkspaceFsGuard;
use crate::permissions::PermissionBroker;
use crate::terminal::ManagedTerminalPool;
use crate::transport::{AcpProcessTransport, AcpTransportConfig, TransportError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sololab_protocol::{
    AcpSessionInfo, AgentInfo, AgentProviderId, AvailableCommandInfo, CancelSessionParams,
    CreateTerminalParams, ElicitationCreateParams, ElicitationResult, FileChangeRecord,
    InitializeParams, InitializeResult, NewSessionParams, NewSessionResult, PlanEntry,
    PromptContentBlock, PromptParams, PromptResult, ReadTextFileParams, RequestPermissionOutcome,
    RequestPermissionParams, RpcError, SessionListPage, SessionModelsState, SessionModesState,
    SessionSpeedOption, SessionSpeedState, SetSessionConfigOptionParams, SetSessionModeParams,
    SetSessionModelParams, TerminalRefParams, ToolCallLocation, ToolCallSnapshot, WorkbenchEvent,
    WriteTextFileParams,
};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{broadcast, watch};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct StartSessionRequest {
    pub workbench_session_id: Option<String>,
    pub provider: AgentProviderId,
    pub transport: AcpTransportConfig,
    pub workspace_root: PathBuf,
    pub auto_approve: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSessionSummary {
    pub session_id: String,
    pub acp_session_id: String,
    pub read_only: bool,
    pub provider: AgentProviderId,
    pub cwd: String,
    pub agent_info: Option<AgentInfo>,
    pub modes: Option<SessionModesState>,
    pub models: Option<SessionModelsState>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<SessionSpeedState>,
}

fn codex_writer_busy(error: &TransportError) -> bool {
    matches!(error, TransportError::Rpc { reason, message, .. }
        if reason.as_deref() == Some("thread_active_writer") || message.contains("in use by another Codex client"))
}

pub const AGY_FULL_ACCESS: &str = "sololab-agy-full-access";
const SKIP_PERMISSIONS: &str = "--dangerously-skip-permissions";

fn add_agy_access_mode(state: &mut Option<SessionModesState>, full_access: bool) {
    let modes = state.get_or_insert_with(|| SessionModesState {
        current_mode_id: "default".into(),
        available_modes: vec![],
    });
    if modes.available_modes.is_empty() {
        modes
            .available_modes
            .push(sololab_protocol::SessionModeInfo {
                id: "default".into(),
                name: "Default".into(),
                description: None,
            });
    }
    modes
        .available_modes
        .push(sololab_protocol::SessionModeInfo {
            id: AGY_FULL_ACCESS.into(),
            name: "Full Access".into(),
            description: None,
        });
    if full_access {
        modes.current_mode_id = AGY_FULL_ACCESS.into();
    }
}

/// A host-provided MCP configuration and the resources it needs while connected.
#[derive(Clone)]
pub struct SessionMcp {
    pub config: Value,
    pub lease: Arc<dyn Send + Sync>,
}

/// A dropped/cancelled prompt must also revoke pending host tools. A late return
/// from a cancelled prompt cannot revoke a newer turn.
struct PromptGuard<'a>(&'a watch::Sender<Option<Uuid>>, Uuid);

impl Drop for PromptGuard<'_> {
    fn drop(&mut self) {
        self.0.send_if_modified(|turn| {
            if *turn != Some(self.1) {
                return false;
            }
            *turn = None;
            true
        });
    }
}

struct LiveSession {
    turn: watch::Sender<Option<Uuid>>,
    mcp: Vec<SessionMcp>,
    transport: AcpTransportConfig,
    model: Mutex<Option<String>>,
    speed: Arc<Mutex<Option<SessionSpeedState>>>,
    full_access: bool,
    summary: ActiveSessionSummary,
    process: AcpProcessTransport,
    fs_guard: Arc<WorkspaceFsGuard>,
}

pub struct AcpSessionManager {
    sessions: Mutex<HashMap<String, Arc<LiveSession>>>,
    permissions: Arc<PermissionBroker>,
    elicitations: Arc<ElicitationBroker>,
    terminals: Arc<ManagedTerminalPool>,
    event_tx: broadcast::Sender<WorkbenchEvent>,
}

impl Default for AcpSessionManager {
    fn default() -> Self {
        Self::new(HashMap::new())
    }
}

impl AcpSessionManager {
    pub fn new(inherited_env: HashMap<String, String>) -> Self {
        let (event_tx, _) = broadcast::channel(2048);
        Self {
            sessions: Mutex::new(HashMap::new()),
            permissions: Arc::new(PermissionBroker::new()),
            elicitations: Arc::new(ElicitationBroker::new()),
            terminals: Arc::new(ManagedTerminalPool::new(inherited_env)),
            event_tx,
        }
    }

    fn project_sessions(&self, root: &Path) -> (Vec<String>, Vec<u32>) {
        let mut ids = Vec::new();
        let mut agents = Vec::new();
        for (id, live) in self.sessions.lock().unwrap().iter() {
            if Path::new(&live.summary.cwd) == root {
                ids.push(id.clone());
                agents.extend(live.process.pid());
            }
        }
        (ids, agents)
    }

    pub async fn project_processes(
        &self,
        root: &Path,
    ) -> Result<Vec<crate::terminal::RunningProcess>, String> {
        let (ids, agents) = self.project_sessions(root);
        let mut rows = self.terminals.running(&ids);
        #[cfg(target_os = "macos")]
        if !agents.is_empty() {
            rows.extend(
                tokio::task::spawn_blocking(move || crate::services::services(&agents, true))
                    .await
                    .map_err(|e| e.to_string())??,
            );
        }
        #[cfg(not(target_os = "macos"))]
        let _ = agents;
        rows.sort_by(|a, b| {
            b.elapsed_seconds
                .cmp(&a.elapsed_seconds)
                .then(a.id.cmp(&b.id))
        });
        Ok(rows)
    }

    pub async fn stop_project_process(&self, root: &Path, id: String) -> Result<(), String> {
        let (ids, agents) = self.project_sessions(root);
        #[cfg(target_os = "macos")]
        if id.starts_with("service-") {
            return tokio::task::spawn_blocking(move || crate::services::stop(&agents, &id))
                .await
                .map_err(|e| e.to_string())?;
        }
        #[cfg(not(target_os = "macos"))]
        let _ = agents;
        self.terminals.stop_running(&ids, &id).await
    }

    pub fn subscribe(&self) -> broadcast::Receiver<WorkbenchEvent> {
        self.event_tx.subscribe()
    }

    /// Runs a lightweight `initialize` handshake probe against an ACP CLI binary and terminates cleanly.
    pub async fn probe_initialize(
        config: &AcpTransportConfig,
        timeout_duration: Duration,
    ) -> Result<InitializeResult, TransportError> {
        let noop_req = Arc::new(|method: String, _params: Option<Value>| async move {
            Err(RpcError::method_not_found(&method))
        });
        let noop_notif = Arc::new(|_method: String, _params: Option<Value>| {});

        let transport = AcpProcessTransport::spawn(config, noop_req, noop_notif)?;
        let init_params = InitializeParams::default();
        let init_future = transport
            .channel
            .request::<InitializeParams, InitializeResult>("initialize", &init_params);

        let result = match tokio::time::timeout(timeout_duration, init_future).await {
            Ok(res) => res,
            Err(_) => Err(TransportError::Timeout {
                method: "initialize".to_string(),
            }),
        };

        transport.terminate().await;
        result
    }

    pub async fn list_sessions(
        config: &AcpTransportConfig,
    ) -> Result<Vec<AcpSessionInfo>, TransportError> {
        Self::history_request(config, false, None).await
    }

    pub async fn list_codex_sessions(
        config: &AcpTransportConfig,
    ) -> Result<Vec<AcpSessionInfo>, TransportError> {
        Self::history_request(config, true, None).await
    }

    pub async fn set_codex_archived(
        config: &AcpTransportConfig,
        session_id: &str,
        archived: bool,
    ) -> Result<(), TransportError> {
        Self::history_request(config, true, Some((session_id, archived))).await?;
        Ok(())
    }

    async fn history_request(
        config: &AcpTransportConfig,
        codex: bool,
        change: Option<(&str, bool)>,
    ) -> Result<Vec<AcpSessionInfo>, TransportError> {
        let method = match change {
            Some((_, true)) => "_session/archive",
            Some((_, false)) => "_session/unarchive",
            None => "session/list",
        };
        let process = AcpProcessTransport::spawn(
            config,
            Arc::new(|method: String, _: Option<Value>| async move {
                Err(RpcError::method_not_found(&method))
            }),
            Arc::new(|_: String, _: Option<Value>| {}),
        )?;
        let result = tokio::time::timeout(Duration::from_secs(45), async {
            let mut init = json!(InitializeParams::default());
            if codex {
                init["clientCapabilities"]["_meta"] = json!({
                    "jetbrains": {"air": {"version": 1, "capabilities": ["sessionIndex"]}}
                });
            }
            let handshake: Value = process.channel.request("initialize", &init).await?;
            let supports_archive = codex
                && handshake
                    .pointer("/_meta/jetbrains/air/capabilities")
                    .and_then(Value::as_array)
                    .is_some_and(|caps| caps.iter().any(|cap| cap == "sessionArchive"));
            if let Some((id, _)) = change {
                if !supports_archive {
                    return Err(TransportError::Rpc {
                        code: -32601,
                        reason: None,
                        message: "当前 codex-acp 不支持原生归档，请更新适配器".into(),
                    });
                }
                let _: Value = process
                    .channel
                    .request(method, &json!({"sessionId": id}))
                    .await?;
                return Ok(Vec::new());
            }
            let mut sessions = Vec::new();
            let mut cursors = HashSet::new();
            let mut params = json!({});
            if supports_archive {
                params["_meta"] = json!({"jetbrains":{"air":{"list":{"archived":"all"}}}});
            }
            loop {
                let page: SessionListPage =
                    process.channel.request("session/list", &params).await?;
                sessions.extend(page.sessions);
                let Some(cursor) = page.next_cursor.filter(|c| !c.is_empty()) else {
                    break;
                };
                if !cursors.insert(cursor.clone()) {
                    return Err(TransportError::Rpc {
                        code: -32603,
                        reason: None,
                        message: "CLI 返回重复的会话分页游标".into(),
                    });
                }
                params["cursor"] = json!(cursor);
            }
            Ok(sessions)
        })
        .await;
        process.terminate().await;
        result.map_err(|_| TransportError::Timeout {
            method: method.into(),
        })?
    }

    pub async fn start_session(
        &self,
        req: StartSessionRequest,
    ) -> Result<ActiveSessionSummary, TransportError> {
        self.start_with_access(req, false).await
    }

    pub async fn start_with_access(
        &self,
        req: StartSessionRequest,
        full_access: bool,
    ) -> Result<ActiveSessionSummary, TransportError> {
        self.open_with_mcp(req, None, full_access, None)
            .await
            .map(|(summary, _)| summary)
    }

    pub async fn load_session(
        &self,
        req: StartSessionRequest,
        native_id: String,
    ) -> Result<(ActiveSessionSummary, Vec<WorkbenchEvent>), TransportError> {
        self.load_session_with_access(req, native_id, false).await
    }

    pub async fn load_session_with_access(
        &self,
        req: StartSessionRequest,
        native_id: String,
        full_access: bool,
    ) -> Result<(ActiveSessionSummary, Vec<WorkbenchEvent>), TransportError> {
        self.open_with_mcp(req, Some(native_id), full_access, None)
            .await
    }

    /// Replay history without registering a live session or accepting host callbacks.
    pub async fn preview_history(
        &self,
        req: StartSessionRequest,
        native_id: String,
    ) -> Result<(ActiveSessionSummary, Vec<WorkbenchEvent>), TransportError> {
        self.open_session(req, Some(native_id), true, false, Vec::new(), None)
            .await
    }

    pub async fn open_with_mcp(
        &self,
        req: StartSessionRequest,
        native_id: Option<String>,
        full_access: bool,
        mcp: impl IntoIterator<Item = SessionMcp>,
    ) -> Result<(ActiveSessionSummary, Vec<WorkbenchEvent>), TransportError> {
        self.open_session(
            req,
            native_id,
            false,
            full_access,
            mcp.into_iter().collect(),
            None,
        )
        .await
    }

    async fn open_session(
        &self,
        req: StartSessionRequest,
        native_id: Option<String>,
        preview: bool,
        full_access: bool,
        mcp: Vec<SessionMcp>,
        replacing: Option<(&Arc<LiveSession>, &str)>,
    ) -> Result<(ActiveSessionSummary, Vec<WorkbenchEvent>), TransportError> {
        let full_access = full_access && req.provider == AgentProviderId::Agy && !preview;
        let workbench_session_id = req
            .workbench_session_id
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        if req.auto_approve && !preview {
            self.permissions
                .set_session_auto_approve(&workbench_session_id, true);
        }
        if !preview {
            self.terminals
                .set_session_env(&workbench_session_id, req.transport.env.clone());
        }

        let fs_guard = replacing
            .map(|(old, _)| old.fs_guard.clone())
            .unwrap_or_else(|| Arc::new(WorkspaceFsGuard::new(req.workspace_root.clone())));

        let cb_session_id = workbench_session_id.clone();
        let cb_workspace_root = req.workspace_root.clone();
        let cb_permissions = Arc::clone(&self.permissions);
        let cb_elicitations = Arc::clone(&self.elicitations);
        let cb_fs = Arc::clone(&fs_guard);
        let cb_terminals = Arc::clone(&self.terminals);
        let cb_events = self.event_tx.clone();

        let request_handler = Arc::new(move |method: String, params: Option<Value>| {
            let sid = cb_session_id.clone();
            let ws_root = cb_workspace_root.clone();
            let perms = Arc::clone(&cb_permissions);
            let elicits = Arc::clone(&cb_elicitations);
            let fs = Arc::clone(&cb_fs);
            let terms = Arc::clone(&cb_terminals);
            let events = cb_events.clone();

            async move {
                if preview {
                    return Err(RpcError::method_not_found(&method));
                }
                dispatch_client_callback(
                    &sid, &ws_root, &method, params, &perms, &elicits, &fs, &terms, &events,
                )
                .await
            }
        });

        let notif_provider = req.provider.clone();
        let notif_session_id = workbench_session_id.clone();
        let notif_fs = Arc::clone(&fs_guard);
        let notif_events = self.event_tx.clone();
        let live_speed: Arc<Mutex<Option<SessionSpeedState>>> = Arc::new(Mutex::new(None));
        let notif_speed = Arc::clone(&live_speed);

        // A replay can exceed the live broadcast capacity. Return it atomically
        // with the load response, then resume normal streaming on this process.
        let replay = Arc::new(Mutex::new(native_id.as_ref().map(|_| Vec::new())));
        let pending = replay.clone();
        let expected = native_id.clone();
        let notification_handler = Arc::new(move |method: String, params: Option<Value>| {
            if method == "session/update" {
                if let Some(ref payload) = params {
                    if let (Some(id), Some(actual)) = (&expected, payload["sessionId"].as_str()) {
                        if id != actual {
                            return;
                        }
                    }
                    let mut buffer = pending.lock().unwrap();
                    let mut events = normalize_provider_update(
                        Some(&notif_provider),
                        &notif_session_id,
                        payload,
                        buffer.is_none().then_some(&notif_fs),
                    );
                    // Native mode updates cannot change a process-level permission flag.
                    if full_access {
                        events.retain(|event| !matches!(event, WorkbenchEvent::ModeChanged { .. }));
                    }
                    if let Some(history) = buffer.as_mut() {
                        // Replay was normalized without an fs_guard. AgentToolDiff
                        // records are display-only and own no rollback snapshot.
                        history.extend(events);
                        return;
                    }
                    for ev in events {
                        if let WorkbenchEvent::SpeedChanged { ref speed, .. } = ev {
                            *notif_speed.lock().unwrap() = speed.clone();
                        }
                        let _ = notif_events.send(ev);
                    }
                }
            }
        });

        let mut spawn_cfg = req.transport.clone();
        if full_access {
            spawn_cfg.args.push(SKIP_PERMISSIONS.into());
        }
        if spawn_cfg.cwd.is_none() {
            spawn_cfg.cwd = Some(req.workspace_root.to_string_lossy().to_string());
        }

        let process =
            AcpProcessTransport::spawn(&spawn_cfg, request_handler, notification_handler)?;

        let mut init = json!(InitializeParams::default());
        match req.provider {
            AgentProviderId::Codex => {
                init["clientCapabilities"]["_meta"] = json!({"terminal_output_delta":true})
            }
            AgentProviderId::Agy => init["clientCapabilities"]["_meta"] = json!({"antigravity":{}}),
            _ => {}
        }
        let init_res: InitializeResult = match tokio::time::timeout(
            Duration::from_secs(15),
            process.channel.request("initialize", &init),
        )
        .await
        {
            Ok(Ok(res)) => res,
            Ok(Err(e)) => {
                process.terminate().await;
                return Err(e);
            }
            Err(_) => {
                process.terminate().await;
                return Err(TransportError::Timeout {
                    method: "initialize".to_string(),
                });
            }
        };

        let cwd_str = req.workspace_root.to_string_lossy().to_string();
        let mcp_servers: Vec<_> = mcp.iter().map(|server| server.config.clone()).collect();
        let (method, params) = if let Some(id) = &native_id {
            (
                if preview && req.provider == AgentProviderId::Codex {
                    "_session/read"
                } else {
                    "session/load"
                },
                json!({"sessionId": id, "cwd": cwd_str, "mcpServers": mcp_servers}),
            )
        } else {
            (
                "session/new",
                serde_json::to_value(NewSessionParams {
                    cwd: cwd_str.clone(),
                    mcp_servers,
                })?,
            )
        };
        let mut read_only = preview;
        let open = async {
            let mut result: Value = match process.channel.request(method, &params).await {
                Ok(result) => result,
                Err(err @ TransportError::Rpc { .. })
                    if !preview
                        && native_id.is_some()
                        && req.provider == AgentProviderId::Codex
                        && codex_writer_busy(&err) =>
                {
                    // codex-acp can replay an occupied thread without taking its writer lock.
                    read_only = true;
                    *replay.lock().unwrap() = Some(Vec::new());
                    process
                        .channel
                        .request(
                            "_session/read",
                            &json!({"sessionId": native_id, "cwd": cwd_str, "mcpServers": []}),
                        )
                        .await
                        .map_err(|_| err)?
                }
                Err(err) => return Err(err),
            };
            if let Some(id) = &native_id {
                // ACP load returns configuration only. Keep the CLI's original ID.
                if result.is_null() {
                    result = json!({});
                }
                if let Some(obj) = result.as_object_mut() {
                    obj.insert("sessionId".into(), json!(id));
                }
            }
            let mut result: NewSessionResult = serde_json::from_value(result)?;
            if let Some((old, target)) = replacing {
                let model = old.model.lock().unwrap().clone();
                if let Some(id) = model {
                    if result.models.as_ref().map(|m| &m.current_model_id) != Some(&id) {
                        let _: Value = process
                            .channel
                            .request(
                                "session/set_model",
                                &SetSessionModelParams {
                                    session_id: result.session_id.clone(),
                                    model_id: id.clone(),
                                },
                            )
                            .await?;
                    }
                    result.models = old.summary.models.clone();
                    if let Some(models) = &mut result.models {
                        models.current_model_id = id;
                    }
                }
                if !full_access {
                    let _: Value = process
                        .channel
                        .request(
                            "session/set_mode",
                            &SetSessionModeParams {
                                session_id: result.session_id.clone(),
                                mode_id: target.into(),
                            },
                        )
                        .await?;
                    if let Some(modes) = &mut result.modes {
                        modes.current_mode_id = target.into();
                    }
                }
            }
            if req.provider == AgentProviderId::Agy {
                add_agy_access_mode(&mut result.modes, full_access);
            }
            Ok::<NewSessionResult, TransportError>(result)
        };
        let new_sess_res = match tokio::time::timeout(
            Duration::from_secs(if native_id.is_some() { 90 } else { 20 }),
            open,
        )
        .await
        {
            Ok(Ok(res)) => res,
            Ok(Err(e)) => {
                process.terminate().await;
                return Err(e);
            }
            Err(_) => {
                process.terminate().await;
                return Err(TransportError::Timeout {
                    method: method.to_string(),
                });
            }
        };

        let speed = extract_speed_state(&new_sess_res.config_options);
        *live_speed.lock().unwrap() = speed.clone();

        let summary = ActiveSessionSummary {
            session_id: workbench_session_id.clone(),
            acp_session_id: new_sess_res.session_id.clone(),
            read_only,
            provider: req.provider.clone(),
            cwd: cwd_str,
            agent_info: init_res.agent_info,
            modes: new_sess_res.modes.clone(),
            models: new_sess_res.models.clone(),
            speed: speed.clone(),
        };

        if read_only {
            process.terminate().await;
            let history = replay.lock().unwrap().take().unwrap_or_default();
            return Ok((summary, history));
        }

        let live = Arc::new(LiveSession {
            turn: watch::channel(None).0,
            mcp,
            transport: req.transport,
            model: Mutex::new(summary.models.as_ref().map(|m| m.current_model_id.clone())),
            speed: live_speed,
            full_access,
            summary: summary.clone(),
            process,
            fs_guard,
        });

        // Commit only after load and configuration succeed. Never resurrect a closed session.
        let installed = {
            let mut map = self.sessions.lock().unwrap();
            if replacing.is_some_and(|(old, _)| {
                !map.get(&workbench_session_id)
                    .is_some_and(|current| Arc::ptr_eq(old, current))
            }) {
                false
            } else {
                map.insert(workbench_session_id.clone(), live.clone());
                true
            }
        };
        if !installed {
            live.process.terminate().await;
            return Err(TransportError::ChannelClosed);
        }
        if let Some((old, _)) = replacing {
            old.turn.send_replace(None);
            old.process.terminate().await;
        }

        if native_id.is_none() {
            let _ = self.event_tx.send(WorkbenchEvent::SessionInitialized {
                session_id: workbench_session_id,
                acp_session_id: new_sess_res.session_id,
                provider: req.provider,
                modes: new_sess_res.modes,
                models: new_sess_res.models,
                speed,
            });
        }
        let history = replay.lock().unwrap().take().unwrap_or_default();
        Ok((summary, history))
    }

    /// Subscribe only while a writable session is processing a prompt.
    /// Any change invalidates this invocation, including a subsequent prompt.
    pub fn active_prompt(&self, id: &str) -> Option<watch::Receiver<Option<Uuid>>> {
        let session = self.get_live_session(id).ok()?;
        let mut receiver = session.turn.subscribe();
        receiver.borrow_and_update().as_ref()?;
        Some(receiver)
    }

    pub async fn send_prompt(
        &self,
        workbench_session_id: &str,
        prompt: Vec<PromptContentBlock>,
    ) -> Result<PromptResult, TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        let guard = PromptGuard(&live.turn, Uuid::new_v4());
        live.turn.send_replace(Some(guard.1));
        let params = PromptParams {
            session_id: live.summary.acp_session_id.clone(),
            prompt,
        };

        match live
            .process
            .channel
            .request::<PromptParams, PromptResult>("session/prompt", &params)
            .await
        {
            Ok(res) => {
                let _ = self.event_tx.send(WorkbenchEvent::TurnCompleted {
                    session_id: workbench_session_id.to_string(),
                    stop_reason: res.stop_reason.clone(),
                    turn_tokens: res.usage.clone(),
                });
                Ok(res)
            }
            Err(err) => {
                let _ = self.event_tx.send(WorkbenchEvent::SessionError {
                    session_id: workbench_session_id.to_string(),
                    message: err.to_string(),
                });
                Err(err)
            }
        }
    }

    pub fn cancel_prompt(&self, workbench_session_id: &str) -> Result<(), TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        live.turn.send_replace(None);
        // Per ACP v1 spec: cancel all waiting permission prompts and elicitations first.
        let cancelled = self.permissions.cancel_session(workbench_session_id);
        for (approval_id, outcome) in cancelled {
            let _ = self.event_tx.send(WorkbenchEvent::PermissionResolved {
                session_id: workbench_session_id.to_string(),
                approval_id,
                outcome,
            });
        }
        let cancelled_elicitations = self.elicitations.cancel_session(workbench_session_id);
        for (elicitation_id, response) in cancelled_elicitations {
            let _ = self.event_tx.send(WorkbenchEvent::ElicitationResolved {
                session_id: workbench_session_id.to_string(),
                elicitation_id,
                response,
            });
        }

        live.process.channel.notify(
            "session/cancel",
            &CancelSessionParams {
                session_id: live.summary.acp_session_id.clone(),
            },
        )
    }

    pub async fn set_mode(
        &self,
        workbench_session_id: &str,
        mode_id: String,
    ) -> Result<(), TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        let full_access = mode_id == AGY_FULL_ACCESS;
        if live.summary.provider == AgentProviderId::Agy && (full_access || live.full_access) {
            if full_access == live.full_access {
                return Ok(());
            }
            let request = StartSessionRequest {
                workbench_session_id: Some(workbench_session_id.into()),
                provider: AgentProviderId::Agy,
                transport: live.transport.clone(),
                workspace_root: PathBuf::from(&live.summary.cwd),
                auto_approve: false,
            };
            self.open_session(
                request,
                Some(live.summary.acp_session_id.clone()),
                false,
                full_access,
                live.mcp.clone(),
                Some((&live, &mode_id)),
            )
            .await?;
        } else {
            let _: Value = live
                .process
                .channel
                .request(
                    "session/set_mode",
                    &SetSessionModeParams {
                        session_id: live.summary.acp_session_id.clone(),
                        mode_id: mode_id.clone(),
                    },
                )
                .await?;
        }
        let _ = self.event_tx.send(WorkbenchEvent::ModeChanged {
            session_id: workbench_session_id.to_string(),
            mode_id,
        });
        Ok(())
    }

    pub async fn set_model(
        &self,
        workbench_session_id: &str,
        model_id: String,
    ) -> Result<Option<SessionModesState>, TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        // Pi advertises thinking levels per model. The legacy set_model response
        // is empty, whereas set_config_option returns the updated catalog.
        if live.summary.provider == AgentProviderId::Pi {
            let result: Result<Value, _> = live
                .process
                .channel
                .request(
                    "session/set_config_option",
                    &json!({
                        "sessionId": live.summary.acp_session_id,
                        "configId": "model",
                        "value": model_id,
                    }),
                )
                .await;
            match result {
                Ok(config) => return Ok(pi_thinking_modes(&config)),
                Err(TransportError::Rpc { code: -32601, .. }) => {}
                Err(err) => return Err(err),
            }
        }
        let _: Value = live
            .process
            .channel
            .request(
                "session/set_model",
                &SetSessionModelParams {
                    session_id: live.summary.acp_session_id.clone(),
                    model_id: model_id.clone(),
                },
            )
            .await?;
        *live.model.lock().unwrap() = Some(model_id);
        Ok(None)
    }

    pub fn live_summary(&self, id: &str) -> Option<ActiveSessionSummary> {
        Some(self.get_live_session(id).ok()?.summary.clone())
    }

    pub fn session_speed(&self, workbench_session_id: &str) -> Option<SessionSpeedState> {
        let live = self.get_live_session(workbench_session_id).ok()?;
        let guard = live.speed.lock().ok()?;
        guard.clone()
    }

    pub async fn set_speed(
        &self,
        workbench_session_id: &str,
        config_id: String,
        value: String,
    ) -> Result<Option<SessionSpeedState>, TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        let response: Value = live
            .process
            .channel
            .request(
                "session/set_config_option",
                &SetSessionConfigOptionParams {
                    session_id: live.summary.acp_session_id.clone(),
                    config_id,
                    value,
                },
            )
            .await?;
        let updated = response
            .get("configOptions")
            .and_then(Value::as_array)
            .and_then(|options| extract_speed_state(options));
        *live.speed.lock().unwrap() = updated.clone();
        let _ = self.event_tx.send(WorkbenchEvent::SpeedChanged {
            session_id: workbench_session_id.to_string(),
            speed: updated.clone(),
        });
        Ok(updated)
    }

    pub fn set_auto_approve(&self, workbench_session_id: &str, enabled: bool) {
        self.permissions
            .set_session_auto_approve(workbench_session_id, enabled);
    }

    pub fn resolve_permission(&self, approval_id: &str, outcome: RequestPermissionOutcome) -> bool {
        self.permissions.resolve(approval_id, outcome).is_some()
    }

    pub fn resolve_elicitation(&self, elicitation_id: &str, response: ElicitationResult) -> bool {
        self.elicitations
            .resolve(elicitation_id, response)
            .is_some()
    }

    pub async fn rollback_file_change(
        &self,
        workbench_session_id: &str,
        change_id: &str,
    ) -> Result<FileChangeRecord, TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        let record = live
            .fs_guard
            .rollback_change(change_id)
            .await
            .map_err(TransportError::from)?;

        let _ = self.event_tx.send(WorkbenchEvent::FileDiffRecorded {
            session_id: workbench_session_id.to_string(),
            change: record.clone(),
        });
        Ok(record)
    }

    pub async fn close_session(&self, workbench_session_id: &str) {
        self.permissions.clear_session(workbench_session_id);
        self.elicitations.cancel_session(workbench_session_id);
        self.terminals.shutdown_session(workbench_session_id);

        let removed = self
            .sessions
            .lock()
            .ok()
            .and_then(|mut map| map.remove(workbench_session_id));
        if let Some(live) = removed {
            live.turn.send_replace(None);
            live.process.terminate().await;
            let _ = self.event_tx.send(WorkbenchEvent::SessionClosed {
                session_id: workbench_session_id.to_string(),
            });
        }
    }

    pub async fn shutdown_all(&self) {
        let ids: Vec<String> = self
            .sessions
            .lock()
            .map(|map| map.keys().cloned().collect())
            .unwrap_or_default();
        for id in ids {
            self.close_session(&id).await;
        }
    }

    fn get_live_session(
        &self,
        workbench_session_id: &str,
    ) -> Result<Arc<LiveSession>, TransportError> {
        self.sessions
            .lock()
            .ok()
            .and_then(|map| map.get(workbench_session_id).cloned())
            .ok_or(TransportError::ChannelClosed)
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn dispatch_client_callback(
    workbench_session_id: &str,
    workspace_root: &PathBuf,
    method: &str,
    params: Option<Value>,
    permissions: &PermissionBroker,
    elicitations: &ElicitationBroker,
    fs_guard: &WorkspaceFsGuard,
    terminals: &ManagedTerminalPool,
    event_tx: &broadcast::Sender<WorkbenchEvent>,
) -> Result<Value, RpcError> {
    let raw = params.unwrap_or(Value::Null);

    match method {
        "session/request_permission" => {
            let parsed: RequestPermissionParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid request_permission params: {e}"))
            })?;
            let res = permissions
                .handle_permission_request(workbench_session_id, parsed, event_tx)
                .await;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "elicitation/create" => {
            let parsed: ElicitationCreateParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid elicitation/create params: {e}"))
            })?;
            let res = elicitations
                .handle_elicitation_request(workbench_session_id, parsed, event_tx)
                .await?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "fs/read_text_file" => {
            let parsed: ReadTextFileParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid fs/read_text_file params: {e}"))
            })?;
            let res = fs_guard.read_text_file(parsed).await?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "fs/write_text_file" => {
            let parsed: WriteTextFileParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid fs/write_text_file params: {e}"))
            })?;
            let change = fs_guard
                .write_text_file(workbench_session_id, parsed)
                .await?;
            let _ = event_tx.send(WorkbenchEvent::FileDiffRecorded {
                session_id: workbench_session_id.to_string(),
                change,
            });
            Ok(json!({}))
        }
        "terminal/create" => {
            let parsed: CreateTerminalParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid terminal/create params: {e}"))
            })?;
            let res = terminals
                .create_terminal(workbench_session_id, workspace_root, parsed, event_tx)
                .await?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/output" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid terminal/output params: {e}"))
            })?;
            let res = terminals.terminal_output(&parsed.terminal_id)?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/wait_for_exit" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid terminal/wait_for_exit params: {e}"))
            })?;
            let exit_status = terminals.wait_for_exit(&parsed.terminal_id).await?;
            serde_json::to_value(exit_status).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/kill" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid terminal/kill params: {e}"))
            })?;
            terminals.kill_terminal(&parsed.terminal_id)?;
            Ok(json!({}))
        }
        "terminal/release" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw).map_err(|e| {
                RpcError::invalid_params(format!("Invalid terminal/release params: {e}"))
            })?;
            terminals.release_terminal(&parsed.terminal_id)?;
            Ok(json!({}))
        }
        other => Err(RpcError::method_not_found(other)),
    }
}

/// Normalizes lenient ACP v1 `session/update` notification payloads into strongly-typed `WorkbenchEvent`s.
pub fn normalize_session_update(
    workbench_session_id: &str,
    params: &Value,
    fs_guard: Option<&WorkspaceFsGuard>,
) -> Vec<WorkbenchEvent> {
    normalize_provider_update(None, workbench_session_id, params, fs_guard)
}

pub(crate) fn normalize_provider_update(
    provider: Option<&AgentProviderId>,
    workbench_session_id: &str,
    params: &Value,
    fs_guard: Option<&WorkspaceFsGuard>,
) -> Vec<WorkbenchEvent> {
    // The public standalone normalizer also accepts unlabelled ACP fixtures.
    let agy = matches!(provider, None | Some(AgentProviderId::Agy));
    let codex = matches!(provider, None | Some(AgentProviderId::Codex));
    let mut events = Vec::new();
    let Some(update) = params.get("update") else {
        return events;
    };
    let Some(kind) = update.get("sessionUpdate").and_then(Value::as_str) else {
        return events;
    };

    match kind {
        "usage_update" => {
            let (Some(used), Some(size)) = (
                update["used"].as_u64(),
                update["size"].as_u64().filter(|n| *n > 0),
            ) else {
                return events;
            };
            let cost = &update["cost"];
            let cost_usd = if cost["currency"] == "USD" {
                cost["amount"].as_f64()
            } else {
                None
            };
            let turn_tokens = update
                .pointer("/_meta/antigravity/turnUsage")
                .and_then(|tokens| serde_json::from_value(tokens.clone()).ok());
            events.push(WorkbenchEvent::UsageUpdated {
                session_id: workbench_session_id.to_owned(),
                usage: sololab_protocol::ContextUsageSnapshot {
                    used,
                    size,
                    cost_usd,
                    turn_tokens,
                },
            });
        }
        "agent_message_chunk" => {
            if let Some((mime, data)) = inline_image(&update["content"]) {
                events.push(WorkbenchEvent::MessageImage {
                    session_id: workbench_session_id.to_string(),
                    mime_type: mime.to_owned(),
                    data: data.to_owned(),
                });
                return events;
            }
            if let Some(text) = extract_content_text(update) {
                let message_id = update
                    .get("messageId")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(WorkbenchEvent::MessageDelta {
                    phase: update
                        .get("phase")
                        .or_else(|| update.pointer("/_meta/codex/phase"))
                        .filter(|_| codex)
                        .and_then(|value| serde_json::from_value(value.clone()).ok()),
                    session_id: workbench_session_id.to_string(),
                    message_id,
                    text,
                });
            }
        }
        "agent_thought_chunk" => {
            if let Some(text) = extract_content_text(update) {
                let message_id = update
                    .get("messageId")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(WorkbenchEvent::ThoughtDelta {
                    session_id: workbench_session_id.to_string(),
                    message_id,
                    text,
                });
            }
        }
        "user_message_chunk" => {
            let image_url = image_source(&update["content"]);
            let text = if image_url.is_some() {
                Some(String::new())
            } else {
                extract_content_text(update)
            };
            if let Some(text) = text {
                let message_id = update
                    .get("messageId")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(WorkbenchEvent::UserMessageDelta {
                    image_url,
                    session_id: workbench_session_id.to_string(),
                    message_id,
                    text,
                });
            }
        }
        "tool_call" | "tool_call_update" => {
            // Failed updates remain visible and cannot overwrite the previous plan.
            if agy
                && !matches!(
                    update.get("status").and_then(Value::as_str),
                    Some("failed" | "cancelled" | "canceled")
                )
            {
                if let Some(entries) = extract_update_steps_plan(update) {
                    events.push(WorkbenchEvent::PlanUpdated {
                        session_id: workbench_session_id.to_string(),
                        entries,
                    });
                    return events;
                }
                if is_update_steps_tool(update) {
                    return events;
                }
            }
            if let Some(tool_call_id) = update.get("toolCallId").and_then(Value::as_str) {
                let mut text_parts = Vec::new();
                let mut image_urls = Vec::new();
                let mut terminal_id = None;

                if let Some(items) = update.get("content").and_then(Value::as_array) {
                    for item in items {
                        match item.get("type").and_then(Value::as_str) {
                            Some("content") => {
                                if let Some(src) = image_source(&item["content"]) {
                                    image_urls.push(src);
                                }
                                if let Some(t) = item
                                    .get("content")
                                    .and_then(|c| c.get("text"))
                                    .and_then(Value::as_str)
                                {
                                    text_parts.push(t.to_string());
                                }
                            }
                            Some("terminal") => {
                                terminal_id = item
                                    .get("terminalId")
                                    .and_then(Value::as_str)
                                    .map(str::to_string);
                            }
                            Some("diff") => {
                                if let (Some(path_str), Some(new_text)) = (
                                    item.get("path").and_then(Value::as_str),
                                    item.get("newText").and_then(Value::as_str),
                                ) {
                                    let old_text = item
                                        .get("oldText")
                                        .and_then(Value::as_str)
                                        .map(str::to_string);
                                    let change = if let Some(guard) = fs_guard {
                                        guard.record_agent_diff(
                                            workbench_session_id,
                                            Path::new(path_str),
                                            old_text,
                                            new_text.to_string(),
                                        )
                                    } else {
                                        crate::fs_guard::build_file_change_record(
                                            workbench_session_id,
                                            path_str,
                                            old_text,
                                            new_text.to_string(),
                                            sololab_protocol::FileChangeSource::AgentToolDiff,
                                        )
                                    };
                                    events.push(WorkbenchEvent::FileDiffRecorded {
                                        session_id: workbench_session_id.to_string(),
                                        change,
                                    });
                                }
                            }
                            _ => {}
                        }
                    }
                }

                let locations = update
                    .get("locations")
                    .cloned()
                    .and_then(|v| serde_json::from_value::<Vec<ToolCallLocation>>(v).ok())
                    .unwrap_or_default();

                let meta = &update["_meta"];
                let output_delta = meta
                    .pointer("/terminal_output_delta/data")
                    .filter(|_| codex)
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                // agy marks run_command completed even when its process exits 1.
                // Only the command reporter owns this nested exit code.
                let agy_command = agy && update["name"] == "run_command";
                let exit_status = meta
                    .get("terminal_exit")
                    .filter(|_| codex)
                    .or_else(|| update.get("rawOutput").filter(|_| agy_command))
                    .and_then(|exit| {
                        let exit_code = exit["exit_code"]
                            .as_u64()
                            .and_then(|n| u32::try_from(n).ok());
                        let signal = exit["signal"].as_str().map(str::to_owned);
                        (exit_code.is_some() || signal.is_some())
                            .then_some(sololab_protocol::TerminalExitStatus { exit_code, signal })
                    });
                // Codex sends the MCP marker on start, but the result envelope
                // alone on completion. History combines them in one snapshot.
                let raw = &update["rawOutput"];
                if codex && raw.get("error").is_some() && raw.get("result").is_some() {
                    let needs_text = text_parts.is_empty();
                    let needs_images = image_urls.is_empty();
                    if let Some(parts) = raw.pointer("/result/content").and_then(Value::as_array) {
                        for part in parts {
                            if needs_text && part["type"] == "text" {
                                if let Some(text) = part["text"].as_str() {
                                    text_parts.push(text.to_owned());
                                }
                            }
                            if needs_images {
                                if let Some(src) = image_source(part) {
                                    image_urls.push(src);
                                }
                            }
                        }
                    }
                    if text_parts.is_empty() {
                        if let Some(error) = raw["error"]["message"]
                            .as_str()
                            .or_else(|| raw["error"].as_str())
                        {
                            text_parts.push(error.to_owned());
                        } else if let Some(value) = raw
                            .pointer("/result/structuredContent")
                            .filter(|v| !v.is_null())
                        {
                            text_parts.push(value.to_string());
                        }
                    }
                }
                let snapshot = ToolCallSnapshot {
                    output_delta,
                    exit_status,
                    auto_review: if codex && tool_call_id.starts_with("guardian_assessment:") {
                        match raw.pointer("/review/status").and_then(Value::as_str) {
                            Some(status @ ("approved" | "denied")) => {
                                Some(sololab_protocol::AutoReview {
                                    approved: status == "approved",
                                    decision: None,
                                    trigger: None,
                                })
                            }
                            _ => None,
                        }
                    } else if agy {
                        sololab_protocol::AutoReview::from_meta(meta)
                    } else {
                        None
                    },
                    tool_name: update["name"].as_str().filter(|_| agy).map(str::to_owned),
                    is_mcp: if agy && update["name"] == "call_mcp_tool" {
                        Some(true)
                    } else {
                        meta.get("is_mcp_tool_call")
                            .filter(|_| codex)
                            .and_then(Value::as_bool)
                    },
                    tool_call_id: tool_call_id.to_string(),
                    title: update
                        .get("title")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    kind: update
                        .get("kind")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    status: update
                        .get("status")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    locations,
                    image_urls,
                    text_output: if text_parts.is_empty() {
                        // Some search/list reporters send only a plain rawOutput.
                        update
                            .get("rawOutput")
                            .and_then(|raw| {
                                raw.as_str().or_else(|| {
                                    raw.get("output")
                                        .filter(|_| agy_command)
                                        .and_then(Value::as_str)
                                })
                            })
                            .map(str::to_owned)
                    } else {
                        Some(text_parts.join("\n"))
                    },
                    terminal_id,
                    raw_input: update.get("rawInput").cloned(),
                };

                events.push(WorkbenchEvent::ToolCallUpdated {
                    session_id: workbench_session_id.to_string(),
                    tool_call: snapshot,
                });
            }
        }
        "plan" => {
            if let Some(entries) = update.get("entries").and_then(parse_plan_entries) {
                events.push(WorkbenchEvent::PlanUpdated {
                    session_id: workbench_session_id.to_string(),
                    entries,
                });
            }
        }
        "plan_update" => {
            let entries_val = update
                .get("plan")
                .and_then(|p| p.get("entries"))
                .or_else(|| update.get("entries"));
            if let Some(entries) = entries_val.and_then(parse_plan_entries) {
                events.push(WorkbenchEvent::PlanUpdated {
                    session_id: workbench_session_id.to_string(),
                    entries,
                });
            }
        }
        "plan_removed" => {
            events.push(WorkbenchEvent::PlanUpdated {
                session_id: workbench_session_id.to_string(),
                entries: Vec::new(),
            });
        }
        "available_commands_update" => {
            if let Some(arr) = update.get("availableCommands").and_then(Value::as_array) {
                let commands = arr
                    .iter()
                    .filter_map(|item| {
                        let name = item.get("name")?.as_str()?.to_string();
                        let description = item
                            .get("description")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        let input_hint = item
                            .get("input")
                            .and_then(|inp| inp.get("hint"))
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        Some(AvailableCommandInfo {
                            name,
                            description,
                            input_hint,
                        })
                    })
                    .collect();
                events.push(WorkbenchEvent::AvailableCommandsUpdated {
                    session_id: workbench_session_id.to_string(),
                    commands,
                });
            }
        }
        "session_info_update" => {
            if let Some(title) = update["title"].as_str().filter(|s| !s.trim().is_empty()) {
                events.push(WorkbenchEvent::SessionTitleUpdated {
                    session_id: workbench_session_id.to_string(),
                    title: title.to_string(),
                });
            }
        }
        "current_mode_update" => {
            if let Some(mode_id) = update.get("currentModeId").and_then(Value::as_str) {
                events.push(WorkbenchEvent::ModeChanged {
                    session_id: workbench_session_id.to_string(),
                    mode_id: mode_id.to_string(),
                });
            }
        }
        "config_option_update" => {
            if let Some(options) = update.get("configOptions").and_then(Value::as_array) {
                events.push(WorkbenchEvent::SpeedChanged {
                    session_id: workbench_session_id.to_string(),
                    speed: extract_speed_state(options),
                });
            }
        }
        _ => {}
    }

    events
}

fn normalize_plan_status(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "done" | "completed" => "completed".to_string(),
        "in_progress" | "in-progress" | "running" => "in_progress".to_string(),
        "skipped" | "cancelled" | "canceled" => "skipped".to_string(),
        "failed" | "error" => "failed".to_string(),
        _ => "pending".to_string(),
    }
}

fn is_known_step_status(raw: &str) -> bool {
    matches!(
        raw.trim().to_ascii_lowercase().as_str(),
        "pending"
            | "in_progress"
            | "in-progress"
            | "running"
            | "done"
            | "completed"
            | "skipped"
            | "cancelled"
            | "canceled"
            | "failed"
            | "error"
    )
}

fn parse_plan_entries(value: &Value) -> Option<Vec<PlanEntry>> {
    let mut entries = serde_json::from_value::<Vec<PlanEntry>>(value.clone()).ok()?;
    for entry in &mut entries {
        entry.status = normalize_plan_status(&entry.status);
    }
    Some(entries)
}

fn is_update_steps_tool(update: &Value) -> bool {
    if update.get("name").and_then(Value::as_str) == Some("update_steps") {
        return true;
    }
    update
        .get("title")
        .and_then(Value::as_str)
        .is_some_and(|title| title.to_ascii_lowercase().contains("update_steps"))
}

fn extract_update_steps_plan(update: &Value) -> Option<Vec<PlanEntry>> {
    let input = update.get("rawInput").or_else(|| update.get("args"))?;
    let input_obj = input.as_object()?;
    let steps = input_obj.get("steps").and_then(Value::as_array)?;
    if steps.is_empty() {
        return None;
    }

    let explicit_tool = is_update_steps_tool(update);
    if !explicit_tool {
        let allowed_kind = update
            .get("kind")
            .and_then(Value::as_str)
            .is_none_or(|k| k == "other" || k == "think");
        if !allowed_kind || input_obj.len() != 1 {
            return None;
        }
        let all_valid_steps = steps.iter().all(|step| {
            step.get("title")
                .and_then(Value::as_str)
                .is_some_and(|t| !t.trim().is_empty())
                && step
                    .get("status")
                    .and_then(Value::as_str)
                    .is_some_and(is_known_step_status)
        });
        if !all_valid_steps {
            return None;
        }
    }

    let entries: Vec<PlanEntry> = steps
        .iter()
        .filter_map(|step| {
            let content = step
                .get("title")
                .or_else(|| step.get("content"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())?
                .to_string();
            let status = step
                .get("status")
                .and_then(Value::as_str)
                .map(normalize_plan_status)
                .unwrap_or_else(|| "pending".to_string());
            let priority = step
                .get("priority")
                .and_then(Value::as_str)
                .map(str::to_string);
            Some(PlanEntry {
                content,
                priority,
                status,
            })
        })
        .collect();
    (!entries.is_empty()).then_some(entries)
}

fn inline_image(content: &Value) -> Option<(&str, &str)> {
    let (source, field) = match content["type"].as_str()? {
        "image" => (content, "data"),
        "resource" => (&content["resource"], "blob"),
        _ => return None,
    };
    let mime = source["mimeType"].as_str()?;
    let data = source[field].as_str()?;
    (matches!(
        mime,
        "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/avif"
    ) && !data.is_empty()
        && data.len() <= 32 * 1024 * 1024
        && data
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'=')))
    .then_some((mime, data))
}

fn image_source(content: &Value) -> Option<String> {
    if let Some((mime, data)) = inline_image(content) {
        return Some(format!("data:{mime};base64,{data}"));
    }
    let resource = match content["type"].as_str()? {
        "resource_link" => content,
        "resource" => &content["resource"],
        _ => return None,
    };
    let uri = resource["uri"].as_str()?;
    let extension = uri.rsplit_once('.')?.1.to_ascii_lowercase();
    ((uri.starts_with("file:///") || (uri.starts_with('/') && !uri.starts_with("//")))
        && matches!(
            extension.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif" | "icns"
        ))
    .then(|| uri.to_owned())
}

fn extract_content_text(update: &Value) -> Option<String> {
    let content = update.get("content")?;
    match content["type"].as_str()? {
        "text" => content["text"].as_str().map(str::to_owned),
        "image" => Some("[图片]".into()),
        "audio" => Some("[音频]".into()),
        "resource_link" => Some(format!(
            "[附件：{}]",
            content["name"].as_str().unwrap_or("文件")
        )),
        "resource" => Some("[附件]".into()),
        _ => None,
    }
}

fn parse_speed_option(option: &Value) -> Option<SessionSpeedOption> {
    let value = option.get("value")?.as_str()?.to_owned();
    let name = option
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(&value)
        .to_owned();
    let description = option
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_owned);
    Some(SessionSpeedOption {
        value,
        name,
        description,
    })
}

fn extract_speed_state(config_options: &[Value]) -> Option<SessionSpeedState> {
    let speed = config_options.iter().find(|option| {
        option.get("category").and_then(Value::as_str) == Some("speed")
            || option.get("id").and_then(Value::as_str) == Some("fast-mode")
    })?;
    let config_id = speed.get("id")?.as_str()?.to_owned();
    let current_value = speed.get("currentValue")?.as_str()?.to_owned();
    let mut available_options = Vec::new();
    for entry in speed.get("options")?.as_array()? {
        if let Some(grouped) = entry.get("options").and_then(Value::as_array) {
            available_options.extend(grouped.iter().filter_map(parse_speed_option));
        } else if let Some(parsed) = parse_speed_option(entry) {
            available_options.push(parsed);
        }
    }
    available_options
        .iter()
        .any(|option| option.value == current_value)
        .then_some(SessionSpeedState {
            config_id,
            current_value,
            available_options,
        })
}

fn pi_thinking_modes(config: &Value) -> Option<SessionModesState> {
    let level = config["configOptions"]
        .as_array()?
        .iter()
        .find(|option| option["category"] == "thought_level")?;
    let current_mode_id = level["currentValue"].as_str()?.to_owned();
    let available_modes: Vec<_> = level["options"]
        .as_array()?
        .iter()
        .filter_map(|option| {
            let id = option["value"].as_str()?.to_owned();
            Some(sololab_protocol::SessionModeInfo {
                name: option["name"].as_str().unwrap_or(&id).to_owned(),
                id,
                description: None,
            })
        })
        .collect();
    available_modes
        .iter()
        .any(|mode| mode.id == current_mode_id)
        .then_some(SessionModesState {
            current_mode_id,
            available_modes,
        })
}

#[test]
fn pi_model_change_reads_only_the_new_thinking_levels() {
    let modes = pi_thinking_modes(&json!({"configOptions": [
        {"category": "model", "currentValue": "deepseek/pro"},
        {"category": "thought_level", "currentValue": "high", "options": [
            {"value": "off", "name": "Thinking: off"},
            {"value": "high", "name": "Thinking: high"},
            {"value": "max", "name": "Thinking: max"}
        ]}
    ]}))
    .unwrap();
    assert_eq!(modes.current_mode_id, "high");
    assert_eq!(modes.available_modes.len(), 3);
    assert_eq!(modes.available_modes[2].id, "max");
}

#[cfg(unix)]
#[tokio::test]
async fn agy_full_access_reloads_only_the_selected_session_and_restores_permissions() {
    // Echo startup arguments in the agent name so we verify the actual process boundary.
    let script = r#"
        id=0
        while IFS= read -r line; do
            id=$((id+1))
            case "$line" in
                *initialize*) result='{"agentInfo":{"name":"agy '"$*"'"}}' ;;
                *session/new*) result='{"sessionId":"native","models":{"currentModelId":"a"}}' ;;
                *session/load*native*) result='{"models":{"currentModelId":"a"}}' ;;
                *session/set_model*'"modelId":"b"'*) result='{}' ;;
                *session/set_mode*'"modeId":"plan"'*) [ "$#" = 1 ] || exit 1; result='{}' ;;
                *) exit 1 ;;
            esac
            printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$id" "$result"
        done
    "#;
    let request = StartSessionRequest {
        workbench_session_id: None,
        provider: AgentProviderId::Agy,
        transport: AcpTransportConfig {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into(), "mock".into(), "acp".into()],
            cwd: None,
            env: HashMap::new(),
        },
        workspace_root: std::env::temp_dir(),
        auto_approve: false,
    };
    let manager = AcpSessionManager::default();
    let normal = manager.start_session(request.clone()).await.unwrap();
    let full = manager.start_with_access(request, true).await.unwrap();
    assert_eq!(full.modes.unwrap().current_mode_id, AGY_FULL_ACCESS);
    let command = |id: &str| {
        manager
            .get_live_session(id)
            .unwrap()
            .summary
            .agent_info
            .as_ref()
            .unwrap()
            .name
            .clone()
    };
    let id = &normal.session_id;
    assert_eq!(command(id), "agy acp");
    manager.set_model(id, "b".into()).await.unwrap();
    manager.set_mode(id, AGY_FULL_ACCESS.into()).await.unwrap();
    assert_eq!(command(id), "agy acp --dangerously-skip-permissions");
    assert_eq!(
        manager
            .get_live_session(id)
            .unwrap()
            .summary
            .models
            .as_ref()
            .unwrap()
            .current_model_id,
        "b"
    );
    assert!(manager.set_mode(id, "unavailable".into()).await.is_err());
    assert_eq!(command(id), "agy acp --dangerously-skip-permissions");
    manager.set_mode(id, "plan".into()).await.unwrap();
    assert_eq!(command(id), "agy acp");
    assert_eq!(
        command(&full.session_id),
        "agy acp --dangerously-skip-permissions"
    );
    manager.shutdown_all().await;
}

#[cfg(unix)]
#[tokio::test]
async fn load_session_with_access_restores_agy_full_access_and_ignores_replayed_mode() {
    let script = r#"
        id=0
        while IFS= read -r line; do
            id=$((id+1))
            case "$line" in
                *initialize*) result='{"agentInfo":{"name":"agy '"$*"'"}}' ;;
                *session/load*native*)
                    printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"native","update":{"sessionUpdate":"current_mode_update","currentModeId":"default"}}}\n'
                    printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"native","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"hi"}}}}\n'
                    result='{"modes":{"currentModeId":"default","availableModes":[{"id":"default","name":"Default"},{"id":"plan","name":"Plan"}]}}'
                    ;;
                *) exit 1 ;;
            esac
            printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$id" "$result"
        done
    "#;
    let request = StartSessionRequest {
        workbench_session_id: Some("agy:native".into()),
        provider: AgentProviderId::Agy,
        transport: AcpTransportConfig {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into(), "mock".into(), "acp".into()],
            cwd: None,
            env: HashMap::new(),
        },
        workspace_root: std::env::temp_dir(),
        auto_approve: false,
    };
    let manager = AcpSessionManager::default();
    let (summary, history) = manager
        .load_session_with_access(request, "native".into(), true)
        .await
        .unwrap();
    assert_eq!(
        summary.agent_info.as_ref().unwrap().name,
        "agy acp --dangerously-skip-permissions"
    );
    assert_eq!(summary.modes.unwrap().current_mode_id, AGY_FULL_ACCESS);
    assert!(!history
        .iter()
        .any(|ev| matches!(ev, WorkbenchEvent::ModeChanged { .. })));
    assert_eq!(history.len(), 1);
    manager.shutdown_all().await;
}

#[test]
fn extract_speed_state_reads_codex_fast_mode_and_config_option_updates() {
    let options = vec![
        json!({
            "id": "model",
            "category": "model",
            "currentValue": "gpt-6.3-astra",
            "options": [{"value": "gpt-6.3-astra", "name": "6.3 Astra"}]
        }),
        json!({
            "id": "fast-mode",
            "name": "Speed",
            "category": "speed",
            "type": "select",
            "currentValue": "off",
            "options": [
                {"value": "off", "name": "Standard", "description": "Default speed, normal usage"},
                {"value": "fast", "name": "Fast", "description": "1.5x speed, increased usage"}
            ]
        }),
    ];
    let speed = extract_speed_state(&options).unwrap();
    assert_eq!(speed.config_id, "fast-mode");
    assert_eq!(speed.current_value, "off");
    assert_eq!(speed.available_options.len(), 2);
    assert_eq!(speed.available_options[1].value, "fast");

    let events = normalize_session_update(
        "s1",
        &json!({
            "sessionId": "native",
            "update": {
                "sessionUpdate": "config_option_update",
                "configOptions": [
                    {
                        "id": "fast-mode",
                        "category": "speed",
                        "currentValue": "fast",
                        "options": [
                            {"value": "off", "name": "Standard"},
                            {"value": "fast", "name": "Fast"}
                        ]
                    }
                ]
            }
        }),
        None,
    );
    assert!(matches!(
        events.as_slice(),
        [WorkbenchEvent::SpeedChanged {
            session_id,
            speed: Some(SessionSpeedState {
                config_id,
                current_value,
                ..
            }),
        }] if session_id == "s1" && config_id == "fast-mode" && current_value == "fast"
    ));

    let cleared = normalize_session_update(
        "s1",
        &json!({
            "sessionId": "native",
            "update": {
                "sessionUpdate": "config_option_update",
                "configOptions": []
            }
        }),
        None,
    );
    assert!(matches!(
        cleared.as_slice(),
        [WorkbenchEvent::SpeedChanged { speed: None, .. }]
    ));
}

#[cfg(unix)]
#[tokio::test]
async fn set_speed_and_model_switch_update_codex_fast_mode() {
    let script = r#"
        id=0
        while IFS= read -r line; do
            id=$((id+1))
            case "$line" in
                *initialize*) result='{"agentInfo":{"name":"codex-acp"}}' ;;
                *session/new*) result='{"sessionId":"native","models":{"currentModelId":"gpt-6.3-astra[medium]","availableModels":[{"modelId":"gpt-6.3-astra[medium]","name":"6.3 Astra (medium)"},{"modelId":"legacy","name":"Legacy"}]},"configOptions":[{"id":"fast-mode","category":"speed","currentValue":"off","options":[{"value":"off","name":"Standard"},{"value":"fast","name":"Fast","description":"1.5x speed, increased usage"}]}]}' ;;
                *session/set_config_option*'"configId":"fast-mode"'*'"value":"fast"'*) result='{"configOptions":[{"id":"fast-mode","category":"speed","currentValue":"fast","options":[{"value":"off","name":"Standard"},{"value":"fast","name":"Fast","description":"1.5x speed, increased usage"}]}]}' ;;
                *session/set_model*'"modelId":"legacy"'*)
                    printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"native","update":{"sessionUpdate":"config_option_update","configOptions":[]}}}\n'
                    result='{}'
                    ;;
                *) exit 1 ;;
            esac
            printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$id" "$result"
        done
    "#;
    let request = StartSessionRequest {
        workbench_session_id: None,
        provider: AgentProviderId::Codex,
        transport: AcpTransportConfig {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into(), "mock".into()],
            cwd: None,
            env: HashMap::new(),
        },
        workspace_root: std::env::temp_dir(),
        auto_approve: false,
    };
    let manager = AcpSessionManager::default();
    let summary = manager.start_session(request).await.unwrap();
    let initial = summary.speed.expect("initial speed option");
    assert_eq!(initial.config_id, "fast-mode");
    assert_eq!(initial.current_value, "off");

    let updated = manager
        .set_speed(&summary.session_id, "fast-mode".into(), "fast".into())
        .await
        .unwrap()
        .expect("updated speed option");
    assert_eq!(updated.current_value, "fast");
    assert_eq!(
        manager
            .session_speed(&summary.session_id)
            .unwrap()
            .current_value,
        "fast"
    );

    manager
        .set_model(&summary.session_id, "legacy".into())
        .await
        .unwrap();
    assert_eq!(manager.session_speed(&summary.session_id), None);
    manager.shutdown_all().await;
}
