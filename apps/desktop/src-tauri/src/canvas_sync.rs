// Canvas edits are a proposal. Only an explicitly reviewed, workspace-bound
// transaction can replace existing source files. No paths come from MCP.
use crate::commands::DesktopHostState;
use crate::project_context::workspace;
use crate::react_preview::{build_patched, source_digest, validate_path, Bundle, Source};
use serde::{Deserialize, Serialize};
use similar::{DiffTag, TextDiff};
use sololab_env::shell_path::resolve_login_shell_path;
use std::{
    collections::VecDeque,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::State;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Proposal {
    file: String,
    base: String,
    digest: String,
    proposed: String,
}

struct Change {
    file: String,
    before: String,
    after: String,
}

struct Transaction {
    token: String,
    workspace: String,
    root: PathBuf,
    files: Vec<Change>,
    source: Option<Source>,
}

#[derive(Default)]
pub struct Reviews {
    pending: Mutex<VecDeque<Transaction>>,
    backups: Mutex<VecDeque<Transaction>>,
    writing: Mutex<()>,
}

#[derive(Serialize)]
pub struct Review {
    token: String,
    diff: String,
    merged: Vec<String>,
}

#[derive(Serialize)]
pub struct Applied {
    undo: String,
    bundle: Bundle,
}

fn read(root: &Path, file: &str) -> Result<String, String> {
    validate_path(root, file, &["tsx", "jsx", "css"])?;
    let path = root.join(file);
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024 {
        return Err(format!("{file} 太大，无法安全合并"));
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

// Both diffs are indexed against the saved build, including local edits that
// already existed at import time. Ambiguous overlaps abort the entire review.
fn merge(base: &str, current: &str, proposed: &str) -> Result<String, usize> {
    if current == base || current == proposed {
        return Ok(proposed.into());
    }
    let lines: Vec<_> = base.split_inclusive('\n').collect();
    let mut edits = Vec::new();
    for side in [current, proposed] {
        let next: Vec<_> = side.split_inclusive('\n').collect();
        let diff = TextDiff::configure()
            .timeout(std::time::Duration::from_millis(500))
            .diff_lines(base, side);
        for op in diff.ops() {
            if op.tag() == DiffTag::Equal {
                continue;
            }
            let range = op.old_range();
            edits.push((range.start, range.end, next[op.new_range()].concat()));
        }
    }
    edits.sort();
    edits.dedup();
    let mut output = String::new();
    let mut cursor = 0;
    let mut last = None;
    for (start, end, text) in edits {
        if start < cursor || last == Some(start) {
            return Err(start + 1);
        }
        output.push_str(&lines[cursor..start].concat());
        output.push_str(&text);
        cursor = end;
        last = Some(start);
    }
    output.push_str(&lines[cursor..].concat());
    Ok(output)
}

fn prepare(root: &Path, proposals: Vec<Proposal>) -> Result<(Review, Vec<Change>), String> {
    if proposals.is_empty() || proposals.len() > 32 {
        return Err("请选择 1 到 32 个文件".into());
    }
    let mut review = Review {
        token: Uuid::new_v4().to_string(),
        diff: String::new(),
        merged: Vec::new(),
    };
    let mut files: Vec<Change> = Vec::new();
    let mut total = 0;
    for Proposal {
        file,
        base,
        digest,
        proposed,
    } in proposals
    {
        total += base.len() + proposed.len();
        if total > 4 * 1024 * 1024
            || files.iter().any(|c| c.file == file)
            || source_digest(base.as_bytes()) != digest
        {
            return Err("变更过大、重复或基线不匹配，请重新审查".into());
        }
        let before = read(root, &file)?;
        let after = merge(&base, &before, &proposed).map_err(|line| {
            format!("{file} 第 {line} 行与项目中的修改冲突。没有写入文件。请保留草稿，先处理冲突。")
        })?;
        if before == after {
            continue;
        }
        if before != base {
            review.merged.push(file.clone());
        }
        let diff = TextDiff::from_lines(&before, &after);
        review.diff.push_str(
            &diff
                .unified_diff()
                .context_radius(3)
                .header(&format!("a/{file}"), &format!("b/{file}"))
                .to_string(),
        );
        files.push(Change {
            file,
            before,
            after,
        });
    }
    if files.is_empty() {
        return Err("项目已包含这些修改，无需写入".into());
    }
    Ok((review, files))
}

fn save(queue: &Mutex<VecDeque<Transaction>>, transaction: Transaction) {
    let mut queue = queue.lock().unwrap();
    if queue.len() >= 12 {
        queue.pop_front();
    }
    queue.push_back(transaction);
}

fn take(
    queue: &Mutex<VecDeque<Transaction>>,
    root: &Path,
    workspace: &str,
    token: &str,
) -> Result<Transaction, String> {
    let mut queue = queue.lock().unwrap();
    let index = queue
        .iter()
        .position(|t| t.token == token && t.workspace == workspace && t.root == root)
        .ok_or("审查记录已失效，请重新审查")?;
    Ok(queue.remove(index).unwrap())
}

fn check(root: &Path, change: &Change, reverse: bool) -> Result<(), String> {
    let expected = if reverse {
        &change.after
    } else {
        &change.before
    };
    if read(root, &change.file)? != *expected {
        return Err(format!("{} 自审查后已更改，已停止写入", change.file));
    }
    Ok(())
}

fn replace(root: &Path, change: &Change, reverse: bool) -> Result<(), String> {
    check(root, change, reverse)?;
    let dest = root.join(&change.file);
    let temp = dest.with_file_name(format!(".sololab-{}.tmp", Uuid::new_v4()));
    let content = if reverse {
        &change.before
    } else {
        &change.after
    };
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|e| e.to_string())?;
    let result = (|| {
        file.set_permissions(
            fs::metadata(&dest)
                .map_err(|e| e.to_string())?
                .permissions(),
        )
        .map_err(|e| e.to_string())?;
        file.write_all(content.as_bytes())
            .map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        check(root, change, reverse)?;
        fs::rename(&temp, &dest).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn write_all(root: &Path, files: &[Change], reverse: bool) -> Result<(), String> {
    for file in files {
        check(root, file, reverse)?;
    }
    for (i, file) in files.iter().enumerate() {
        if let Err(mut error) = replace(root, file, reverse) {
            for previous in files[..i].iter().rev() {
                if let Err(reason) = replace(root, previous, !reverse) {
                    error.push_str(&format!("。无法回滚 {}，{reason}", previous.file));
                }
            }
            return Err(error);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn review_canvas_changes(
    workspace_id: String,
    source: Source,
    proposals: Vec<Proposal>,
    state: State<'_, DesktopHostState>,
    reviews: State<'_, Reviews>,
) -> Result<Review, String> {
    let root = workspace(&state, &workspace_id)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let path = root.clone();
    let (review, files) = tauri::async_runtime::spawn_blocking(move || prepare(&path, proposals))
        .await
        .map_err(|e| e.to_string())??;
    save(
        &reviews.pending,
        Transaction {
            token: review.token.clone(),
            workspace: workspace_id,
            root,
            files,
            source: Some(source),
        },
    );
    Ok(review)
}

#[tauri::command]
pub async fn apply_canvas_changes(
    workspace_id: String,
    token: String,
    state: State<'_, DesktopHostState>,
    reviews: State<'_, Reviews>,
) -> Result<Applied, String> {
    let root = workspace(&state, &workspace_id)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let mut tx = take(&reviews.pending, &root, &workspace_id, &token)?;
    let changes = tx
        .files
        .iter()
        .map(|f| (f.file.clone(), f.after.clone()))
        .collect();
    let bundle = build_patched(
        root.clone(),
        tx.source.take().ok_or("无效审查")?,
        resolve_login_shell_path(),
        changes,
    )
    .await?;
    let _guard = reviews.writing.lock().unwrap();
    if workspace(&state, &workspace_id)?
        .canonicalize()
        .ok()
        .as_ref()
        != Some(&root)
    {
        return Err("项目已更改".into());
    }
    write_all(&root, &tx.files, false)?;
    let undo = Uuid::new_v4().to_string();
    tx.token = undo.clone();
    save(&reviews.backups, tx);
    Ok(Applied { undo, bundle })
}

#[tauri::command]
pub async fn revert_canvas_changes(
    workspace_id: String,
    token: String,
    state: State<'_, DesktopHostState>,
    reviews: State<'_, Reviews>,
) -> Result<(), String> {
    let root = workspace(&state, &workspace_id)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let _guard = reviews.writing.lock().unwrap();
    let tx = take(&reviews.backups, &root, &workspace_id, &token)?;
    if let Err(error) = write_all(&root, &tx.files, true) {
        save(&reviews.backups, tx);
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn merges_independent_changes_and_refuses_overlaps() {
        assert_eq!(
            merge("A\nB\nC\n", "X\nA\nB\nC\n", "A\nB\nD\n"),
            Ok("X\nA\nB\nD\n".into())
        );
        assert_eq!(merge("A\nB", "A\nother", "A\nnew"), Err(2));
        assert_eq!(merge("A\n", "A\nother", "A\nnew"), Err(2));
        assert_eq!(merge("a\r\nb", "a\r\nb", "a\r\nc"), Ok("a\r\nc".into()));
    }

    #[test]
    fn review_checks_all_targets_and_rollback_preserves_local_work() {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let a = root.join("a.tsx");
        let b = root.join("b.css");
        let base = "local\nline\nbase\n";
        let proposal = |file: &str| Proposal {
            file: file.into(),
            base: base.into(),
            proposed: "local\nline\ncanvas\n".into(),
            digest: source_digest(base.as_bytes()),
        };
        fs::write(&a, "work\nline\nbase\n").unwrap();
        fs::write(&b, base).unwrap();
        let (review, changes) = prepare(&root, vec![proposal("a.tsx"), proposal("b.css")]).unwrap();
        assert!(review.diff.contains("+canvas"));
        assert_eq!(review.merged, ["a.tsx"]);
        fs::write(&b, "after review").unwrap();
        assert!(write_all(&root, &changes, false).is_err());
        assert_eq!(fs::read_to_string(&a).unwrap(), "work\nline\nbase\n");
        fs::write(&b, base).unwrap();
        write_all(&root, &changes, false).unwrap();
        assert_eq!(fs::read_to_string(&a).unwrap(), "work\nline\ncanvas\n");
        fs::write(&b, "new edit").unwrap();
        assert!(write_all(&root, &changes, true).is_err());
        fs::write(&b, "local\nline\ncanvas\n").unwrap();
        write_all(&root, &changes, true).unwrap();
        assert_eq!(fs::read_to_string(a).unwrap(), "work\nline\nbase\n");
        assert_eq!(fs::read_to_string(b).unwrap(), base);
        assert!(prepare(&root, vec![proposal("../a.tsx")]).is_err());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 2);
        fs::remove_dir_all(root).unwrap();
    }
}
