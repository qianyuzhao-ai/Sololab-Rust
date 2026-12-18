//! Resolves the user's interactive login shell `$PATH` on macOS so GUI `.app` bundles
//! reliably locate `~/.local/bin`, `/opt/homebrew/bin`, `mise`, `nvm`, Cargo, and Sololab's
//! isolated ACP adapters directory.

use crate::installer::managed_adapters_bin_dir;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

const START_MARKER: &str = "__SOLOLAB_PATH_START__";
const END_MARKER: &str = "__SOLOLAB_PATH_END__";

static CACHED_LOGIN_PATH: OnceLock<String> = OnceLock::new();

/// Resolves and caches the complete `$PATH` combining:
/// 1. Sololab's isolated `<AppDataDir>/adapters/node_modules/.bin`
/// 2. User's interactive login shell `$PATH` (`$SHELL -ilc`)
/// 3. Current process `PATH` and standard macOS developer binary locations
pub fn resolve_login_shell_path() -> String {
    let base = CACHED_LOGIN_PATH
        .get_or_init(probe_login_shell_path_uncached)
        .clone();

    // Always prepend managed_adapters_bin_dir dynamically so newly installed adapters are found immediately.
    prepend_path(&managed_adapters_bin_dir(), &base)
}

/// Builds a baseline environment variable map for spawning ACP child processes.
pub fn build_acp_child_env() -> HashMap<String, String> {
    let mut env: HashMap<String, String> = std::env::vars().collect();
    env.insert("PATH".to_string(), resolve_login_shell_path());
    env
}

/// Searches `path_env` for an executable binary named `binary_or_path`.
pub fn which_in_path(binary_or_path: &str, path_env: &str) -> Option<PathBuf> {
    let candidate = Path::new(binary_or_path);
    if candidate.is_absolute() || binary_or_path.contains(std::path::MAIN_SEPARATOR) {
        return is_executable_file(candidate).then(|| candidate.to_path_buf());
    }

    for dir in std::env::split_paths(path_env) {
        let full = dir.join(binary_or_path);
        if is_executable_file(&full) {
            return Some(full);
        }
    }

    None
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub(crate) fn prepend_path(first: &Path, existing: &str) -> String {
    let mut ordered = Vec::new();
    let mut seen = HashSet::new();

    let first_buf = first.to_path_buf();
    seen.insert(first_buf.clone());
    ordered.push(first_buf);

    for entry in std::env::split_paths(existing) {
        if !entry.as_os_str().is_empty() && seen.insert(entry.clone()) {
            ordered.push(entry);
        }
    }

    std::env::join_paths(ordered)
        .map(|os| os.to_string_lossy().to_string())
        .unwrap_or_else(|_| existing.to_string())
}

fn probe_login_shell_path_uncached() -> String {
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1. Query user's login shell with delimiters so banner noise in .zshrc is ignored.
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let script = format!("printf '{START_MARKER}%s{END_MARKER}' \"$PATH\"");
    if let Ok(output) = Command::new(&shell).args(["-ilc", &script]).output() {
        let text = String::from_utf8_lossy(&output.stdout);
        if let Some(extracted) = extract_between_markers(&text, START_MARKER, END_MARKER) {
            candidates.extend(std::env::split_paths(extracted));
        }
    }

    // 2. Include current process PATH
    if let Ok(current) = std::env::var("PATH") {
        candidates.extend(std::env::split_paths(&current));
    }

    // 3. Fallback standard macOS & developer tool locations
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".local/bin"));
        candidates.push(home.join(".local/share/mise/shims"));
        candidates.push(home.join(".cargo/bin"));
        candidates.push(home.join(".bun/bin"));
    }
    candidates.push(PathBuf::from("/opt/homebrew/bin"));
    candidates.push(PathBuf::from("/opt/homebrew/sbin"));
    candidates.push(PathBuf::from("/usr/local/bin"));
    candidates.push(PathBuf::from("/usr/bin"));
    candidates.push(PathBuf::from("/bin"));
    candidates.push(PathBuf::from("/usr/sbin"));
    candidates.push(PathBuf::from("/sbin"));

    let mut unique = Vec::new();
    let mut seen = HashSet::new();
    for p in candidates {
        if !p.as_os_str().is_empty() && seen.insert(p.clone()) {
            unique.push(p);
        }
    }

    std::env::join_paths(unique)
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|_| "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin".to_string())
}

pub(crate) fn extract_between_markers<'a>(
    input: &'a str,
    start_marker: &str,
    end_marker: &str,
) -> Option<&'a str> {
    let start = input.find(start_marker)? + start_marker.len();
    let rest = &input[start..];
    let end = rest.find(end_marker)?;
    Some(&rest[..end])
}
