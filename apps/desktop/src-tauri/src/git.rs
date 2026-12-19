use crate::commands::DesktopHostState;
use crate::project_context::workspace;
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path, PathBuf},
    process::Command,
};
use tauri::State;

const MAX_DIFF_BYTES: usize = 512 * 1024;
const DEFAULT_LOG_LIMIT: usize = 160;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRefBadge {
    pub label: String,
    pub kind: String, // "head" | "branch" | "remote" | "tag"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchInfo {
    pub name: String,
    pub kind: String, // "local" | "remote"
    pub current: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitTagInfo {
    pub name: String,
    pub commit_hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitWorkingFile {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String, // "M" | "A" | "D" | "R" | "U"
    pub staged: bool,
    pub untracked: bool,
    pub additions: u32,
    pub deletions: u32,
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitSummary {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub author: String,
    pub email: String,
    pub date: String,
    pub refs: Vec<GitRefBadge>,
    pub parents: Vec<String>,
    pub lane: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitFileEntry {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub additions: u32,
    pub deletions: u32,
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDetail {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub body: String,
    pub author: String,
    pub email: String,
    pub date: String,
    pub refs: Vec<GitRefBadge>,
    pub branches: Vec<String>,
    pub files: Vec<GitCommitFileEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileDiff {
    pub path: String,
    pub diff: String,
    pub binary: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSnapshot {
    pub is_repo: bool,
    pub root_path: String,
    pub current_branch: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub branches: Vec<GitBranchInfo>,
    pub tags: Vec<GitTagInfo>,
    pub changes: Vec<GitWorkingFile>,
    pub commits: Vec<GitCommitSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitActionResult {
    pub summary: String,
    pub snapshot: GitSnapshot,
}

fn run_git(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .current_dir(root)
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .output()
        .map_err(|e| format!("无法执行 git：{e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            "git 命令执行失败".to_string()
        } else {
            msg
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn run_git_bytes(root: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = Command::new("git")
        .current_dir(root)
        .args(["-c", "core.quotepath=false"])
        .args(args)
        .output()
        .map_err(|e| format!("无法执行 git：{e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git 命令执行失败".to_string()
        } else {
            stderr
        });
    }
    Ok(output.stdout)
}

fn validate_relative_path(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if path.is_empty() || p.is_absolute() {
        return Err("无效的相对路径".into());
    }
    for comp in p.components() {
        if matches!(
            comp,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
            return Err("路径不允许越界访问工作区外部".into());
        }
    }
    Ok(p.to_path_buf())
}

fn has_head(root: &Path) -> bool {
    run_git(root, &["rev-parse", "--verify", "HEAD"]).is_ok()
}

fn parse_refs(raw: &str) -> Vec<GitRefBadge> {
    let mut out = Vec::new();
    for item in raw.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(target) = item.strip_prefix("HEAD -> ") {
            out.push(GitRefBadge {
                label: "HEAD".into(),
                kind: "head".into(),
            });
            out.push(GitRefBadge {
                label: target.trim().into(),
                kind: "branch".into(),
            });
        } else if item == "HEAD" {
            out.push(GitRefBadge {
                label: "HEAD".into(),
                kind: "head".into(),
            });
        } else if let Some(tag) = item.strip_prefix("tag: ") {
            out.push(GitRefBadge {
                label: tag.trim().into(),
                kind: "tag".into(),
            });
        } else if item.contains('/') {
            if item.ends_with("/HEAD") {
                continue;
            }
            out.push(GitRefBadge {
                label: item.into(),
                kind: "remote".into(),
            });
        } else {
            out.push(GitRefBadge {
                label: item.into(),
                kind: "branch".into(),
            });
        }
    }
    out
}

fn parse_numstat(output: &str) -> HashMap<String, (u32, u32, bool)> {
    let mut stats = HashMap::new();
    for line in output.lines() {
        let mut parts = line.splitn(3, '\t');
        let (Some(add_s), Some(del_s), Some(raw_path)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let path = normalize_numstat_path(raw_path);
        if add_s == "-" || del_s == "-" {
            stats.insert(path, (0, 0, true));
        } else {
            let add = add_s.parse::<u32>().unwrap_or(0);
            let del = del_s.parse::<u32>().unwrap_or(0);
            stats.insert(path, (add, del, false));
        }
    }
    stats
}

fn normalize_numstat_path(raw: &str) -> String {
    // Handle rename forms like `a/{old.rs => new.rs}` or `old.rs => new.rs`.
    if let (Some(open), Some(close)) = (raw.find('{'), raw.find('}')) {
        if open < close {
            let inside = &raw[open + 1..close];
            if let Some((_, right)) = inside.split_once(" => ") {
                let prefix = &raw[..open];
                let suffix = &raw[close + 1..];
                let joined = format!("{prefix}{right}{suffix}");
                return joined.replace("//", "/");
            }
        }
    }
    if let Some((_, right)) = raw.split_once(" => ") {
        return right.to_string();
    }
    raw.to_string()
}

fn inspect_untracked_stats(root: &Path, rel: &str) -> (u32, bool) {
    let full = root.join(rel);
    let Ok(bytes) = std::fs::read(&full) else {
        return (0, false);
    };
    let check_len = bytes.len().min(8192);
    if bytes[..check_len].contains(&0) {
        return (0, true);
    }
    let lines = bytes.iter().filter(|&&b| b == b'\n').count() as u32
        + u32::from(!bytes.is_empty() && *bytes.last().unwrap() != b'\n');
    (lines, false)
}

fn collect_working_files(root: &Path, head_exists: bool) -> Vec<GitWorkingFile> {
    let Ok(raw_status) = run_git_bytes(root, &["status", "--porcelain=v1", "-z", "-uall"]) else {
        return Vec::new();
    };

    let numstat = if head_exists {
        parse_numstat(&run_git(root, &["diff", "--numstat", "HEAD"]).unwrap_or_default())
    } else {
        let mut combined =
            parse_numstat(&run_git(root, &["diff", "--numstat", "--cached"]).unwrap_or_default());
        for (k, v) in parse_numstat(&run_git(root, &["diff", "--numstat"]).unwrap_or_default()) {
            combined.insert(k, v);
        }
        combined
    };

    let tokens: Vec<String> = raw_status
        .split(|&b| b == 0)
        .filter(|slice| !slice.is_empty())
        .map(|slice| String::from_utf8_lossy(slice).into_owned())
        .collect();

    let mut files = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        let entry = &tokens[i];
        if entry.len() < 4 {
            i += 1;
            continue;
        }
        let bytes = entry.as_bytes();
        let x = bytes[0] as char;
        let y = bytes[1] as char;
        let path = entry[3..].to_string();
        let mut old_path = None;
        if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            if i + 1 < tokens.len() {
                old_path = Some(tokens[i + 1].clone());
                i += 1;
            }
        }
        i += 1;

        let untracked = x == '?' && y == '?';
        let staged = !untracked && x != ' ';
        let status = if untracked {
            "U"
        } else if x == 'R' || y == 'R' {
            "R"
        } else if x == 'D' || y == 'D' {
            "D"
        } else if x == 'A' || y == 'A' {
            "A"
        } else {
            "M"
        };

        let (additions, deletions, binary) = if untracked {
            let (lines, bin) = inspect_untracked_stats(root, &path);
            (lines, 0, bin)
        } else {
            numstat.get(&path).copied().unwrap_or((0, 0, false))
        };

        files.push(GitWorkingFile {
            path,
            old_path,
            status: status.into(),
            staged,
            untracked,
            additions,
            deletions,
            binary,
        });
    }

    files.sort_by(|a, b| a.path.cmp(&b.path));
    files
}

fn assign_lanes(commits: &mut [GitCommitSummary]) {
    let mut active_lanes: Vec<Option<String>> = Vec::new();
    for commit in commits.iter_mut() {
        let lane_idx = if let Some(pos) = active_lanes
            .iter()
            .position(|slot| slot.as_deref() == Some(commit.hash.as_str()))
        {
            pos
        } else if let Some(empty) = active_lanes.iter().position(|slot| slot.is_none()) {
            empty
        } else {
            active_lanes.push(None);
            active_lanes.len() - 1
        };

        commit.lane = lane_idx.min(3) as u32;

        // First parent continues this lane; secondary parents claim free lanes.
        if let Some(first_parent) = commit.parents.first() {
            active_lanes[lane_idx] = Some(first_parent.clone());
        } else {
            active_lanes[lane_idx] = None;
        }
        for parent in commit.parents.iter().skip(1) {
            if active_lanes
                .iter()
                .any(|s| s.as_deref() == Some(parent.as_str()))
            {
                continue;
            }
            if let Some(empty) = active_lanes.iter().position(|slot| slot.is_none()) {
                active_lanes[empty] = Some(parent.clone());
            } else if active_lanes.len() < 4 {
                active_lanes.push(Some(parent.clone()));
            }
        }
        // Deduplicate any other lane pointing to the current commit.
        for (idx, slot) in active_lanes.iter_mut().enumerate() {
            if idx != lane_idx && slot.as_deref() == Some(commit.hash.as_str()) {
                *slot = None;
            }
        }
    }
}

fn collect_commits(root: &Path, limit: usize) -> Vec<GitCommitSummary> {
    let limit_arg = format!("-n{limit}");
    let format = "--format=%H%x1f%h%x1f%s%x1f%an%x1f%ae%x1f%aI%x1f%D%x1f%P%x1e";
    let Ok(raw) = run_git(root, &["log", "--all", "--topo-order", &limit_arg, format]) else {
        return Vec::new();
    };

    let mut commits = Vec::new();
    for rec in raw.split('\x1e') {
        let trimmed = rec.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\x1f').collect();
        if cols.len() < 8 {
            continue;
        }
        let parents = cols[7]
            .split_whitespace()
            .map(String::from)
            .collect::<Vec<_>>();
        commits.push(GitCommitSummary {
            hash: cols[0].to_string(),
            short_hash: cols[1].to_string(),
            message: cols[2].to_string(),
            author: cols[3].to_string(),
            email: cols[4].to_string(),
            date: cols[5].to_string(),
            refs: parse_refs(cols[6]),
            parents,
            lane: 0,
        });
    }
    assign_lanes(&mut commits);
    commits
}

fn collect_branches(root: &Path) -> (Option<String>, u32, u32, Vec<GitBranchInfo>) {
    let current = run_git(root, &["symbolic-ref", "--short", "HEAD"])
        .or_else(|_| run_git(root, &["rev-parse", "--short", "HEAD"]))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut branches = Vec::new();
    let mut head_ahead = 0;
    let mut head_behind = 0;

    if let Ok(raw_local) = run_git(
        root,
        &[
            "for-each-ref",
            "--format=%(HEAD)%09%(refname:short)%09%(upstream:short)%09%(upstream:track)",
            "refs/heads/",
        ],
    ) {
        for line in raw_local.lines() {
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() < 2 {
                continue;
            }
            let is_cur = cols[0].trim() == "*";
            let name = cols[1].trim().to_string();
            let upstream = cols
                .get(2)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(String::from);
            let track = cols.get(3).copied().unwrap_or("");
            let (ahead, behind) = parse_track_counts(track);
            if is_cur {
                head_ahead = ahead;
                head_behind = behind;
            }
            branches.push(GitBranchInfo {
                name,
                kind: "local".into(),
                current: is_cur,
                upstream,
                ahead,
                behind,
            });
        }
    }

    if let Ok(raw_remote) = run_git(
        root,
        &["for-each-ref", "--format=%(refname:short)", "refs/remotes/"],
    ) {
        for line in raw_remote.lines() {
            let name = line.trim();
            if name.is_empty() || name.ends_with("/HEAD") || !name.contains('/') {
                continue;
            }
            branches.push(GitBranchInfo {
                name: name.to_string(),
                kind: "remote".into(),
                current: false,
                upstream: None,
                ahead: 0,
                behind: 0,
            });
        }
    }

    (current, head_ahead, head_behind, branches)
}

fn parse_track_counts(track: &str) -> (u32, u32) {
    let mut ahead = 0;
    let mut behind = 0;
    let trimmed = track.trim().trim_start_matches('[').trim_end_matches(']');
    for part in trimmed.split(',').map(str::trim) {
        if let Some(rest) = part.strip_prefix("ahead ") {
            ahead = rest.parse().unwrap_or(0);
        } else if let Some(rest) = part.strip_prefix("behind ") {
            behind = rest.parse().unwrap_or(0);
        }
    }
    (ahead, behind)
}

fn collect_tags(root: &Path) -> Vec<GitTagInfo> {
    let Ok(raw) = run_git(
        root,
        &[
            "for-each-ref",
            "--sort=-creatordate",
            "--format=%(refname:short)%09%(objectname:short)",
            "refs/tags/",
        ],
    ) else {
        return Vec::new();
    };
    raw.lines()
        .filter_map(|line| {
            let (name, hash) = line.split_once('\t')?;
            Some(GitTagInfo {
                name: name.trim().to_string(),
                commit_hash: hash.trim().to_string(),
            })
        })
        .take(80)
        .collect()
}

pub(crate) fn inspect_snapshot(root: &Path, limit: usize) -> GitSnapshot {
    let root_path = root.to_string_lossy().into_owned();
    let is_repo = run_git(root, &["rev-parse", "--is-inside-work-tree"])
        .map(|s| s.trim() == "true")
        .unwrap_or(false);
    if !is_repo {
        return GitSnapshot {
            is_repo: false,
            root_path,
            current_branch: None,
            ahead: 0,
            behind: 0,
            branches: Vec::new(),
            tags: Vec::new(),
            changes: Vec::new(),
            commits: Vec::new(),
        };
    }

    let head_exists = has_head(root);
    let (current_branch, ahead, behind, branches) = collect_branches(root);
    let tags = collect_tags(root);
    let changes = collect_working_files(root, head_exists);
    let commits = if head_exists {
        collect_commits(root, limit)
    } else {
        Vec::new()
    };

    GitSnapshot {
        is_repo: true,
        root_path,
        current_branch,
        ahead,
        behind,
        branches,
        tags,
        changes,
        commits,
    }
}

fn read_commit_detail(root: &Path, hash: &str) -> Result<GitCommitDetail, String> {
    if hash.is_empty() || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("无效的提交哈希".into());
    }
    let meta_raw = run_git(
        root,
        &[
            "show",
            "--no-patch",
            "--format=%H%x1f%h%x1f%s%x1f%b%x1f%an%x1f%ae%x1f%aI%x1f%D",
            hash,
        ],
    )?;
    let cols: Vec<&str> = meta_raw.split('\x1f').collect();
    if cols.len() < 8 {
        return Err("无法解析提交信息".into());
    }

    let numstat = parse_numstat(
        &run_git(
            root,
            &[
                "diff-tree",
                "--no-commit-id",
                "--numstat",
                "-r",
                "-m",
                "--first-parent",
                "--root",
                hash,
            ],
        )
        .unwrap_or_default(),
    );

    let status_raw = run_git(
        root,
        &[
            "diff-tree",
            "--no-commit-id",
            "--name-status",
            "-r",
            "-m",
            "--first-parent",
            "--root",
            hash,
        ],
    )
    .unwrap_or_default();

    let mut files = Vec::new();
    let mut seen = HashSet::new();
    for line in status_raw.lines() {
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() < 2 {
            continue;
        }
        let code = parts[0].chars().next().unwrap_or('M');
        let (path, old_path, status) = if matches!(code, 'R' | 'C') && parts.len() >= 3 {
            (parts[2].to_string(), Some(parts[1].to_string()), "R")
        } else {
            let st = match code {
                'A' => "A",
                'D' => "D",
                'R' => "R",
                _ => "M",
            };
            (parts[1].to_string(), None, st)
        };
        if !seen.insert(path.clone()) {
            continue;
        }
        let (additions, deletions, binary) = numstat.get(&path).copied().unwrap_or((0, 0, false));
        files.push(GitCommitFileEntry {
            path,
            old_path,
            status: status.into(),
            additions,
            deletions,
            binary,
        });
    }

    let branches = run_git(root, &["branch", "-a", "--contains", hash])
        .unwrap_or_default()
        .lines()
        .map(|l| l.trim().trim_start_matches("* ").trim().to_string())
        .filter(|l| !l.is_empty() && !l.contains(" -> "))
        .map(|l| l.strip_prefix("remotes/").unwrap_or(&l).to_string())
        .collect::<Vec<_>>();

    Ok(GitCommitDetail {
        hash: cols[0].trim().to_string(),
        short_hash: cols[1].trim().to_string(),
        message: cols[2].trim().to_string(),
        body: cols[3].trim().to_string(),
        author: cols[4].trim().to_string(),
        email: cols[5].trim().to_string(),
        date: cols[6].trim().to_string(),
        refs: parse_refs(cols[7].trim()),
        branches,
        files,
    })
}

fn read_diff(
    root: &Path,
    path: &str,
    commit_hash: Option<&str>,
    untracked: bool,
) -> Result<GitFileDiff, String> {
    validate_relative_path(path)?;

    if let Some(hash) = commit_hash {
        if hash.is_empty() || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("无效的提交哈希".into());
        }
        let raw = run_git(
            root,
            &[
                "show",
                "--format=",
                "--patch",
                "--unified=3",
                "-m",
                "--first-parent",
                hash,
                "--",
                path,
            ],
        )?;
        return Ok(finalize_diff(path, raw));
    }

    if untracked {
        let full = root.join(path);
        let bytes = std::fs::read(&full).map_err(|e| format!("无法读取文件：{e}"))?;
        let check_len = bytes.len().min(8192);
        if bytes[..check_len].contains(&0) {
            return Ok(GitFileDiff {
                path: path.to_string(),
                diff: String::new(),
                binary: true,
                truncated: false,
            });
        }
        let truncated = bytes.len() > MAX_DIFF_BYTES;
        let slice = if truncated {
            &bytes[..MAX_DIFF_BYTES]
        } else {
            &bytes[..]
        };
        let text = String::from_utf8_lossy(slice);
        let lines: Vec<&str> = text.lines().collect();
        let mut diff = format!("@@ -0,0 +1,{} @@\n", lines.len().max(1));
        for line in lines {
            diff.push('+');
            diff.push_str(line);
            diff.push('\n');
        }
        return Ok(GitFileDiff {
            path: path.to_string(),
            diff,
            binary: false,
            truncated,
        });
    }

    let raw = if has_head(root) {
        run_git(root, &["diff", "--unified=3", "HEAD", "--", path])?
    } else {
        let cached =
            run_git(root, &["diff", "--unified=3", "--cached", "--", path]).unwrap_or_default();
        if !cached.is_empty() {
            cached
        } else {
            run_git(root, &["diff", "--unified=3", "--", path]).unwrap_or_default()
        }
    };
    Ok(finalize_diff(path, raw))
}

fn finalize_diff(path: &str, raw: String) -> GitFileDiff {
    let binary = raw.contains("Binary files ") && raw.contains(" differ");
    if binary {
        return GitFileDiff {
            path: path.to_string(),
            diff: String::new(),
            binary: true,
            truncated: false,
        };
    }
    if raw.len() > MAX_DIFF_BYTES {
        let mut end = MAX_DIFF_BYTES;
        while end > 0 && !raw.is_char_boundary(end) {
            end -= 1;
        }
        return GitFileDiff {
            path: path.to_string(),
            diff: raw[..end].to_string(),
            binary: false,
            truncated: true,
        };
    }
    GitFileDiff {
        path: path.to_string(),
        diff: raw,
        binary: false,
        truncated: false,
    }
}

fn perform_commit(
    root: &Path,
    paths: &[String],
    message: &str,
    amend: bool,
    push: bool,
) -> Result<GitActionResult, String> {
    let msg = message.trim();
    if msg.is_empty() {
        return Err("请填写提交说明".into());
    }
    if paths.is_empty() && !amend {
        return Err("请至少勾选一个要提交的文件".into());
    }
    for p in paths {
        validate_relative_path(p)?;
    }

    let head_exists = has_head(root);
    if !paths.is_empty() {
        let mut add_args: Vec<&str> = vec!["add", "-A", "--"];
        add_args.extend(paths.iter().map(String::as_str));
        run_git(root, &add_args)?;
    }

    let mut commit_args: Vec<&str> = vec!["commit"];
    if amend {
        commit_args.push("--amend");
    }
    commit_args.push("-m");
    commit_args.push(msg);

    if head_exists && !paths.is_empty() {
        commit_args.push("--only");
        commit_args.push("--");
        commit_args.extend(paths.iter().map(String::as_str));
    }

    run_git(root, &commit_args)?;

    let short = run_git(root, &["rev-parse", "--short", "HEAD"])
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    if push {
        run_git(root, &["push"])?;
    }

    let summary = if push {
        format!("已提交并推送 ({short})")
    } else if amend {
        format!("已修订提交 ({short})")
    } else {
        format!("已提交 {} 个文件 ({short})", paths.len())
    };
    Ok(GitActionResult {
        summary,
        snapshot: inspect_snapshot(root, DEFAULT_LOG_LIMIT),
    })
}

fn perform_discard(root: &Path, path: &str, untracked: bool) -> Result<GitActionResult, String> {
    let rel = validate_relative_path(path)?;
    if untracked {
        let target = root.join(&rel);
        if target.is_dir() {
            std::fs::remove_dir_all(&target).map_err(|e| format!("无法删除未跟踪目录：{e}"))?;
        } else if target.exists() {
            std::fs::remove_file(&target).map_err(|e| format!("无法删除未跟踪文件：{e}"))?;
        }
    } else if has_head(root) && run_git(root, &["cat-file", "-e", &format!("HEAD:{path}")]).is_ok()
    {
        run_git(root, &["checkout", "HEAD", "--", path])?;
    } else {
        // Newly staged file not present in HEAD: unstage and remove from working tree.
        let _ = run_git(root, &["reset", "HEAD", "--", path]);
        let target = root.join(&rel);
        if target.exists() {
            let _ = std::fs::remove_file(&target);
        }
    }

    Ok(GitActionResult {
        summary: format!("已还原 {path}"),
        snapshot: inspect_snapshot(root, DEFAULT_LOG_LIMIT),
    })
}

fn perform_checkout(root: &Path, branch: &str) -> Result<GitActionResult, String> {
    let clean = branch.trim();
    if clean.is_empty() {
        return Err("无效的分支名称".into());
    }
    let (_, _, _, branches) = collect_branches(root);
    if branches
        .iter()
        .any(|b| b.kind == "local" && b.name == clean)
    {
        run_git(root, &["switch", "--", clean])?;
    } else if branches
        .iter()
        .any(|b| b.kind == "remote" && b.name == clean)
    {
        run_git(root, &["checkout", "--track", clean])?;
    } else {
        return Err(format!("未找到分支 {clean}"));
    }
    Ok(GitActionResult {
        summary: format!("已切换到分支 {clean}"),
        snapshot: inspect_snapshot(root, DEFAULT_LOG_LIMIT),
    })
}

fn perform_pull(root: &Path) -> Result<GitActionResult, String> {
    let out = run_git(root, &["pull", "--ff-only"])?;
    let line = out.lines().next().unwrap_or("已同步远程更新").trim();
    Ok(GitActionResult {
        summary: if line.is_empty() {
            "拉取完成".into()
        } else {
            line.to_string()
        },
        snapshot: inspect_snapshot(root, DEFAULT_LOG_LIMIT),
    })
}

fn perform_push(root: &Path) -> Result<GitActionResult, String> {
    run_git(root, &["push"])?;
    Ok(GitActionResult {
        summary: "已推送到远程仓库".into(),
        snapshot: inspect_snapshot(root, DEFAULT_LOG_LIMIT),
    })
}

#[tauri::command]
pub async fn git_snapshot(
    workspace_id: String,
    limit: Option<u32>,
    state: State<'_, DesktopHostState>,
) -> Result<GitSnapshot, String> {
    let root = workspace(&state, &workspace_id)?;
    let lim = limit
        .map(|v| v.clamp(10, 500) as usize)
        .unwrap_or(DEFAULT_LOG_LIMIT);
    tauri::async_runtime::spawn_blocking(move || inspect_snapshot(&root, lim))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_commit_detail(
    workspace_id: String,
    hash: String,
    state: State<'_, DesktopHostState>,
) -> Result<GitCommitDetail, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || read_commit_detail(&root, &hash))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_diff(
    workspace_id: String,
    path: String,
    commit_hash: Option<String>,
    untracked: Option<bool>,
    state: State<'_, DesktopHostState>,
) -> Result<GitFileDiff, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        read_diff(
            &root,
            &path,
            commit_hash.as_deref(),
            untracked.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_commit(
    workspace_id: String,
    paths: Vec<String>,
    message: String,
    amend: bool,
    push: bool,
    state: State<'_, DesktopHostState>,
) -> Result<GitActionResult, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        perform_commit(&root, &paths, &message, amend, push)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_discard_file(
    workspace_id: String,
    path: String,
    untracked: bool,
    state: State<'_, DesktopHostState>,
) -> Result<GitActionResult, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || perform_discard(&root, &path, untracked))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_checkout_branch(
    workspace_id: String,
    branch: String,
    state: State<'_, DesktopHostState>,
) -> Result<GitActionResult, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || perform_checkout(&root, &branch))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_pull(
    workspace_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<GitActionResult, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || perform_pull(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_push(
    workspace_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<GitActionResult, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || perform_push(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_git(root: &Path, args: &[&str]) {
        let mut full = vec![
            "-c",
            "user.name=SoloLab",
            "-c",
            "user.email=test@sololab.local",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.hooksPath=/dev/null",
        ];
        full.extend_from_slice(args);
        run_git(root, &full).unwrap();
    }

    #[test]
    fn snapshot_commit_diff_and_discard_work_end_to_end() {
        let root = std::env::temp_dir().join(format!(
            "solo-git-test-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_micros()
        ));
        std::fs::create_dir(&root).unwrap();
        test_git(&root, &["init", "-b", "main"]);
        std::fs::write(root.join("README.md"), "hello\n").unwrap();
        test_git(&root, &["add", "README.md"]);
        test_git(&root, &["commit", "-m", "chore: init repo"]);
        test_git(&root, &["tag", "v0.1.0"]);
        test_git(&root, &["branch", "feat/demo"]);

        // Modify tracked file and add untracked file
        std::fs::write(root.join("README.md"), "hello\nworld\n").unwrap();
        std::fs::write(root.join("notes.txt"), "draft line\n").unwrap();

        let snap = inspect_snapshot(&root, 50);
        assert!(snap.is_repo);
        assert_eq!(snap.current_branch.as_deref(), Some("main"));
        assert_eq!(snap.commits.len(), 1);
        assert_eq!(snap.tags.len(), 1);
        assert_eq!(snap.changes.len(), 2);

        // Diff for tracked & untracked files
        let tracked_diff = read_diff(&root, "README.md", None, false).unwrap();
        assert!(tracked_diff.diff.contains("+world"));
        let untracked_diff = read_diff(&root, "notes.txt", None, true).unwrap();
        assert!(untracked_diff.diff.contains("+draft line"));

        // Commit ONLY README.md while leaving notes.txt untouched
        let res = perform_commit(
            &root,
            &["README.md".into()],
            "feat: update readme",
            false,
            false,
        )
        .unwrap();
        assert_eq!(res.snapshot.commits.len(), 2);
        assert_eq!(res.snapshot.changes.len(), 1);
        assert_eq!(res.snapshot.changes[0].path, "notes.txt");

        // Inspect commit detail & commit diff
        let head_hash = &res.snapshot.commits[0].hash;
        let detail = read_commit_detail(&root, head_hash).unwrap();
        assert_eq!(detail.files.len(), 1);
        assert_eq!(detail.files[0].path, "README.md");
        let commit_diff = read_diff(&root, "README.md", Some(head_hash), false).unwrap();
        assert!(commit_diff.diff.contains("+world"));

        // Discard untracked file
        let after_discard = perform_discard(&root, "notes.txt", true).unwrap();
        assert!(after_discard.snapshot.changes.is_empty());

        // Checkout branch
        let switched = perform_checkout(&root, "feat/demo").unwrap();
        assert_eq!(
            switched.snapshot.current_branch.as_deref(),
            Some("feat/demo")
        );

        // Path traversal rejected
        assert!(validate_relative_path("../secret").is_err());

        std::fs::remove_dir_all(&root).unwrap();
    }
}
