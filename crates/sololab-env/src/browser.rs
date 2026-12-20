//! Workspace browser identity and native browser MCP registration for Pi.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub const DEFAULT_BROWSER_SESSION: &str = "sololab-default";

pub fn managed_shims_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.sololab.app")
        .join("shims")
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
    configure_pi_extension(env, server, &managed_shims_dir())
}

#[cfg(unix)]
fn configure_pi_extension(
    env: &mut HashMap<String, String>,
    server: &serde_json::Value,
    dir: &Path,
) -> std::io::Result<()> {
    write_shim(dir, "sololab-pi.mjs", include_str!("pi-browser.mjs"), 0o600)?;
    let command = write_shim(
        dir,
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

/// Derive a stable workspace name for browser events and handoff.
pub fn workspace_browser_session(workspace_root: Option<&str>) -> String {
    let Some(raw) = workspace_root.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_BROWSER_SESSION.to_string();
    };

    let normalized = trim_trailing_separators(raw);
    if normalized.is_empty() {
        return DEFAULT_BROWSER_SESSION.to_string();
    }

    let hash = fnv1a_64(normalized.as_bytes());
    let short_hash = (hash ^ (hash >> 32)) as u32;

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

    #[cfg(unix)]
    #[test]
    fn pi_browser_registration_is_process_local_and_respects_custom_commands() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("sololab pi {}", uuid::Uuid::new_v4()));
        let mut env = HashMap::from([("PI_ACP_PI_COMMAND".into(), "custom-pi".into())]);
        let config = serde_json::json!({
            "name":"sololab-browser", "command":"desktop", "args":["--browser-mcp"],
            "env":[{"name":"SOLOLAB_BROWSER_SECRET","value":"fixture-secret"}]
        });
        configure_pi_browser(&mut env, &config).unwrap();
        assert_eq!(env["PI_ACP_PI_COMMAND"], "custom-pi");
        assert!(!dir.exists());
        env.remove("PI_ACP_PI_COMMAND");
        configure_pi_extension(&mut env, &config, &dir).unwrap();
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
}
