//! Workspace-guarded `fs/read_text_file` & `fs/write_text_file` handler with
//! automatic before/after Unified Diff snapshotting and one-click rollback.

use chrono::Utc;
use similar::{ChangeTag, TextDiff};
use sololab_protocol::{
    FileChangeRecord, FileChangeSource, ReadTextFileParams, ReadTextFileResult, RpcError,
    WriteTextFileParams,
};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

pub struct WorkspaceFsGuard {
    root: PathBuf,
    canonical_root: PathBuf,
    changes: Mutex<HashMap<String, FileChangeRecord>>,
}

impl WorkspaceFsGuard {
    pub fn new(root: PathBuf) -> Self {
        let canonical_root = std::fs::canonicalize(&root).unwrap_or_else(|_| normalize_lexical(&root));
        Self {
            root,
            canonical_root,
            changes: Mutex::new(HashMap::new()),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Validates that `candidate` resolves inside the workspace root directory.
    pub fn resolve_guarded_path(&self, candidate: &Path) -> Result<PathBuf, RpcError> {
        let joined = if candidate.is_absolute() {
            candidate.to_path_buf()
        } else {
            self.root.join(candidate)
        };

        let normalized = resolve_with_existing_ancestor(&joined);
        if !normalized.starts_with(&self.canonical_root) {
            return Err(RpcError::invalid_params(format!(
                "Path `{}` escapes workspace root `{}`",
                joined.display(),
                self.canonical_root.display()
            )));
        }

        Ok(normalized)
    }

    pub async fn read_text_file(
        &self,
        params: ReadTextFileParams,
    ) -> Result<ReadTextFileResult, RpcError> {
        let safe_path = self.resolve_guarded_path(&params.path)?;
        let full_text = tokio::fs::read_to_string(&safe_path)
            .await
            .map_err(|e| RpcError::invalid_params(format!("Failed to read `{}`: {e}", safe_path.display())))?;

        let sliced = slice_lines(&full_text, params.line, params.limit);
        Ok(ReadTextFileResult { content: sliced })
    }

    pub async fn write_text_file(
        &self,
        workbench_session_id: &str,
        params: WriteTextFileParams,
    ) -> Result<FileChangeRecord, RpcError> {
        let safe_path = self.resolve_guarded_path(&params.path)?;

        let old_content = tokio::fs::read_to_string(&safe_path).await.ok();
        if let Some(parent) = safe_path.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| RpcError::internal(format!("Failed to create parent directory: {e}")))?;
        }

        tokio::fs::write(&safe_path, params.content.as_bytes())
            .await
            .map_err(|e| RpcError::internal(format!("Failed to write `{}`: {e}", safe_path.display())))?;

        let display_path = safe_path
            .strip_prefix(&self.canonical_root)
            .unwrap_or(&safe_path)
            .to_string_lossy()
            .to_string();

        let record = build_file_change_record(
            workbench_session_id,
            &display_path,
            old_content,
            params.content,
            FileChangeSource::AcpFsWrite,
        );

        if let Ok(mut map) = self.changes.lock() {
            map.insert(record.id.clone(), record.clone());
        }

        Ok(record)
    }

    /// Records an external tool-reported diff (`ToolCallContent::Diff`) so it can also
    /// be inspected and rolled back from the same history store.
    pub fn record_agent_diff(
        &self,
        workbench_session_id: &str,
        path: &Path,
        old_content: Option<String>,
        new_content: String,
    ) -> FileChangeRecord {
        let resolved = self
            .resolve_guarded_path(path)
            .unwrap_or_else(|_| path.to_path_buf());
        let display_path = resolved
            .strip_prefix(&self.canonical_root)
            .unwrap_or(&resolved)
            .to_string_lossy()
            .to_string();

        let record = build_file_change_record(
            workbench_session_id,
            &display_path,
            old_content,
            new_content,
            FileChangeSource::AgentToolDiff,
        );

        if let Ok(mut map) = self.changes.lock() {
            map.insert(record.id.clone(), record.clone());
        }

        record
    }

