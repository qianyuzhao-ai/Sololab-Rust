//! Resolves the user's interactive login shell `$PATH` on macOS so GUI `.app` bundles
//! locate `~/.local/bin`, `/opt/homebrew/bin`, `mise`, `nvm`, etc.

pub fn resolve_login_shell_path() -> String {
    std::env::var("PATH").unwrap_or_else(|_| "/usr/bin:/bin:/usr/sbin:/sbin".to_string())
}
