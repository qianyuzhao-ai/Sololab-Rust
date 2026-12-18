//! `agent-browser` environment discovery, workspace session naming, and Chrome setup.

use crate::installer::{install_isolated_adapter, managed_adapters_dir, InstallerError};
use crate::shell_path::{resolve_login_shell_path, which_in_path};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

pub const AGENT_BROWSER_PACKAGE: &str = "agent-browser";
pub const AGENT_BROWSER_SESSION_ENV: &str = "AGENT_BROWSER_SESSION";
pub const DEFAULT_BROWSER_SESSION: &str = "sololab-default";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentBrowserEnvStatus {
    pub installed: bool,
    pub binary_path: Option<String>,
    pub version: Option<String>,
    pub install_source: Option<String>,
    pub chrome_ready: bool,
    pub ffmpeg_available: bool,
    pub diagnostic_message: Option<String>,
}

/// Derives a deterministic, shell- and socket-safe `agent-browser` session name
/// for a workspace root path so the sidebar browser, ACP agents, and embedded
/// terminals in the same workspace share one browser session.
pub fn workspace_browser_session(workspace_root: Option<&str>) -> String {
    let Some(raw) = workspace_root.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_BROWSER_SESSION.to_string();
    };

    let normalized = trim_trailing_separators(raw);
    if normalized.is_empty() {
        return DEFAULT_BROWSER_SESSION.to_string();
    }

    let hash = fnv1a_64(normalized.as_bytes());
    let short_hash = ((hash ^ (hash >> 32)) as u32) & 0xffff_ffff;

    let basename = Path::new(normalized)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let slug = sanitize_slug(basename, 16);

    if slug.is_empty() {
        format!("sololab-{short_hash:08x}")
    } else {
        format!("sololab-{slug}-{short_hash:08x}")
    }
}

fn trim_trailing_separators(path: &str) -> &str {
    let trimmed = path.trim_end_matches(['/', '\\']);
    if trimmed.is_empty() && !path.is_empty() {
        "/"
    } else {
        trimmed
    }
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    const OFFSET_BASIS: u64 = 0xcbf2_9ce4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let mut hash = OFFSET_BASIS;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(PRIME);
    }
    hash
}

