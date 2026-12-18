//! Atomic local persistence for workspaces, custom ACP agents,
//! and user preferences.

use anyhow::{bail, Context, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sololab_protocol::{CustomAgentConfig, WorkspaceProject};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use uuid::Uuid;

const STATE_FILE_NAME: &str = "workbench-state.json";
const ACTION_POLICY_FILE_NAME: &str = "browser-action-policy.json";

const KNOWN_ACTION_CATEGORIES: &[&str] = &[
    "navigate", "click", "fill", "eval", "download", "upload", "snapshot", "scroll", "wait",
    "read", "get", "interact", "network", "state",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSecurityConfig {
    #[serde(default)]
    pub allowed_domains: Vec<String>,
    #[serde(default)]
    pub content_boundaries: bool,
    #[serde(default)]
    pub max_output: Option<u32>,
    #[serde(default)]
    pub deny_actions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchStateSnapshot {
    #[serde(default)]
    pub workspaces: Vec<WorkspaceProject>,
    #[serde(default)]
    pub custom_agents: Vec<CustomAgentConfig>,
    #[serde(default = "default_theme")]
    pub theme_preference: String,
    #[serde(default)]
    pub agy_plan: Option<String>,
    #[serde(default)]
    pub browser_security: BrowserSecurityConfig,
}

fn default_theme() -> String {
    "system".to_string()
}

impl Default for WorkbenchStateSnapshot {
    fn default() -> Self {
        Self {
            workspaces: Vec::new(),
            custom_agents: Vec::new(),
            theme_preference: default_theme(),
            agy_plan: None,
            browser_security: BrowserSecurityConfig::default(),
        }
    }
}

pub struct LocalStore {
    root_dir: PathBuf,
    state: WorkbenchStateSnapshot,
}

impl LocalStore {
    pub fn default_data_dir() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.sololab.app")
    }

    pub fn load_or_default(root_dir: PathBuf) -> Self {
        let state_path = root_dir.join(STATE_FILE_NAME);
        let state = std::fs::read_to_string(&state_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<WorkbenchStateSnapshot>(&raw).ok())
            .unwrap_or_default();

        Self { root_dir, state }
    }

    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    pub fn snapshot(&self) -> &WorkbenchStateSnapshot {
        &self.state
    }

    pub fn list_workspaces(&self) -> Vec<WorkspaceProject> {
        self.state.workspaces.clone()
    }

    pub fn add_workspace(
        &mut self,
        root_path: &str,
        custom_name: Option<String>,
    ) -> Result<WorkspaceProject> {
        let candidate = PathBuf::from(root_path);
        if !candidate.exists() || !candidate.is_dir() {
            bail!("工作区路径不存在或不是文件夹: {root_path}");
        }

        let canonical = std::fs::canonicalize(&candidate)
            .unwrap_or(candidate)
            .to_string_lossy()
            .to_string();

        if let Some(existing) = self
            .state
            .workspaces
            .iter()
            .find(|ws| ws.root_path == canonical)
        {
            return Ok(existing.clone());
        }

        let derived_name = custom_name
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                Path::new(&canonical)
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
            })
            .unwrap_or_else(|| "Workspace".to_string());

        let ws = WorkspaceProject {
            id: Uuid::new_v4().to_string(),
            name: derived_name,
            root_path: canonical,
            created_at: Utc::now().to_rfc3339(),
        };

        self.state.workspaces.push(ws.clone());
        self.persist()?;
        Ok(ws)
    }

    pub fn remove_workspace(&mut self, workspace_id: &str) -> Result<bool> {
        let before = self.state.workspaces.len();
        self.state.workspaces.retain(|w| w.id != workspace_id);
        let removed = self.state.workspaces.len() != before;
        if removed {
            self.persist()?;
        }
        Ok(removed)
    }

    pub fn list_custom_agents(&self) -> Vec<CustomAgentConfig> {
        self.state.custom_agents.clone()
    }

    pub fn upsert_custom_agent(&mut self, agent: CustomAgentConfig) -> Result<CustomAgentConfig> {
        if let Some(slot) = self
            .state
            .custom_agents
            .iter_mut()
            .find(|a| a.id == agent.id)
        {
            *slot = agent.clone();
        } else {
            self.state.custom_agents.push(agent.clone());
        }
        self.persist()?;
        Ok(agent)
    }

    pub fn remove_custom_agent(&mut self, id: &str) -> Result<bool> {
        let before = self.state.custom_agents.len();
        self.state.custom_agents.retain(|a| a.id != id);
        let removed = self.state.custom_agents.len() != before;
        if removed {
            self.persist()?;
        }
        Ok(removed)
    }

    pub fn theme_preference(&self) -> &str {
        &self.state.theme_preference
    }

    pub fn set_theme_preference(&mut self, pref: String) -> Result<()> {
        self.state.theme_preference = pref;
        self.persist()
    }

    pub fn agy_plan(&self) -> Option<&str> {
        self.state.agy_plan.as_deref()
    }

    pub fn set_agy_plan(&mut self, plan: Option<String>) -> Result<()> {
        self.state.agy_plan = plan
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        self.persist()
    }

    pub fn browser_security(&self) -> BrowserSecurityConfig {
        self.state.browser_security.clone()
    }

    pub fn set_browser_security(
        &mut self,
        config: BrowserSecurityConfig,
    ) -> Result<BrowserSecurityConfig> {
        let mut seen_domains = HashSet::new();
        let allowed_domains: Vec<String> = config
            .allowed_domains
            .into_iter()
            .map(|d| d.trim().to_ascii_lowercase())
            .filter(|d| !d.is_empty() && seen_domains.insert(d.clone()))
            .collect();

        let mut seen_actions = HashSet::new();
        let deny_actions: Vec<String> = config
            .deny_actions
            .into_iter()
            .map(|a| a.trim().to_ascii_lowercase())
            .filter(|a| {
                KNOWN_ACTION_CATEGORIES.contains(&a.as_str()) && seen_actions.insert(a.clone())
            })
            .collect();

        let max_output = config
            .max_output
            .filter(|&v| v > 0)
            .map(|v| v.clamp(1000, 1_000_000));

        let normalized = BrowserSecurityConfig {
            allowed_domains,
            content_boundaries: config.content_boundaries,
            max_output,
            deny_actions,
        };

        self.sync_action_policy_file(&normalized)?;
        self.state.browser_security = normalized.clone();
        self.persist()?;
        Ok(normalized)
    }

    /// Returns `AGENT_BROWSER_*` environment variables corresponding to the saved
    /// browser security policy so both the sidebar browser and ACP/terminal child
    /// processes enforce the exact same guardrails.
    pub fn browser_security_env(&self) -> HashMap<String, String> {
        let mut env = HashMap::new();
        let cfg = &self.state.browser_security;
        if !cfg.allowed_domains.is_empty() {
            env.insert(
                "AGENT_BROWSER_ALLOWED_DOMAINS".to_string(),
                cfg.allowed_domains.join(","),
            );
        }
        if cfg.content_boundaries {
            env.insert(
                "AGENT_BROWSER_CONTENT_BOUNDARIES".to_string(),
                "1".to_string(),
            );
        }
        if let Some(limit) = cfg.max_output {
            env.insert("AGENT_BROWSER_MAX_OUTPUT".to_string(), limit.to_string());
        }
        if !cfg.deny_actions.is_empty() {
            let policy_path = self.action_policy_path();
            if policy_path.is_file() {
                env.insert(
                    "AGENT_BROWSER_ACTION_POLICY".to_string(),
                    policy_path.to_string_lossy().into_owned(),
                );
            }
        }
        env
    }

    fn action_policy_path(&self) -> PathBuf {
        self.root_dir.join(ACTION_POLICY_FILE_NAME)
    }

    fn sync_action_policy_file(&self, cfg: &BrowserSecurityConfig) -> Result<()> {
        let target = self.action_policy_path();
        if cfg.deny_actions.is_empty() {
            if target.exists() {
                let _ = std::fs::remove_file(&target);
            }
            return Ok(());
        }

        std::fs::create_dir_all(&self.root_dir).with_context(|| {
            format!("Failed to create storage dir `{}`", self.root_dir.display())
        })?;
        let policy = serde_json::json!({
            "default": "allow",
            "deny": cfg.deny_actions,
        });
        let tmp = self.root_dir.join(format!("{ACTION_POLICY_FILE_NAME}.tmp"));
        std::fs::write(&tmp, serde_json::to_vec_pretty(&policy)?)
            .with_context(|| format!("Failed to write temp policy `{}`", tmp.display()))?;
        std::fs::rename(&tmp, &target)
            .with_context(|| format!("Failed to commit policy `{}`", target.display()))?;
        Ok(())
    }

    fn persist(&self) -> Result<()> {
        std::fs::create_dir_all(&self.root_dir).with_context(|| {
            format!("Failed to create storage dir `{}`", self.root_dir.display())
        })?;

        let target = self.root_dir.join(STATE_FILE_NAME);
        let tmp = self.root_dir.join(format!("{STATE_FILE_NAME}.tmp"));

        let payload = serde_json::to_vec_pretty(&self.state)
            .context("Failed to serialize workbench state")?;
        std::fs::write(&tmp, payload)
            .with_context(|| format!("Failed to write temp state `{}`", tmp.display()))?;
        std::fs::rename(&tmp, &target)
            .with_context(|| format!("Failed to commit state `{}`", target.display()))?;

        Ok(())
    }
}