    /// Reverts a recorded change back to `old_content` (or removes the file if it didn't exist before).
    pub async fn rollback_change(&self, change_id: &str) -> Result<FileChangeRecord, RpcError> {
        let original = self
            .changes
            .lock()
            .ok()
            .and_then(|map| map.get(change_id).cloned())
            .ok_or_else(|| RpcError::invalid_params(format!("Unknown file change ID: {change_id}")))?;

        let target_path = self.resolve_guarded_path(Path::new(&original.file_path))?;
        let current_content = tokio::fs::read_to_string(&target_path).await.ok();

        let restored_text = match &original.old_content {
            Some(prev) => {
                if let Some(parent) = target_path.parent() {
                    let _ = tokio::fs::create_dir_all(parent).await;
                }
                tokio::fs::write(&target_path, prev.as_bytes())
                    .await
                    .map_err(|e| RpcError::internal(format!("Rollback write failed: {e}")))?;
                prev.clone()
            }
            None => {
                if target_path.exists() {
                    tokio::fs::remove_file(&target_path)
                        .await
                        .map_err(|e| RpcError::internal(format!("Rollback delete failed: {e}")))?;
                }
                String::new()
            }
        };

        let rollback_record = build_file_change_record(
            &original.session_id,
            &original.file_path,
            current_content,
            restored_text,
            FileChangeSource::AcpFsWrite,
        );

        if let Ok(mut map) = self.changes.lock() {
            map.insert(rollback_record.id.clone(), rollback_record.clone());
        }

        Ok(rollback_record)
    }
}

pub fn build_file_change_record(
    session_id: &str,
    display_path: &str,
    old_content: Option<String>,
    new_content: String,
    source: FileChangeSource,
) -> FileChangeRecord {
    let old_str = old_content.as_deref().unwrap_or("");
    let diff = TextDiff::from_lines(old_str, &new_content);

    let mut additions = 0usize;
    let mut deletions = 0usize;
    for change in diff.iter_all_changes() {
        match change.tag() {
            ChangeTag::Insert => additions += 1,
            ChangeTag::Delete => deletions += 1,
            ChangeTag::Equal => {}
        }
    }

    let unified_diff = diff
        .unified_diff()
        .context_radius(3)
        .header(&format!("a/{display_path}"), &format!("b/{display_path}"))
        .to_string();

    FileChangeRecord {
        id: Uuid::new_v4().to_string(),
        session_id: session_id.to_string(),
        file_path: display_path.to_string(),
        old_content,
        new_content,
        unified_diff,
        additions,
        deletions,
        source,
        created_at: Utc::now().to_rfc3339(),
    }
}

fn slice_lines(content: &str, start_line_1based: Option<u32>, limit: Option<u32>) -> String {
    if start_line_1based.is_none() && limit.is_none() {
        return content.to_string();
    }

    let start_idx = start_line_1based
        .unwrap_or(1)
        .saturating_sub(1) as usize;
    let max_lines = limit.map(|l| l as usize).unwrap_or(usize::MAX);

    content
        .lines()
        .skip(start_idx)
        .take(max_lines)
        .collect::<Vec<_>>()
        .join("\n")
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn resolve_with_existing_ancestor(path: &Path) -> PathBuf {
    let lexical = normalize_lexical(path);
    if let Ok(canon) = std::fs::canonicalize(&lexical) {
        return canon;
    }

    let mut suffix = Vec::new();
    let mut cursor = lexical.as_path();
    while let Some(name) = cursor.file_name() {
        suffix.push(name.to_os_string());
        match cursor.parent() {
            Some(parent) => {
                if let Ok(canon_parent) = std::fs::canonicalize(parent) {
                    let mut rebuilt = canon_parent;
                    for part in suffix.into_iter().rev() {
                        rebuilt.push(part);
                    }
                    return rebuilt;
                }
                cursor = parent;
            }
            None => break,
        }
    }

    lexical
}
