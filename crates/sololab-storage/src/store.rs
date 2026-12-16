//! Atomic local persistence for workspaces, session metadata index, custom ACP agents,
//! and user preferences.

use anyhow::{bail, Context, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sololab_protocol::{CustomAgentConfig, SavedSessionRecord, WorkspaceProject};
use std::path::{Path, PathBuf};
use uuid::Uuid;

const STATE_FILE_NAME: &str = "workbench-state.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchStateSnapshot {
    #[serde(default)]
    pub workspaces: Vec<WorkspaceProject>,
    #[serde(default)]
    pub sessions: Vec<SavedSessionRecord>,
    #[serde(default)]
    pub custom_agents: Vec<CustomAgentConfig>,
    #[serde(default = "default_theme")]
    pub theme_preference: String,
}

fn default_theme() -> String {
    "system".to_string()
}

impl Default for WorkbenchStateSnapshot {
    fn default() -> Self {
        Self {
            workspaces: Vec::new(),
            sessions: Vec::new(),
            custom_agents: Vec::new(),
            theme_preference: default_theme(),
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
            self.state
                .sessions
                .retain(|s| s.workspace_id.as_deref() != Some(workspace_id));
            self.persist()?;
        }
        Ok(removed)
    }

    pub fn list_sessions(&self, workspace_id: Option<&str>) -> Vec<SavedSessionRecord> {
        self.state
            .sessions
            .iter()
            .filter(|s| workspace_id.is_none_or(|wid| s.workspace_id.as_deref() == Some(wid)))
            .cloned()
            .collect()
    }

    pub fn upsert_session(&mut self, mut record: SavedSessionRecord) -> Result<SavedSessionRecord> {
        record.updated_at = Utc::now().to_rfc3339();
        if let Some(slot) = self.state.sessions.iter_mut().find(|s| s.id == record.id) {
            *slot = record.clone();
        } else {
            self.state.sessions.insert(0, record.clone());
        }
        self.persist()?;
        Ok(record)
    }

    pub fn touch_session(&mut self, session_id: &str) -> Result<()> {
        if let Some(record) = self.state.sessions.iter_mut().find(|s| s.id == session_id) {
            record.updated_at = Utc::now().to_rfc3339();
            self.persist()?;
        }
        Ok(())
    }

    pub fn remove_session(&mut self, session_id: &str) -> Result<bool> {
        let before = self.state.sessions.len();
        self.state.sessions.retain(|s| s.id != session_id);
        let removed = self.state.sessions.len() != before;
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
