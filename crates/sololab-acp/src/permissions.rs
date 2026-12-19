//! `session/request_permission` suspension, session policy memory, and cancellation broker.

use chrono::Utc;
use serde_json::Value;
use sololab_protocol::{
    PendingPermissionRequest, PermissionOption, PermissionOptionKind, RequestPermissionOutcome,
    RequestPermissionParams, RequestPermissionResult, ToolCallLocation, WorkbenchEvent,
};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tokio::sync::{broadcast, oneshot};
use uuid::Uuid;

struct WaitingApproval {
    session_id: String,
    tool_kind: Option<String>,
    options: Vec<PermissionOption>,
    responder: oneshot::Sender<RequestPermissionOutcome>,
}

#[derive(Default)]
struct SessionPermissionPolicy {
    auto_approve_all: bool,
    always_allowed_kinds: HashSet<String>,
}

pub struct PermissionBroker {
    waiting: Mutex<HashMap<String, WaitingApproval>>,
    policies: Mutex<HashMap<String, SessionPermissionPolicy>>,
}

impl Default for PermissionBroker {
    fn default() -> Self {
        Self::new()
    }
}

impl PermissionBroker {
    pub fn new() -> Self {
        Self {
            waiting: Mutex::new(HashMap::new()),
            policies: Mutex::new(HashMap::new()),
        }
    }

    pub fn set_session_auto_approve(&self, session_id: &str, enabled: bool) {
        if let Ok(mut policies) = self.policies.lock() {
            policies
                .entry(session_id.to_string())
                .or_default()
                .auto_approve_all = enabled;
        }
    }

    pub fn clear_session(&self, session_id: &str) {
        self.cancel_session(session_id);
        if let Ok(mut policies) = self.policies.lock() {
            policies.remove(session_id);
        }
    }

    /// Per ACP v1 spec: when `session/cancel` is sent, all pending `session/request_permission`
    /// callbacks for that session MUST be answered with `outcome: cancelled`.
    pub fn cancel_session(&self, session_id: &str) -> Vec<(String, RequestPermissionOutcome)> {
        let mut resolved = Vec::new();
        if let Ok(mut waiting) = self.waiting.lock() {
            let matching_ids: Vec<String> = waiting
                .iter()
                .filter(|(_, item)| item.session_id == session_id)
                .map(|(id, _)| id.clone())
                .collect();

            for id in matching_ids {
                if let Some(entry) = waiting.remove(&id) {
                    let outcome = RequestPermissionOutcome::Cancelled;
                    let _ = entry.responder.send(outcome.clone());
                    resolved.push((id, outcome));
                }
            }
        }
        resolved
    }

    pub fn resolve(&self, approval_id: &str, outcome: RequestPermissionOutcome) -> Option<String> {
        let entry = self
            .waiting
            .lock()
            .ok()
            .and_then(|mut map| map.remove(approval_id))?;

        // If user chose an `AllowAlways` option, remember this tool kind for the session.
        if let RequestPermissionOutcome::Selected { ref option_id } = outcome {
            let is_always = entry.options.iter().any(|opt| {
                &opt.option_id == option_id && opt.kind == PermissionOptionKind::AllowAlways
            });
            if is_always {
                if let Some(ref kind) = entry.tool_kind {
                    if let Ok(mut policies) = self.policies.lock() {
                        policies
                            .entry(entry.session_id.clone())
                            .or_default()
                            .always_allowed_kinds
                            .insert(kind.clone());
                    }
                }
            }
        }

        let session_id = entry.session_id.clone();
        let _ = entry.responder.send(outcome);
        Some(session_id)
    }

