use serde::{Deserialize, Serialize};

/// Supported ACP-compliant coding CLI engines.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentProviderId {
    Agy,
    Grok,
    Codex,
    Pi,
    Custom(String),
}

/// Summary of a discovered CLI & its ACP readiness on the local machine.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentHealthStatus {
    pub provider: AgentProviderId,
    pub display_name: String,
    pub cli_installed: bool,
    pub cli_path: Option<String>,
    pub cli_version: Option<String>,
    pub acp_ready: bool,
    pub acp_command: String,
    pub acp_args: Vec<String>,
    pub requires_adapter_pkg: Option<String>,
}

/// Workspace registered in Sololab.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceProject {
    pub id: String,
    pub name: String,
    pub root_path: String,
}
