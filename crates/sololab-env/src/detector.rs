//! CLI (`agy`, `grok`, `codex`, `pi`) and ACP adapter discovery, version extraction,
//! and live JSON-RPC `initialize` handshake verification.

use crate::shell_path::{build_acp_child_env, resolve_login_shell_path, which_in_path};
use sololab_acp::session::AcpSessionManager;
use sololab_acp::transport::AcpTransportConfig;
use sololab_protocol::{AgentHealthStatus, AgentProviderId, CustomAgentConfig};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

struct BuiltinSpec {
    provider: AgentProviderId,
    display_name: &'static str,
    cli_binary: &'static str,
    acp_command: &'static str,
    acp_args: &'static [&'static str],
    requires_adapter_pkg: Option<&'static str>,
    login_hint: &'static str,
}

const BUILTIN_SPECS: &[BuiltinSpec] = &[
    BuiltinSpec {
        provider: AgentProviderId::Agy,
        display_name: "Antigravity (agy)",
        cli_binary: "agy",
        acp_command: "agy",
        acp_args: &["acp"],
        requires_adapter_pkg: None,
        login_hint: "agy login",
    },
    BuiltinSpec {
        provider: AgentProviderId::Grok,
        display_name: "Grok Build (grok)",
        cli_binary: "grok",
        acp_command: "grok",
        acp_args: &["agent", "stdio"],
        requires_adapter_pkg: None,
        login_hint: "grok login",
    },
    BuiltinSpec {
        provider: AgentProviderId::Codex,
        display_name: "OpenAI Codex (codex)",
        cli_binary: "codex",
        acp_command: "codex-acp",
        acp_args: &[],
        requires_adapter_pkg: Some("@agentclientprotocol/codex-acp"),
        login_hint: "codex login",
    },
    BuiltinSpec {
        provider: AgentProviderId::Pi,
        display_name: "Pi Agent (pi)",
        cli_binary: "pi",
        acp_command: "pi-acp",
        acp_args: &[],
        requires_adapter_pkg: Some("pi-acp"),
        login_hint: "pi auth login",
    },
];

/// Static fallback presets before async filesystem probing completes.
pub fn default_agent_presets() -> Vec<AgentHealthStatus> {
    BUILTIN_SPECS
        .iter()
        .map(|spec| AgentHealthStatus {
            provider: spec.provider.clone(),
            display_name: spec.display_name.to_string(),
            cli_installed: false,
            cli_path: None,
            cli_version: None,
            acp_ready: false,
            acp_resolved_path: None,
            acp_command: spec.acp_command.to_string(),
            acp_args: spec.acp_args.iter().map(|s| (*s).to_string()).collect(),
            requires_adapter_pkg: spec.requires_adapter_pkg.map(str::to_string),
            login_command_hint: Some(spec.login_hint.to_string()),
            handshake_ok: None,
            agent_server_name: None,
            agent_server_version: None,
            diagnostic_message: None,
        })
        .collect()
}

/// Discovers all built-in CLIs and user-defined custom ACP agents concurrently.
pub async fn detect_all_agents(custom_agents: &[CustomAgentConfig]) -> Vec<AgentHealthStatus> {
    let path_env = resolve_login_shell_path();
    let mut handles = Vec::new();

    for spec in BUILTIN_SPECS {
        let p_env = path_env.clone();
        handles.push(tokio::spawn(async move { probe_builtin_spec(spec, &p_env).await }));
    }

    let mut results = Vec::with_capacity(BUILTIN_SPECS.len() + custom_agents.len());
    for h in handles {
        if let Ok(status) = h.await {
            results.push(status);
        }
    }

    for custom in custom_agents {
        results.push(probe_custom_agent(custom, &path_env).await);
    }

    results
}

/// Executes a live `initialize` JSON-RPC 2.0 handshake against a detected agent to confirm ACP readiness.
pub async fn verify_agent_handshake(status: &AgentHealthStatus) -> AgentHealthStatus {
    let mut updated = status.clone();
    if !status.acp_ready {
        updated.handshake_ok = Some(false);
        if updated.diagnostic_message.is_none() {
            updated.diagnostic_message = Some("ACP 启动命令尚未就绪".to_string());
        }
        return updated;
    }

    let cfg = match build_transport_for_agent(status, None, HashMap::new()) {
        Ok(c) => c,
        Err(msg) => {
            updated.handshake_ok = Some(false);
            updated.diagnostic_message = Some(msg);
            return updated;
        }
    };

    match AcpSessionManager::probe_initialize(&cfg, Duration::from_secs(8)).await {
        Ok(init) => {
            updated.handshake_ok = Some(true);
            if let Some(info) = init.agent_info {
                updated.agent_server_name = Some(info.name);
                updated.agent_server_version = info.version;
            }
            updated.diagnostic_message = Some(format!(
                "ACP v{} 握手成功",
                init.protocol_version.max(1)
            ));
        }
        Err(err) => {
            updated.handshake_ok = Some(false);
            updated.diagnostic_message = Some(format!("ACP 握手失败: {err}"));
        }
    }

    updated
}

