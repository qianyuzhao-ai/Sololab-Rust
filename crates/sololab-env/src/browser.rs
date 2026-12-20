//! `agent-browser` environment discovery, workspace session naming, and Chrome setup.

use crate::installer::{install_isolated_adapter, managed_adapters_dir, InstallerError};
use crate::shell_path::{prepend_path, resolve_login_shell_path, which_in_path};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

pub const AGENT_BROWSER_PACKAGE: &str = "agent-browser";
pub const AGENT_BROWSER_SESSION_ENV: &str = "AGENT_BROWSER_SESSION";
pub const AGENT_BROWSER_HEADED_ENV: &str = "AGENT_BROWSER_HEADED";
pub const AGENT_BROWSER_ARGS_ENV: &str = "AGENT_BROWSER_ARGS";
pub const SOLOLAB_BROWSER_PAUSE_ENV: &str = "SOLOLAB_BROWSER_PAUSE";
pub const SOLOLAB_SHIM_DIR_ENV: &str = "SOLOLAB_AGENT_BROWSER_SHIM_DIR";
pub const DEFAULT_BROWSER_SESSION: &str = "sololab-default";

// Shared stream & HiDPI launch defaults used by both Sololab's sidebar and ACP
// child processes so both produce the exact same `agent-browser` launch hash
// (avoiding Chrome relaunches) and render crisp 2x Retina frames.
pub const STREAM_QUALITY: &str = "92";
pub const STREAM_MAX_WIDTH: &str = "3840";
pub const STREAM_MAX_HEIGHT: &str = "3840";
// Headless Chrome otherwise produces ~60 Hz even on ProMotion. The stream
// caps delivery at 120 and the sidebar acknowledges frames on display ticks.
#[cfg(target_os = "macos")]
pub const STREAM_RETINA_ARGS: &str = "--force-device-scale-factor=2,--disable-frame-rate-limit";
#[cfg(not(target_os = "macos"))]
pub const STREAM_RETINA_ARGS: &str = "--force-device-scale-factor=2";

#[cfg(unix)]
const HEADLESS_SHIM_SCRIPT: &str = r#"#!/bin/sh
# Sololab headless shim for agent-browser: strips `--headed` so AI agents keep
# rendering inside Sololab's right-sidebar browser instead of popping up desktop Chrome.
set -eu

# A workspace pause also applies to agents using the legacy shell path.
if [ -n "${SOLOLAB_BROWSER_PAUSE:-}" ] && [ -d "$SOLOLAB_BROWSER_PAUSE" ]; then
  echo "SoloLab browser is under user control. Wait for the user to resume and take a new snapshot." >&2
  exit 75
fi

SHIM_DIR="${SOLOLAB_AGENT_BROWSER_SHIM_DIR:-$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)}"

REAL_BIN=""
OLD_IFS="$IFS"
IFS=":"
for dir in $PATH; do
  [ -z "$dir" ] && continue
  [ "$dir" = "$SHIM_DIR" ] && continue
  if [ -x "$dir/agent-browser" ] && [ ! -d "$dir/agent-browser" ]; then
    REAL_BIN="$dir/agent-browser"
    break
  fi
done
IFS="$OLD_IFS"

if [ -z "$REAL_BIN" ]; then
  echo "agent-browser not found in PATH" >&2
  exit 127
fi

if [ "${SOLOLAB_ALLOW_HEADED:-0}" = "1" ]; then
  exec "$REAL_BIN" "$@"
fi

export AGENT_BROWSER_HEADED=0

skip_next=0
count=$#
i=0
while [ "$i" -lt "$count" ]; do
  arg="$1"
  shift
  i=$((i + 1))
  if [ "$skip_next" -eq 1 ]; then
    skip_next=0
    case "$arg" in
      true|TRUE|1|false|FALSE|0) continue ;;
    esac
  fi
  case "$arg" in
    --headed)
      skip_next=1
      continue
      ;;
    --headed=*)
      continue
      ;;
  esac
  set -- "$@" "$arg"
done

exec "$REAL_BIN" "$@"
"#;

pub fn managed_shims_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.sololab.app")
        .join("shims")
}

/// Writes (or updates) the headless `agent-browser` wrapper script inside `dir`.
#[cfg(unix)]
pub fn write_headless_browser_shim(dir: &Path) -> std::io::Result<PathBuf> {
    write_shim(dir, "agent-browser", HEADLESS_SHIM_SCRIPT, 0o755)
}

