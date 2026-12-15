//! Workspace-guarded `fs/read_text_file` & `fs/write_text_file` handler with Unified Diff snapshotting.

use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct WorkspaceFsGuard {
    pub root: PathBuf,
}

impl WorkspaceFsGuard {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }
}
