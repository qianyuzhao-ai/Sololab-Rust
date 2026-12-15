//! ACP session lifecycle orchestrator (`initialize`, `session/new`, `session/prompt`, `session/cancel`).

#[derive(Debug, Default)]
pub struct AcpSessionManager;

impl AcpSessionManager {
    pub fn new() -> Self {
        Self
    }
}