#[cfg(unix)]
fn write_shim(dir: &Path, name: &str, script: &str, mode: u32) -> std::io::Result<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(dir)?;
    let path = dir.join(name);
    let unchanged = std::fs::read_to_string(&path)
        .ok()
        .is_some_and(|existing| existing == script);
    if !unchanged {
        let tmp = dir.join(format!("{name}.{}.tmp", uuid::Uuid::new_v4()));
        std::fs::write(&tmp, script)?;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(mode))?;
        std::fs::rename(&tmp, &path)?;
    } else {
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode));
    }
    Ok(path)
}

/// pi-acp 0.0.36 accepts ACP mcpServers but doesn't forward them to pi --mode rpc.
/// Keep the browser registration in the child environment. The two shared files
/// contain no session data. Respect a user-supplied Pi launcher.
#[cfg(unix)]
pub fn configure_pi_browser(
    env: &mut HashMap<String, String>,
    server: &serde_json::Value,
) -> std::io::Result<()> {
    if env.contains_key("PI_ACP_PI_COMMAND") || server["name"] != "sololab-browser" {
        return Ok(());
    }
    let Some(dir) = env.get(SOLOLAB_SHIM_DIR_ENV).map(PathBuf::from) else {
        return Ok(());
    };
    write_shim(
        &dir,
        "sololab-pi.mjs",
        include_str!("pi-browser.mjs"),
        0o600,
    )?;
    let command = write_shim(
        &dir,
        "sololab-pi",
        r#"#!/bin/sh
unset PI_ACP_PI_COMMAND
exec pi --extension "$0.mjs" "$@"
"#,
        0o700,
    )?;
    env.insert(
        "PI_ACP_PI_COMMAND".into(),
        command.to_string_lossy().into_owned(),
    );
    env.insert("SOLOLAB_PI_BROWSER".into(), server.to_string());
    Ok(())
}

#[cfg(not(unix))]
pub fn write_headless_browser_shim(_dir: &Path) -> std::io::Result<PathBuf> {
    Err(std::io::Error::new(
        std::io::ErrorKind::Unsupported,
        "headless shim is only supported on Unix",
    ))
}

/// Ensures Sololab's headless `agent-browser` shim exists and returns its parent directory.
pub fn ensure_headless_browser_shim() -> Option<PathBuf> {
    let dir = managed_shims_dir();
    write_headless_browser_shim(&dir).ok().map(|_| dir)
}

