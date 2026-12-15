use serde::{Deserialize, Serialize};

/// Normalized events emitted from `sololab-acp` to any host bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum WorkbenchEvent {
    SessionStarted {
        session_id: String,
    },
    MessageDelta {
        session_id: String,
        text: String,
    },
    ThoughtDelta {
        session_id: String,
        text: String,
    },
    PermissionRequested {
        session_id: String,
        approval_id: String,
        title: String,
    },
    FileDiffRecorded {
        session_id: String,
        file_path: String,
        unified_diff: String,
    },
}
