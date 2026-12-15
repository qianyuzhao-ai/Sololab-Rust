//! ACP session lifecycle orchestrator (`initialize`, `session/new`, `session/prompt`,
//! `session/cancel`, `session/set_mode`, `session/set_model`) and `session/update` normalizer.

use crate::fs_guard::WorkspaceFsGuard;
use crate::permissions::PermissionBroker;
use crate::terminal::ManagedTerminalPool;
use crate::transport::{AcpProcessTransport, AcpTransportConfig, TransportError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sololab_protocol::{
    AgentInfo, AgentProviderId, AvailableCommandInfo, CancelSessionParams, CreateTerminalParams,
    FileChangeRecord, InitializeParams, InitializeResult, NewSessionParams, NewSessionResult,
    PlanEntry, PromptContentBlock, PromptParams, PromptResult, ReadTextFileParams,
    RequestPermissionOutcome, RequestPermissionParams, RpcError, SessionModelsState,
    SessionModesState, SetSessionModeParams, SetSessionModelParams, TerminalRefParams,
    ToolCallLocation, ToolCallSnapshot, WorkbenchEvent, WriteTextFileParams,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::broadcast;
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
    pub provider: AgentProviderId,
    pub cwd: String,
    pub agent_info: Option<AgentInfo>,
    pub modes: Option<SessionModesState>,
    pub models: Option<SessionModelsState>,
}

struct LiveSession {
    summary: ActiveSessionSummary,
    process: AcpProcessTransport,
    fs_guard: Arc<WorkspaceFsGuard>,
}

pub struct AcpSessionManager {
    sessions: Mutex<HashMap<String, Arc<LiveSession>>>,
    permissions: Arc<PermissionBroker>,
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
        let (event_tx, _) = broadcast::channel(512);
        Self {
            sessions: Mutex::new(HashMap::new()),
            permissions: Arc::new(PermissionBroker::new()),
            terminals: Arc::new(ManagedTerminalPool::new(inherited_env)),
            event_tx,
        }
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

    pub async fn start_session(
        &self,
        req: StartSessionRequest,
    ) -> Result<ActiveSessionSummary, TransportError> {
        let workbench_session_id = req
            .workbench_session_id
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        if req.auto_approve {
            self.permissions
                .set_session_auto_approve(&workbench_session_id, true);
        }

        let fs_guard = Arc::new(WorkspaceFsGuard::new(req.workspace_root.clone()));

        let cb_session_id = workbench_session_id.clone();
        let cb_workspace_root = req.workspace_root.clone();
        let cb_permissions = Arc::clone(&self.permissions);
        let cb_fs = Arc::clone(&fs_guard);
        let cb_terminals = Arc::clone(&self.terminals);
        let cb_events = self.event_tx.clone();

        let request_handler = Arc::new(move |method: String, params: Option<Value>| {
            let sid = cb_session_id.clone();
            let ws_root = cb_workspace_root.clone();
            let perms = Arc::clone(&cb_permissions);
            let fs = Arc::clone(&cb_fs);
            let terms = Arc::clone(&cb_terminals);
            let events = cb_events.clone();

            async move {
                dispatch_client_callback(
                    &sid,
                    &ws_root,
                    &method,
                    params,
                    &perms,
                    &fs,
                    &terms,
                    &events,
                )
                .await
            }
        });

        let notif_session_id = workbench_session_id.clone();
        let notif_fs = Arc::clone(&fs_guard);
        let notif_events = self.event_tx.clone();

        let notification_handler = Arc::new(move |method: String, params: Option<Value>| {
            if method == "session/update" {
                if let Some(ref payload) = params {
                    for ev in normalize_session_update(&notif_session_id, payload, Some(&notif_fs)) {
                        let _ = notif_events.send(ev);
                    }
                }
            }
        });

        let mut spawn_cfg = req.transport.clone();
        if spawn_cfg.cwd.is_none() {
            spawn_cfg.cwd = Some(req.workspace_root.to_string_lossy().to_string());
        }

        let process = AcpProcessTransport::spawn(&spawn_cfg, request_handler, notification_handler)?;

        let init_res: InitializeResult = match tokio::time::timeout(
            Duration::from_secs(15),
            process
                .channel
                .request("initialize", &InitializeParams::default()),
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
        let new_sess_res: NewSessionResult = match tokio::time::timeout(
            Duration::from_secs(20),
            process.channel.request(
                "session/new",
                &NewSessionParams {
                    cwd: cwd_str.clone(),
                    mcp_servers: Vec::new(),
                },
            ),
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
                    method: "session/new".to_string(),
                });
            }
        };

        let summary = ActiveSessionSummary {
            session_id: workbench_session_id.clone(),
            acp_session_id: new_sess_res.session_id.clone(),
            provider: req.provider.clone(),
            cwd: cwd_str,
            agent_info: init_res.agent_info,
            modes: new_sess_res.modes.clone(),
            models: new_sess_res.models.clone(),
        };

        let live = Arc::new(LiveSession {
            summary: summary.clone(),
            process,
            fs_guard,
        });

        if let Ok(mut map) = self.sessions.lock() {
            map.insert(workbench_session_id.clone(), live);
        }

        let _ = self.event_tx.send(WorkbenchEvent::SessionInitialized {
            session_id: workbench_session_id,
            acp_session_id: new_sess_res.session_id,
            provider: req.provider,
            modes: new_sess_res.modes,
            models: new_sess_res.models,
        });

        Ok(summary)
    }

    pub async fn send_prompt(
        &self,
        workbench_session_id: &str,
        prompt: Vec<PromptContentBlock>,
    ) -> Result<PromptResult, TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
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
        // Per ACP v1 spec: cancel all waiting permission prompts first.
        let cancelled = self.permissions.cancel_session(workbench_session_id);
        for (approval_id, outcome) in cancelled {
            let _ = self.event_tx.send(WorkbenchEvent::PermissionResolved {
                session_id: workbench_session_id.to_string(),
                approval_id,
                outcome,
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
    ) -> Result<(), TransportError> {
        let live = self.get_live_session(workbench_session_id)?;
        let _: Value = live
            .process
            .channel
            .request(
                "session/set_model",
                &SetSessionModelParams {
                    session_id: live.summary.acp_session_id.clone(),
                    model_id,
                },
            )
            .await?;
        Ok(())
    }

    pub fn set_auto_approve(&self, workbench_session_id: &str, enabled: bool) {
        self.permissions
            .set_session_auto_approve(workbench_session_id, enabled);
    }

    pub fn resolve_permission(&self, approval_id: &str, outcome: RequestPermissionOutcome) -> bool {
        self.permissions.resolve(approval_id, outcome).is_some()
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
        self.terminals.shutdown_session(workbench_session_id);

        let removed = self
            .sessions
            .lock()
            .ok()
            .and_then(|mut map| map.remove(workbench_session_id));
        if let Some(live) = removed {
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

    fn get_live_session(&self, workbench_session_id: &str) -> Result<Arc<LiveSession>, TransportError> {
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
    fs_guard: &WorkspaceFsGuard,
    terminals: &ManagedTerminalPool,
    event_tx: &broadcast::Sender<WorkbenchEvent>,
) -> Result<Value, RpcError> {
    let raw = params.unwrap_or(Value::Null);

    match method {
        "session/request_permission" => {
            let parsed: RequestPermissionParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid request_permission params: {e}")))?;
            let res = permissions
                .handle_permission_request(workbench_session_id, parsed, event_tx)
                .await;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "fs/read_text_file" => {
            let parsed: ReadTextFileParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid fs/read_text_file params: {e}")))?;
            let res = fs_guard.read_text_file(parsed).await?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "fs/write_text_file" => {
            let parsed: WriteTextFileParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid fs/write_text_file params: {e}")))?;
            let change = fs_guard.write_text_file(workbench_session_id, parsed).await?;
            let _ = event_tx.send(WorkbenchEvent::FileDiffRecorded {
                session_id: workbench_session_id.to_string(),
                change,
            });
            Ok(json!({}))
        }
        "terminal/create" => {
            let parsed: CreateTerminalParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid terminal/create params: {e}")))?;
            let res = terminals
                .create_terminal(workbench_session_id, workspace_root, parsed, event_tx)
                .await?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/output" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid terminal/output params: {e}")))?;
            let res = terminals.terminal_output(&parsed.terminal_id)?;
            serde_json::to_value(res).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/wait_for_exit" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid terminal/wait_for_exit params: {e}")))?;
            let exit_status = terminals.wait_for_exit(&parsed.terminal_id).await?;
            serde_json::to_value(exit_status).map_err(|e| RpcError::internal(e.to_string()))
        }
        "terminal/kill" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid terminal/kill params: {e}")))?;
            terminals.kill_terminal(&parsed.terminal_id)?;
            Ok(json!({}))
        }
        "terminal/release" => {
            let parsed: TerminalRefParams = serde_json::from_value(raw)
                .map_err(|e| RpcError::invalid_params(format!("Invalid terminal/release params: {e}")))?;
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
    let mut events = Vec::new();
    let Some(update) = params.get("update") else {
        return events;
    };
    let Some(kind) = update.get("sessionUpdate").and_then(Value::as_str) else {
        return events;
    };

    match kind {
        "agent_message_chunk" => {
            if let Some(text) = extract_content_text(update) {
                let message_id = update
                    .get("messageId")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(WorkbenchEvent::MessageDelta {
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
            if let Some(text) = extract_content_text(update) {
                let message_id = update
                    .get("messageId")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(WorkbenchEvent::UserMessageDelta {
                    session_id: workbench_session_id.to_string(),
                    message_id,
                    text,
                });
            }
        }
        "tool_call" | "tool_call_update" => {
            if let Some(tool_call_id) = update.get("toolCallId").and_then(Value::as_str) {
                let mut text_parts = Vec::new();
                let mut terminal_id = None;

                if let Some(items) = update.get("content").and_then(Value::as_array) {
                    for item in items {
                        match item.get("type").and_then(Value::as_str) {
                            Some("content") => {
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

                let snapshot = ToolCallSnapshot {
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
                    text_output: if text_parts.is_empty() {
                        None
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
            if let Some(entries_val) = update.get("entries") {
                if let Ok(entries) = serde_json::from_value::<Vec<PlanEntry>>(entries_val.clone()) {
                    events.push(WorkbenchEvent::PlanUpdated {
                        session_id: workbench_session_id.to_string(),
                        entries,
                    });
                }
            }
        }
        "plan_update" => {
            if let Some(entries_val) = update.get("plan").and_then(|p| p.get("entries")) {
                if let Ok(entries) = serde_json::from_value::<Vec<PlanEntry>>(entries_val.clone()) {
                    events.push(WorkbenchEvent::PlanUpdated {
                        session_id: workbench_session_id.to_string(),
                        entries,
                    });
                }
            }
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
        "current_mode_update" => {
            if let Some(mode_id) = update.get("currentModeId").and_then(Value::as_str) {
                events.push(WorkbenchEvent::ModeChanged {
                    session_id: workbench_session_id.to_string(),
                    mode_id: mode_id.to_string(),
                });
            }
        }
        _ => {}
    }

    events
}

fn extract_content_text(update: &Value) -> Option<String> {
    let content = update.get("content")?;
    if content.get("type").and_then(Value::as_str) == Some("text") {
        content.get("text").and_then(Value::as_str).map(str::to_string)
    } else {
        None
    }
}
