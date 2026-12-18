use crate::commands::DesktopHostState;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    process::Command,
};
use tauri::State;

#[derive(Serialize)]
pub struct ProjectContext {
    branch: Option<String>,
    branches: Vec<String>,
    files: Vec<String>,
}

pub(crate) fn workspace(state: &DesktopHostState, id: &str) -> Result<PathBuf, String> {
    state
        .store
        .lock()
        .map_err(|_| "无法读取项目")?
        .list_workspaces()
        .into_iter()
        .find(|w| w.id == id)
        .map(|w| PathBuf::from(w.root_path))
        .ok_or_else(|| "项目已移除".into())
}

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let result = Command::new("git")
        .current_dir(root)
        .args(args)
        .output()
        .map_err(|e| e.to_string())?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&result.stdout).into_owned())
}

fn inspect(root: &Path) -> ProjectContext {
    let branches = git(
        root,
        &["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"],
    )
    .unwrap_or_default()
    .lines()
    .map(String::from)
    .collect();
    let branch = git(root, &["symbolic-ref", "--short", "HEAD"])
        .or_else(|_| git(root, &["rev-parse", "--short", "HEAD"]))
        .ok()
        .map(|v| v.trim().to_string());
    let files = git(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
            ".",
        ],
    )
    .unwrap_or_default()
    .split_terminator('\0')
    .filter(|v| !v.contains(['\n', '\r']))
    .take(20000)
    .map(String::from)
    .collect();
    ProjectContext {
        branch,
        branches,
        files,
    }
}

#[tauri::command]
pub async fn project_context(
    workspace_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<ProjectContext, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || inspect(&root))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn switch_project_branch(
    workspace_id: String,
    branch: String,
    state: State<'_, DesktopHostState>,
) -> Result<ProjectContext, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || switch(&root, &branch))
        .await
        .map_err(|e| e.to_string())?
}

fn switch(root: &Path, branch: &str) -> Result<ProjectContext, String> {
    if !inspect(root).branches.iter().any(|name| name == branch) {
        return Err("请选择现有本地分支".into());
    }
    if !git(root, &["status", "--porcelain"])?.is_empty() {
        return Err("存在未提交的改动，请先处理后再切换分支".into());
    }
    git(
        root,
        &[
            "switch",
            "--no-guess",
            "--no-overwrite-ignore",
            "--",
            branch,
        ],
    )?;
    Ok(inspect(root))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switches_only_clean_projects_to_existing_local_branches() {
        let root = std::env::temp_dir().join(format!(
            "solo-context-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_micros()
        ));
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-b", "main"]).unwrap();
        git(
            &root,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "-c",
                "core.hooksPath=/dev/null",
                "commit",
                "--allow-empty",
                "-m",
                "init",
            ],
        )
        .unwrap();
        git(&root, &["branch", "topic"]).unwrap();
        assert!(switch(&root, "missing").is_err());
        assert_eq!(
            switch(&root, "topic").unwrap().branch.as_deref(),
            Some("topic")
        );
        std::fs::write(root.join("sample file.txt"), "keep").unwrap();
        assert!(switch(&root, "main").is_err());
        assert_eq!(inspect(&root).files, vec!["sample file.txt"]);
        assert_eq!(inspect(&root).branch.as_deref(), Some("topic"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