/// Builds a process spawn configuration with login shell `$PATH` and isolated adapter binary paths injected.
pub fn build_transport_for_agent(
    status: &AgentHealthStatus,
    cwd: Option<String>,
    extra_env: HashMap<String, String>,
) -> Result<AcpTransportConfig, String> {
    let path_env = resolve_login_shell_path();
    let program = status
        .acp_resolved_path
        .clone()
        .or_else(|| {
            which_in_path(&status.acp_command, &path_env)
                .map(|p| p.to_string_lossy().to_string())
        })
        .ok_or_else(|| format!("找不到 ACP 可执行程序 `{}`", status.acp_command))?;

    let mut env = build_acp_child_env();
    env.extend(extra_env);

    Ok(AcpTransportConfig {
        program,
        args: status.acp_args.clone(),
        cwd,
        env,
    })
}

async fn probe_builtin_spec(spec: &BuiltinSpec, path_env: &str) -> AgentHealthStatus {
    let cli_path_buf = which_in_path(spec.cli_binary, path_env);
    let cli_installed = cli_path_buf.is_some();

    let cli_version = if let Some(ref bin_path) = cli_path_buf {
        query_binary_version(bin_path, path_env).await
    } else {
        None
    };

    let acp_path_buf = which_in_path(spec.acp_command, path_env);
    let acp_ready = cli_installed && acp_path_buf.is_some();

    let diagnostic_message = match (cli_installed, acp_path_buf.is_some(), spec.requires_adapter_pkg) {
        (false, _, _) => Some(format!("未在 PATH 中检测到 `{}` CLI", spec.cli_binary)),
        (true, false, Some(pkg)) => Some(format!(
            "已检测到 `{}`，需安装标准 ACP 桥接器 `{pkg}`",
            spec.cli_binary
        )),
        (true, false, None) => Some(format!("无法定位 ACP 启动程序 `{}`", spec.acp_command)),
        (true, true, _) => Some("本机 CLI 与 ACP 入口就绪".to_string()),
    };

    AgentHealthStatus {
        provider: spec.provider.clone(),
        display_name: spec.display_name.to_string(),
        cli_installed,
        cli_path: cli_path_buf.map(|p| p.to_string_lossy().to_string()),
        cli_version,
        acp_ready,
        acp_resolved_path: acp_path_buf.map(|p| p.to_string_lossy().to_string()),
        acp_command: spec.acp_command.to_string(),
        acp_args: spec.acp_args.iter().map(|s| (*s).to_string()).collect(),
        requires_adapter_pkg: spec.requires_adapter_pkg.map(str::to_string),
        login_command_hint: Some(spec.login_hint.to_string()),
        handshake_ok: None,
        agent_server_name: None,
        agent_server_version: None,
        diagnostic_message,
    }
}

async fn probe_custom_agent(custom: &CustomAgentConfig, path_env: &str) -> AgentHealthStatus {
    let resolved = which_in_path(&custom.acp_command, path_env);
    let ready = resolved.is_some();
    let version = if let Some(ref bin) = resolved {
        query_binary_version(bin, path_env).await
    } else {
        None
    };

    AgentHealthStatus {
        provider: AgentProviderId::Custom(custom.id.clone()),
        display_name: custom.display_name.clone(),
        cli_installed: ready,
        cli_path: resolved.as_ref().map(|p| p.to_string_lossy().to_string()),
        cli_version: version,
        acp_ready: ready,
        acp_resolved_path: resolved.map(|p| p.to_string_lossy().to_string()),
        acp_command: custom.acp_command.clone(),
        acp_args: custom.acp_args.clone(),
        requires_adapter_pkg: None,
        login_command_hint: None,
        handshake_ok: None,
        agent_server_name: None,
        agent_server_version: None,
        diagnostic_message: Some(if ready {
            "自定义 ACP Agent 可执行程序就绪".to_string()
        } else {
            format!("未找到可执行程序 `{}`", custom.acp_command)
        }),
    }
}

async fn query_binary_version(binary_path: &Path, path_env: &str) -> Option<String> {
    let fut = Command::new(binary_path)
        .arg("--version")
        .env("PATH", path_env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output();

    let output = tokio::time::timeout(Duration::from_millis(2500), fut)
        .await
        .ok()?
        .ok()?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = if !stdout.trim().is_empty() {
        stdout
    } else {
        stderr
    };

    combined
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(|line| line.chars().take(80).collect())
}