fn sanitize_slug(input: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in input.chars() {
        if out.len() >= max_len {
            break;
        }
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

/// Locates `agent-browser` in the resolved login shell PATH (which includes
/// Sololab's isolated `adapters/node_modules/.bin` directory first).
pub fn resolve_agent_browser_binary() -> Option<PathBuf> {
    let path_env = resolve_login_shell_path();
    which_in_path("agent-browser", &path_env)
}

/// Probes `agent-browser`, Chrome availability, and optional `ffmpeg` support.
pub async fn detect_agent_browser() -> AgentBrowserEnvStatus {
    let path_env = resolve_login_shell_path();
    let ffmpeg_available = which_in_path("ffmpeg", &path_env).is_some();
    let Some(binary) = which_in_path("agent-browser", &path_env) else {
        return AgentBrowserEnvStatus {
            installed: false,
            binary_path: None,
            version: None,
            install_source: None,
            chrome_ready: has_local_chrome_hint(),
            ffmpeg_available,
            diagnostic_message: Some(
                "未检测到 agent-browser，可一键安装到 Sololab 隔离目录".into(),
            ),
        };
    };

    let install_source = if binary.starts_with(managed_adapters_dir()) {
        Some("isolated".to_string())
    } else {
        Some("global".to_string())
    };

    let version = run_quick_output(&binary, &["--version"], &path_env, Duration::from_secs(4))
        .await
        .and_then(|(ok, stdout, _)| {
            if !ok {
                return None;
            }
            stdout
                .lines()
                .map(str::trim)
                .find(|line| !line.is_empty())
                .map(str::to_string)
        });

    let (chrome_ready, diagnostic_message) = probe_chrome_ready(&binary, &path_env).await;

    AgentBrowserEnvStatus {
        installed: true,
        binary_path: Some(binary.to_string_lossy().into_owned()),
        version,
        install_source,
        chrome_ready,
        ffmpeg_available,
        diagnostic_message,
    }
}

/// Installs `agent-browser` into Sololab's isolated `adapters/` prefix (if not already present)
/// and optionally runs `agent-browser install` to ensure Chrome for Testing is available.
pub async fn install_agent_browser(
    install_chrome: bool,
) -> Result<AgentBrowserEnvStatus, InstallerError> {
    let existing = resolve_agent_browser_binary();
    if existing.is_none() {
        install_isolated_adapter(AGENT_BROWSER_PACKAGE).await?;
    }

    if install_chrome {
        let path_env = resolve_login_shell_path();
        let binary = which_in_path("agent-browser", &path_env).ok_or_else(|| {
            InstallerError::CommandFailed {
                command: "agent-browser install".into(),
                code: None,
                stderr: "安装完成后未找到 agent-browser 可执行文件".into(),
            }
        })?;

        let output = tokio::time::timeout(
            Duration::from_secs(300),
            Command::new(&binary)
                .arg("install")
                .env("PATH", &path_env)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .output(),
        )
        .await
        .map_err(|_| InstallerError::CommandFailed {
            command: "agent-browser install".into(),
            code: None,
            stderr: "下载浏览器超时（超过 5 分钟），请检查网络连接".into(),
        })?
        .map_err(|e| InstallerError::Io("agent-browser install".into(), e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let detail = if !stderr.is_empty() { stderr } else { stdout };
            return Err(InstallerError::CommandFailed {
                command: "agent-browser install".into(),
                code: output.status.code(),
                stderr: detail,
            });
        }
    }

    Ok(detect_agent_browser().await)
}

async fn run_quick_output(
    binary: &Path,
    args: &[&str],
    path_env: &str,
    timeout: Duration,
) -> Option<(bool, String, String)> {
    let output = tokio::time::timeout(
        timeout,
        Command::new(binary)
            .args(args)
            .env("PATH", path_env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    Some((
        output.status.success(),
        String::from_utf8_lossy(&output.stdout).into_owned(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    ))
}

async fn probe_chrome_ready(binary: &Path, path_env: &str) -> (bool, Option<String>) {
    if let Some((ok, stdout, stderr)) = run_quick_output(
        binary,
        &["doctor", "--json"],
        path_env,
        Duration::from_secs(6),
    )
    .await
    {
        if let Some(parsed) = parse_doctor_chrome_status(&stdout) {
            return parsed;
        }
        let combined = format!("{stdout}\n{stderr}");
        let lower = combined.to_ascii_lowercase();
        if lower.contains("chrome")
            && (lower.contains("not found")
                || lower.contains("missing")
                || lower.contains("install"))
            && !ok
        {
            return (
                false,
                Some("已安装 agent-browser，但尚未检测到可用 Chrome，请点击安装浏览器".into()),
            );
        }
        if ok {
            return (true, None);
        }
    }

    if has_local_chrome_hint() {
        (true, None)
    } else {
        (
            false,
            Some("尚未检测到 Chrome for Testing 或系统 Chrome，可点击下载浏览器".into()),
        )
    }
}

fn parse_doctor_chrome_status(stdout: &str) -> Option<(bool, Option<String>)> {
    let value: serde_json::Value = serde_json::from_str(stdout.trim()).ok()?;
    let root = value.get("data").unwrap_or(&value);

    // Look for an array of check entries (e.g. `checks: [{ name/id, status/ok, message }]`)
    if let Some(checks) = root.get("checks").and_then(|v| v.as_array()) {
        for check in checks {
            let label = check
                .get("name")
                .or_else(|| check.get("id"))
                .or_else(|| check.get("category"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if label.contains("chrome") || label.contains("browser") {
                if let Some(ok) = check.get("ok").and_then(|v| v.as_bool()) {
                    let msg = check
                        .get("message")
                        .and_then(|v| v.as_str())
                        .map(str::to_string);
                    return Some((ok, if ok { None } else { msg }));
                }
                if let Some(status) = check.get("status").and_then(|v| v.as_str()) {
                    let ok = matches!(
                        status.to_ascii_lowercase().as_str(),
                        "ok" | "pass" | "passed" | "ready"
                    );
                    let msg = check
                        .get("message")
                        .and_then(|v| v.as_str())
                        .map(str::to_string);
                    return Some((ok, if ok { None } else { msg }));
                }
            }
        }
    }

    // Direct boolean field if present
    if let Some(ok) = root
        .get("chromeReady")
        .or_else(|| root.get("browserReady"))
        .and_then(|v| v.as_bool())
    {
        return Some((ok, None));
    }

    None
}

fn has_local_chrome_hint() -> bool {
    if let Some(home) = dirs::home_dir() {
        let browsers_dir = home.join(".agent-browser").join("browsers");
        if std::fs::read_dir(&browsers_dir)
            .ok()
            .is_some_and(|mut it| it.next().is_some())
        {
            return true;
        }
    }
    #[cfg(target_os = "macos")]
    {
        if Path::new("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome").exists()
            || Path::new("/Applications/Chromium.app/Contents/MacOS/Chromium").exists()
        {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_session_is_deterministic_and_safe() {
        assert_eq!(workspace_browser_session(None), "sololab-default");
        assert_eq!(workspace_browser_session(Some("  ")), "sololab-default");

        let a = workspace_browser_session(Some("/Users/dev/Sololab-Rust"));
        let b = workspace_browser_session(Some("/Users/dev/Sololab-Rust/"));
        assert_eq!(a, b);
        assert!(a.starts_with("sololab-sololab-rust-"));
        assert!(a
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));

        let c = workspace_browser_session(Some("/Users/dev/other-project"));
        assert_ne!(a, c);

        let non_ascii = workspace_browser_session(Some("/Users/dev/项目名称"));
        assert!(non_ascii.starts_with("sololab-"));
        assert!(non_ascii
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));
    }

    #[test]
    fn parses_doctor_json_chrome_status() {
        let ok_json = r#"{"success":true,"data":{"checks":[{"name":"Chrome","status":"ok"}]}}"#;
        assert_eq!(parse_doctor_chrome_status(ok_json), Some((true, None)));

        let missing_json =
            r#"{"checks":[{"name":"Browser","ok":false,"message":"Chrome not found"}]}"#;
        assert_eq!(
            parse_doctor_chrome_status(missing_json),
            Some((false, Some("Chrome not found".to_string())))
        );
    }
}
