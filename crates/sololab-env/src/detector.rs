//! CLI (`agy`, `grok`, `codex`, `pi`) and ACP adapter readiness prober.

use sololab_protocol::{AgentHealthStatus, AgentProviderId};

pub fn default_agent_presets() -> Vec<AgentHealthStatus> {
    vec![
        AgentHealthStatus {
            provider: AgentProviderId::Agy,
            display_name: "Antigravity (agy)".into(),
            cli_installed: false,
            cli_path: None,
            cli_version: None,
            acp_ready: false,
            acp_command: "agy".into(),
            acp_args: vec!["acp".into()],
            requires_adapter_pkg: None,
        },
        AgentHealthStatus {
            provider: AgentProviderId::Grok,
            display_name: "Grok Build (grok)".into(),
            cli_installed: false,
            cli_path: None,
            cli_version: None,
            acp_ready: false,
            acp_command: "grok".into(),
            acp_args: vec!["agent".into(), "stdio".into()],
            requires_adapter_pkg: None,
        },
        AgentHealthStatus {
            provider: AgentProviderId::Codex,
            display_name: "OpenAI Codex (codex)".into(),
            cli_installed: false,
            cli_path: None,
            cli_version: None,
            acp_ready: false,
            acp_command: "codex-acp".into(),
            acp_args: vec![],
            requires_adapter_pkg: Some("@agentclientprotocol/codex-acp".into()),
        },
        AgentHealthStatus {
            provider: AgentProviderId::Pi,
            display_name: "Pi Agent (pi)".into(),
            cli_installed: false,
            cli_path: None,
            cli_version: None,
            acp_ready: false,
            acp_command: "pi-acp".into(),
            acp_args: vec![],
            requires_adapter_pkg: Some("pi-acp".into()),
        },
    ]
}
