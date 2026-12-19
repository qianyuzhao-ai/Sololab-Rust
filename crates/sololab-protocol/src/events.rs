use crate::acp::{
    AgentProviderId, AvailableCommandInfo, ElicitationResult, PermissionOption, PlanEntry,
    RequestPermissionOutcome, SessionModelsState, SessionModesState, SessionSpeedState,
    TerminalExitStatus, ToolCallLocation, ToolCallSnapshot,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileChangeSource {
    AcpFsWrite,
    AgentToolDiff,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChangeRecord {
    pub id: String,
    pub session_id: String,
    pub file_path: String,
    pub old_content: Option<String>,
    pub new_content: String,
    pub unified_diff: String,
    pub additions: usize,
    pub deletions: usize,
    pub source: FileChangeSource,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPermissionRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_review: Option<crate::AutoReview>,
    pub approval_id: String,
    pub session_id: String,
    pub tool_call_id: Option<String>,
    pub title: String,
    pub kind: Option<String>,
    pub locations: Vec<ToolCallLocation>,
    pub raw_input: Option<Value>,
    pub options: Vec<PermissionOption>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElicitationOptionItem {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub recommended: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ElicitationFieldKind {
    SingleSelect,
    MultiSelect,
    Text,
    Boolean,
    Number,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElicitationField {
    pub key: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub kind: ElicitationFieldKind,
    #[serde(default)]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<ElicitationOptionItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other_placeholder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value: Option<Value>,
    #[serde(default)]
    pub integer_only: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub minimum: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maximum: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingElicitationRequest {
    pub elicitation_id: String,
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    pub message: String,
    pub fields: Vec<ElicitationField>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextUsageSnapshot {
    pub used: u64,
    pub size: u64,
    pub cost_usd: Option<f64>,
    pub turn_tokens: Option<crate::acp::TurnTokens>,
}

/// Normalized events emitted from `sololab-acp` to any host bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WorkbenchEvent {
    #[serde(rename_all = "camelCase")]
    SessionInitialized {
        session_id: String,
        acp_session_id: String,
        provider: AgentProviderId,
        modes: Option<SessionModesState>,
        models: Option<SessionModelsState>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        speed: Option<SessionSpeedState>,
    },
    #[serde(rename_all = "camelCase")]
    MessageImage {
        session_id: String,
        mime_type: String,
        data: String,
    },
    #[serde(rename_all = "camelCase")]
    MessageDelta {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        phase: Option<crate::MessagePhase>,
        session_id: String,
        message_id: Option<String>,
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    ThoughtDelta {
        session_id: String,
        message_id: Option<String>,
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    UserMessageDelta {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        image_url: Option<String>,
        session_id: String,
        message_id: Option<String>,
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    ToolCallUpdated {
        session_id: String,
        tool_call: ToolCallSnapshot,
    },
    #[serde(rename_all = "camelCase")]
    UsageUpdated {
        session_id: String,
        usage: ContextUsageSnapshot,
    },
    #[serde(rename_all = "camelCase")]
    PlanUpdated {
        session_id: String,
        entries: Vec<PlanEntry>,
    },
    #[serde(rename_all = "camelCase")]
    AvailableCommandsUpdated {
        session_id: String,
        commands: Vec<AvailableCommandInfo>,
    },
    #[serde(rename_all = "camelCase")]
    ModeChanged {
        session_id: String,
        mode_id: String,
    },
    #[serde(rename_all = "camelCase")]
    SpeedChanged {
        session_id: String,
        speed: Option<SessionSpeedState>,
    },
    #[serde(rename_all = "camelCase")]
    PermissionRequested {
        session_id: String,
        request: PendingPermissionRequest,
    },
    #[serde(rename_all = "camelCase")]
    PermissionResolved {
        session_id: String,
        approval_id: String,
        outcome: RequestPermissionOutcome,
    },
    #[serde(rename_all = "camelCase")]
    ElicitationRequested {
        session_id: String,
        request: PendingElicitationRequest,
    },
    #[serde(rename_all = "camelCase")]
    ElicitationResolved {
        session_id: String,
        elicitation_id: String,
        response: ElicitationResult,
    },
    #[serde(rename_all = "camelCase")]
    FileDiffRecorded {
        session_id: String,
        change: FileChangeRecord,
    },
    #[serde(rename_all = "camelCase")]
    TerminalOutputUpdated {
        session_id: String,
        terminal_id: String,
        command: String,
        output: String,
        exit_status: Option<TerminalExitStatus>,
    },
    #[serde(rename_all = "camelCase")]
    SessionTitleUpdated {
        session_id: String,
        title: String,
    },
    #[serde(rename_all = "camelCase")]
    TurnCompleted {
        session_id: String,
        stop_reason: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        turn_tokens: Option<crate::acp::TurnTokens>,
    },
    #[serde(rename_all = "camelCase")]
    SessionError {
        session_id: String,
        message: String,
    },
    #[serde(rename_all = "camelCase")]
    SessionClosed {
        session_id: String,
    },
}
