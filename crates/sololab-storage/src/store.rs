//! Persistent local workspace & session registry.

use serde::{Deserialize, Serialize};
use sololab_protocol::WorkspaceProject;
use std::path::PathBuf;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchStateSnapshot {
    pub workspaces: Vec<WorkspaceProject>,
}

pub struct LocalStore {
    root_dir: PathBuf,
}

impl LocalStore {
    pub fn new(root_dir: PathBuf) -> Self {
        Self { root_dir }
    }

    pub fn default_data_dir() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("com.sololab.app")
    }

    pub fn root_dir(&self) -> &PathBuf {
        &self.root_dir
    }
}