    pub async fn handle_permission_request(
        &self,
        workbench_session_id: &str,
        params: RequestPermissionParams,
        event_tx: &broadcast::Sender<WorkbenchEvent>,
    ) -> RequestPermissionResult {
        let (tool_call_id, title, kind, locations, raw_input) =
            extract_tool_summary(&params.tool_call);

        let auto_review = params
            .meta
            .as_ref()
            .and_then(sololab_protocol::AutoReview::from_meta)
            .or_else(|| sololab_protocol::AutoReview::from_meta(&params.tool_call["_meta"]));
        let escalated = auto_review.as_ref().and_then(|review| review.decision)
            == Some(sololab_protocol::AutoReviewDecision::Escalated);
        // agy also labels MCP calls as execute. Never share a remembered shell
        // approval with a server tool or a command escalated for human review.
        let is_mcp = params.tool_call["name"] == "call_mcp_tool"
            || params.tool_call.pointer("/_meta/is_mcp_tool_call") == Some(&Value::Bool(true));
        let policy_kind = kind.as_deref().filter(|_| !is_mcp && !escalated);
        if let Some(auto_option_id) =
            self.check_auto_option(workbench_session_id, policy_kind, &params.options)
        {
            return RequestPermissionResult {
                outcome: RequestPermissionOutcome::Selected {
                    option_id: auto_option_id,
                },
            };
        }

        let approval_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();

        let request_record = PendingPermissionRequest {
            auto_review,
            approval_id: approval_id.clone(),
            session_id: workbench_session_id.to_string(),
            tool_call_id,
            title,
            kind: if is_mcp {
                Some("mcp".into())
            } else {
                kind.clone()
            },
            locations,
            raw_input,
            options: params.options.clone(),
            created_at: Utc::now().to_rfc3339(),
        };

        if let Ok(mut waiting) = self.waiting.lock() {
            waiting.insert(
                approval_id.clone(),
                WaitingApproval {
                    session_id: workbench_session_id.to_string(),
                    tool_kind: policy_kind.map(str::to_owned),
                    options: params.options,
                    responder: tx,
                },
            );
        }

        let _ = event_tx.send(WorkbenchEvent::PermissionRequested {
            session_id: workbench_session_id.to_string(),
            request: request_record,
        });

        let outcome = rx.await.unwrap_or(RequestPermissionOutcome::Cancelled);
        let _ = event_tx.send(WorkbenchEvent::PermissionResolved {
            session_id: workbench_session_id.to_string(),
            approval_id,
            outcome: outcome.clone(),
        });

        RequestPermissionResult { outcome }
    }

    fn check_auto_option(
        &self,
        session_id: &str,
        tool_kind: Option<&str>,
        options: &[PermissionOption],
    ) -> Option<String> {
        let policies = self.policies.lock().ok()?;
        let policy = policies.get(session_id)?;

        let should_allow = policy.auto_approve_all
            || tool_kind.is_some_and(|k| policy.always_allowed_kinds.contains(k));

        if !should_allow {
            return None;
        }

        options
            .iter()
            .find(|o| o.kind == PermissionOptionKind::AllowOnce)
            .or_else(|| {
                options
                    .iter()
                    .find(|o| o.kind == PermissionOptionKind::AllowAlways)
            })
            .map(|o| o.option_id.clone())
    }
}

fn extract_tool_summary(
    tool_call: &Value,
) -> (
    Option<String>,
    String,
    Option<String>,
    Vec<ToolCallLocation>,
    Option<Value>,
) {
    let tool_call_id = tool_call
        .get("toolCallId")
        .and_then(Value::as_str)
        .map(str::to_string);
    let title = tool_call
        .get("title")
        .and_then(Value::as_str)
        .or_else(|| tool_call.get("name").and_then(Value::as_str))
        .unwrap_or("请求执行受保护操作")
        .to_string();
    let kind = tool_call
        .get("kind")
        .and_then(Value::as_str)
        .map(str::to_string);
    let locations = tool_call
        .get("locations")
        .cloned()
        .and_then(|v| serde_json::from_value::<Vec<ToolCallLocation>>(v).ok())
        .unwrap_or_default();
    let raw_input = tool_call.get("rawInput").cloned();

    (tool_call_id, title, kind, locations, raw_input)
}