/// Injects workspace `AGENT_BROWSER_SESSION`, security policy env vars,
/// `AGENT_BROWSER_HEADED=0`, and prepends the headless shim directory to `PATH`
/// so ACP child processes never pop up stray desktop Chrome windows.
pub fn apply_managed_browser_env(
    env: &mut HashMap<String, String>,
    session_name: String,
    security_env: HashMap<String, String>,
) {
    for (k, v) in security_env {
        env.entry(k).or_insert(v);
    }
    env.entry(AGENT_BROWSER_SESSION_ENV.to_string())
        .or_insert(session_name);
    env.insert(AGENT_BROWSER_HEADED_ENV.to_string(), "0".to_string());
    env.entry("AGENT_BROWSER_STREAM_QUALITY".to_string())
        .or_insert_with(|| STREAM_QUALITY.to_string());
    env.entry("AGENT_BROWSER_STREAM_MAX_WIDTH".to_string())
        .or_insert_with(|| STREAM_MAX_WIDTH.to_string());
    env.entry("AGENT_BROWSER_STREAM_MAX_HEIGHT".to_string())
        .or_insert_with(|| STREAM_MAX_HEIGHT.to_string());
    env.entry(AGENT_BROWSER_ARGS_ENV.to_string())
        .and_modify(|existing| {
            for arg in STREAM_RETINA_ARGS.split(',') {
                let flag = arg.split('=').next().unwrap();
                if !existing.contains(flag) {
                    if !existing.is_empty() {
                        existing.push(',');
                    }
                    existing.push_str(arg);
                }
            }
        })
        .or_insert_with(|| STREAM_RETINA_ARGS.to_string());

    if let Some(shim_dir) = ensure_headless_browser_shim() {
        let base_path = env
            .get("PATH")
            .cloned()
            .unwrap_or_else(resolve_login_shell_path);
        env.insert(
            SOLOLAB_SHIM_DIR_ENV.to_string(),
            shim_dir.to_string_lossy().into_owned(),
        );
        env.insert("PATH".to_string(), prepend_path(&shim_dir, &base_path));
    }
}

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

    #[cfg(unix)]
    #[test]
    fn pi_browser_registration_is_process_local_and_respects_custom_commands() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("sololab pi {}", uuid::Uuid::new_v4()));
        let mut env = HashMap::from([
            (
                SOLOLAB_SHIM_DIR_ENV.to_owned(),
                dir.to_string_lossy().into_owned(),
            ),
            ("PI_ACP_PI_COMMAND".into(), "custom-pi".into()),
        ]);
        let config = serde_json::json!({
            "name":"sololab-browser", "command":"desktop", "args":["--browser-mcp"],
            "env":[{"name":"SOLOLAB_BROWSER_SECRET","value":"fixture-secret"}]
        });
        configure_pi_browser(&mut env, &config).unwrap();
        assert_eq!(env["PI_ACP_PI_COMMAND"], "custom-pi");
        assert!(!dir.exists());
        env.remove("PI_ACP_PI_COMMAND");
        configure_pi_browser(&mut env, &config).unwrap();
        assert_eq!(env["SOLOLAB_PI_BROWSER"], config.to_string());
        for name in ["sololab-pi", "sololab-pi.mjs"] {
            let path = dir.join(name);
            assert_eq!(path.metadata().unwrap().permissions().mode() & 0o077, 0);
            assert!(!std::fs::read_to_string(path)
                .unwrap()
                .contains("fixture-secret"));
        }
        let pi = dir.join("pi");
        std::fs::write(&pi, "#!/bin/sh\nprintf '%s\\n' \"$@\"\n").unwrap();
        std::fs::set_permissions(&pi, std::fs::Permissions::from_mode(0o700)).unwrap();
        let output = std::process::Command::new(&env["PI_ACP_PI_COMMAND"])
            .envs(&env)
            .env("PATH", &dir)
            .args(["--mode", "rpc", "--session", "a b"])
            .output()
            .unwrap();
        assert!(output.status.success());
        assert_eq!(
            String::from_utf8(output.stdout).unwrap(),
            format!(
                "--extension\n{}/sololab-pi.mjs\n--mode\nrpc\n--session\na b\n",
                dir.display()
            )
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn headless_shim_strips_headed_flags_and_preserves_other_args() {
        use std::os::unix::fs::PermissionsExt;

        let root = std::env::temp_dir().join(format!("sololab-shim-test-{}", std::process::id()));
        let shim_dir = root.join("shims");
        let real_dir = root.join("real");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&real_dir).unwrap();

        let fake_real = real_dir.join("agent-browser");
        std::fs::write(
            &fake_real,
            "#!/bin/sh\nprintf 'HEADED=%s\\n' \"${AGENT_BROWSER_HEADED:-}\"\nfor a in \"$@\"; do printf 'ARG=%s\\n' \"$a\"; done\n",
        )
        .unwrap();
        std::fs::set_permissions(&fake_real, std::fs::Permissions::from_mode(0o755)).unwrap();

        let shim_bin = write_headless_browser_shim(&shim_dir).unwrap();
        let combined_path = format!(
            "{}:{}:/usr/bin:/bin",
            shim_dir.display(),
            real_dir.display()
        );

        let out = std::process::Command::new(&shim_bin)
            .args([
                "--headed",
                "open",
                "https://www.youtube.com/",
                "--headed=true",
                "--headed",
                "true",
                "--text",
                "keep --headed inside",
            ])
            .env("PATH", &combined_path)
            .env(SOLOLAB_SHIM_DIR_ENV, &shim_dir)
            .env("AGENT_BROWSER_HEADED", "1")
            .output()
            .unwrap();

        assert!(
            out.status.success(),
            "shim failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert_eq!(
            stdout,
            "HEADED=0\nARG=open\nARG=https://www.youtube.com/\nARG=--text\nARG=keep --headed inside\n"
        );

        let blocked = std::process::Command::new(&shim_bin)
            .arg("tab")
            .env("PATH", &combined_path)
            .env(SOLOLAB_BROWSER_PAUSE_ENV, &root)
            .output()
            .unwrap();
        assert_eq!(blocked.status.code(), Some(75));
        assert!(blocked.stdout.is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
