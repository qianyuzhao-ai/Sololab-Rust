//! Isolated ACP adapter installer (`npm install --prefix <app_data_dir>/adapters`)
//! so `codex-acp` and `pi-acp` can be installed with one click without polluting global npm.

use crate::shell_path::{resolve_login_shell_path, which_in_path};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use thiserror::Error;
use tokio::process::Command;

#[derive(Debug, Error)]
pub enum InstallerError {
    #[error("unsupported or invalid npm package specifier `{0}`")]
    InvalidPackage(String),
    #[error("`npm` was not found in your login shell PATH; please install Node.js / npm first")]
    NpmNotFound,
    #[error("failed to create isolated adapters directory `{0}`: {1}")]
    Io(String, #[source] std::io::Error),
    #[error("npm install failed (exit {code:?}): {stderr}")]
    NpmFailed { code: Option<i32>, stderr: String },
    #[error("`{command}` failed (exit {code:?}): {stderr}")]
    CommandFailed {
        command: String,
        code: Option<i32>,
        stderr: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterInstallOutcome {
    pub package_name: String,
    pub install_dir: String,
    pub bin_dir: String,
    pub summary: String,
}

pub fn managed_adapters_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.sololab.app")
        .join("adapters")
}

pub fn managed_adapters_bin_dir() -> PathBuf {
    managed_adapters_dir().join("node_modules").join(".bin")
}

pub fn is_allowed_adapter_package(pkg: &str) -> bool {
    matches!(
        pkg,
        "@agentclientprotocol/codex-acp"
            | "@zed-industries/codex-acp"
            | "codex-acp"
            | "pi-acp"
            | "@gugu-acp/pi-acp"
            | "agent-browser"
    )
}

/// Installs an official/ecosystem ACP adapter package into Sololab's isolated `adapters/` prefix.
pub async fn install_isolated_adapter(
    package_name: &str,
) -> Result<AdapterInstallOutcome, InstallerError> {
    if !is_allowed_adapter_package(package_name) {
        return Err(InstallerError::InvalidPackage(package_name.to_string()));
    }

    let path_env = resolve_login_shell_path();
    let npm_path = which_in_path("npm", &path_env).ok_or(InstallerError::NpmNotFound)?;

    let prefix_dir = managed_adapters_dir();
    tokio::fs::create_dir_all(&prefix_dir)
        .await
        .map_err(|e| InstallerError::Io(prefix_dir.display().to_string(), e))?;

    let output = Command::new(npm_path)
        .args([
            "install",
            "--prefix",
            &prefix_dir.to_string_lossy(),
            "--no-audit",
            "--no-fund",
            "--save-exact",
            package_name,
        ])
        .env("PATH", &path_env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| InstallerError::Io("npm spawn".to_string(), e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(InstallerError::NpmFailed {
            code: output.status.code(),
            stderr,
        });
    }

    let bin_dir = managed_adapters_bin_dir();
    Ok(AdapterInstallOutcome {
        package_name: package_name.to_string(),
        install_dir: prefix_dir.to_string_lossy().to_string(),
        bin_dir: bin_dir.to_string_lossy().to_string(),
        summary: String::from_utf8_lossy(&output.stdout).trim().to_string(),
    })
}
