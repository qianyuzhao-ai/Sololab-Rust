// The webview supplies documents, never filesystem paths.
use crate::{commands::DesktopHostState, project_context::workspace};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::State;
use uuid::Uuid;

static IO: Mutex<()> = Mutex::new(());
type Files = BTreeMap<PathBuf, String>;

#[derive(Deserialize, Serialize, Debug, PartialEq)]
pub struct Project {
    library: Value,
    boards: BTreeMap<String, Value>,
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: Option<String>,
    project: Option<Project>,
}

fn id(item: &Value) -> Result<&str, String> {
    item["id"]
        .as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 128
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        })
        .ok_or_else(|| "无效的画布或画板 ID".into())
}

fn entries<'a>(doc: &'a Value, key: &str) -> Result<&'a [Value], String> {
    if doc["version"] != 1 {
        return Err("不支持的画布文件版本".into());
    }
    let items = doc[key].as_array().ok_or("画布文件格式错误")?;
    let mut seen = BTreeSet::new();
    for item in items {
        if !seen.insert(id(item)?.to_ascii_lowercase()) {
            return Err("重复的画布或画板 ID".into());
        }
    }
    Ok(items)
}

// Check every directory, including .sololab, before descending into it.
fn directory(parent: &Path, name: &str, create: bool) -> Result<Option<PathBuf>, String> {
    let path = parent.join(name);
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_dir() => {}
        Ok(_) => return Err(format!("{} 不是安全的目录", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            if !create {
                return Ok(None);
            }
            fs::create_dir(&path).map_err(|e| e.to_string())?;
        }
        Err(e) => return Err(e.to_string()),
    }
    Ok(Some(path))
}

fn canvas_dir(root: &Path, create: bool) -> Result<Option<PathBuf>, String> {
    let Some(parent) = directory(root, ".sololab", create)? else {
        return Ok(None);
    };
    directory(&parent, "canvas", create)
}

fn read(path: &Path) -> Result<Option<String>, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() => fs::read_to_string(path)
            .map(Some)
            .map_err(|e| e.to_string()),
        Ok(_) => Err(format!("拒绝访问非普通文件 {}", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn required(path: &Path) -> Result<String, String> {
    read(path)?.ok_or_else(|| format!("缺少画布文件 {}", path.display()))
}

// Preserve legacy non-HTML records as opaque metadata. They have no source file.
fn is_html(frame: &Value) -> bool {
    frame.get("react").is_none()
}

fn load(root: &Path) -> Result<Option<Project>, String> {
    let Some(dir) = canvas_dir(root, false)? else {
        return Ok(None);
    };
    let Some(index) = read(&dir.join("index.json"))? else {
        if fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .next()
            .is_some()
        {
            return Err("画布目录非空但缺少 index.json，已停止自动迁移".into());
        }
        return Ok(None);
    };
    let library: Value = serde_json::from_str(&index).map_err(|e| e.to_string())?;
    let mut boards = BTreeMap::new();
    for board in entries(&library, "boards")? {
        let key = id(board)?;
        let folder = directory(&dir, key, false)?.ok_or("缺少画布目录")?;
        let mut doc: Value = serde_json::from_str(&required(&folder.join("canvas.json"))?)
            .map_err(|e| e.to_string())?;
        entries(&doc, "frames")?;
        let frames = directory(&folder, "frames", false)?;
        for frame in doc["frames"].as_array_mut().unwrap() {
            if is_html(frame) {
                let path = frames
                    .as_ref()
                    .ok_or("缺少画板目录")?
                    .join(format!("{}.html", id(frame)?));
                frame["html"] = Value::String(required(&path)?);
            }
        }
        boards.insert(key.to_owned(), doc);
    }
    Ok(Some(Project { library, boards }))
}

fn revision(project: &Project) -> String {
    // Restoring HTML from separate files can change JSON insertion order.
    let mut value = serde_json::to_value(project).unwrap();
    value.sort_all_objects();
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(serde_json::to_vec(&value).unwrap()) {
        write!(&mut hex, "{byte:02x}").unwrap();
    }
    hex
}

fn files(dir: &Path, project: &Project) -> Result<Files, String> {
    let mut out = Files::new();
    let boards = entries(&project.library, "boards")?;
    if boards.len() != project.boards.len()
        || !project
            .boards
            .contains_key(project.library["active"].as_str().ok_or("缺少当前画布")?)
    {
        return Err("画布目录与内容不一致".into());
    }
    for board in boards {
        let key = id(board)?;
        let mut doc = project.boards.get(key).ok_or("缺少画布数据")?.clone();
        entries(&doc, "frames")?;
        let folder = directory(dir, key, true)?.unwrap();
        let frames = directory(&folder, "frames", true)?.unwrap();
        directory(&folder, "assets", true)?;
        for frame in doc["frames"].as_array_mut().unwrap() {
            if is_html(frame) {
                let file = frames.join(format!("{}.html", id(frame)?));
                let Some(Value::String(html)) = frame.as_object_mut().unwrap().remove("html")
                else {
                    return Err("缺少画板 HTML".into());
                };
                out.insert(file, html);
            }
        }
        out.insert(
            folder.join("canvas.json"),
            serde_json::to_string_pretty(&doc).unwrap() + "\n",
        );
    }
    out.insert(
        dir.join("index.json"),
        serde_json::to_string_pretty(&project.library).unwrap() + "\n",
    );
    Ok(out)
}

fn replace(path: &Path, text: &str) -> Result<(), String> {
    let temp = path.with_file_name(format!(".{}.tmp", Uuid::new_v4()));
    let mut file = fs::File::create_new(&temp).map_err(|e| e.to_string())?;
    let result = file
        .write_all(text.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    result.and_then(|_| fs::rename(&temp, path)).map_err(|e| {
        let _ = fs::remove_file(temp);
        e.to_string()
    })
}

fn save(root: &Path, expected: Option<String>, project: Project) -> Result<String, String> {
    let current = load(root)?;
    if current.as_ref().map(revision) != expected {
        return Err("项目画布已在其他位置更改，请重新加载后重试".into());
    }
    let Some(current) = current else {
        // Publish a new canvas (including an imported library) in one rename.
        let parent = directory(root, ".sololab", true)?.unwrap();
        let staging = directory(&parent, &format!(".canvas-{}", Uuid::new_v4()), true)?.unwrap();
        let result = (|| {
            for (path, text) in files(&staging, &project)? {
                replace(&path, &text)?;
            }
            fs::rename(&staging, parent.join("canvas")).map_err(|e| e.to_string())
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(&staging);
        }
        result?;
        return Ok(revision(&project));
    };
    let dir = canvas_dir(root, false)?.ok_or("缺少画布目录")?;
    let next = files(&dir, &project)?;
    let old = files(&dir, &current)?;
    let mut changes = Vec::new();
    for (path, text) in &next {
        if old.get(path) == Some(text) {
            continue;
        }
        let before = read(path)?;
        if before.is_some() && !old.contains_key(path) {
            return Err(format!("画布文件已存在，拒绝覆盖 {}", path.display()));
        }
        changes.push((path, before, text));
    }
    // Publish the referenced sources first, then the board metadata, then the index.
    changes.sort_by_key(|(p, _, _)| std::cmp::Reverse(p.components().count()));
    for (i, (path, _, text)) in changes.iter().enumerate() {
        if let Err(error) = replace(path, text) {
            for (file, before, _) in changes[..i].iter().rev() {
                if let Some(original) = before {
                    replace(file, original)?;
                } else {
                    fs::remove_file(file).map_err(|e| e.to_string())?;
                }
            }
            return Err(error);
        }
    }
    for path in old.keys().filter(|p| !next.contains_key(*p)) {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(revision(&project))
}

#[tauri::command]
pub async fn load_project_canvas(
    workspace_id: String,
    state: State<'_, DesktopHostState>,
) -> Result<Snapshot, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = IO.lock().map_err(|_| "画布存储不可用")?;
        let project = load(&root.canonicalize().map_err(|e| e.to_string())?)?;
        Ok(Snapshot {
            revision: project.as_ref().map(revision),
            project,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_project_canvas(
    workspace_id: String,
    expected: Option<String>,
    project: Project,
    state: State<'_, DesktopHostState>,
) -> Result<String, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = IO.lock().map_err(|_| "画布存储不可用")?;
        save(
            &root.canonicalize().map_err(|e| e.to_string())?,
            expected,
            project,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn project() -> Project {
        serde_json::from_value(json!({
            "library": {"version":1,"active":"main","boards":[
                {"id":"main","name":"首页","tokens":{"--brand":"red"}},
                {"id":"second","name":"详情","tokens":{}}
            ]},
            "boards":{
                "main":{"version":1,"frames":[{"html":"<p>首页</p>","id":"one","x":1,"name":"A/B"}],"bundles":[]},
                "second":{"version":1,"frames":[{"id":"two","html":"","react":{"bundle":0}}],"bundles":[{"js":"code"}]}
            }
        })).unwrap()
    }

    #[test]
    fn saves_separate_html_sources_and_preserves_legacy_metadata() {
        let root = Scratch::new();
        assert!(load(&root.0).unwrap().is_none());
        let first = save(&root.0, None, project()).unwrap();
        let dir = root.0.join(".sololab/canvas/main");
        assert!(dir.join("assets").is_dir());
        assert_eq!(
            required(&dir.join("frames/one.html")).unwrap(),
            "<p>首页</p>"
        );
        assert!(!required(&dir.join("canvas.json")).unwrap().contains("<p>"));
        let mut next = load(&root.0).unwrap().unwrap();
        assert_eq!(next, project());
        assert_eq!(first, revision(&next));
        next.boards.get_mut("main").unwrap()["frames"][0]["html"] = json!("new");
        let second = save(&root.0, Some(first.clone()), next).unwrap();
        assert_ne!(first, second);
        assert!(save(&root.0, Some(first), project()).is_err());
        assert_eq!(required(&dir.join("frames/one.html")).unwrap(), "new");
    }

    #[test]
    fn drawing_edits_round_trip_without_creating_or_replacing_html_sources() {
        let root = Scratch::new();
        let mut scene = project();
        let mut rev = save(&root.0, None, project()).unwrap();
        let dir = root.0.join(".sololab/canvas/main");
        let points: Vec<_> = (0..256)
            .map(|i| json!([i as f64 / 0.73, i as f64 / 1.21]))
            .collect();
        scene.boards.get_mut("main").unwrap()["drawings"] = json!([{
            "kind":"pen", "id":"stroke", "color":"ink", "size":"m",
            "x":-3.25, "y":90.5, "width":350, "height":211, "points":points
        }]);
        // Mirror the webview's JSON boundary before the first filesystem write.
        let scene: Project = serde_json::from_str(&serde_json::to_string(&scene).unwrap()).unwrap();
        rev = save(&root.0, Some(rev), scene).unwrap();
        let mut restored = load(&root.0).unwrap().unwrap();
        assert_eq!(rev, revision(&restored));
        assert_eq!(restored.boards["main"]["drawings"][0]["id"], "stroke");
        assert!(!dir.join("frames/stroke.html").exists());
        assert_eq!(
            required(&dir.join("frames/one.html")).unwrap(),
            "<p>首页</p>"
        );
        restored.boards.get_mut("main").unwrap()["frames"] = json!([]);
        save(&root.0, Some(rev), restored).unwrap();
        let only_sketch = load(&root.0).unwrap().unwrap();
        assert!(only_sketch.boards["main"]["frames"]
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(only_sketch.boards["main"]["drawings"][0]["x"], -3.25);
    }

    #[test]
    fn external_edits_and_missing_files_are_never_overwritten() {
        let root = Scratch::new();
        let rev = save(&root.0, None, project()).unwrap();
        let file = root.0.join(".sololab/canvas/main/frames/one.html");
        fs::write(&file, "external").unwrap();
        assert!(save(&root.0, Some(rev), project()).is_err());
        assert_eq!(
            load(&root.0).unwrap().unwrap().boards["main"]["frames"][0]["html"],
            "external"
        );
        fs::remove_file(&file).unwrap();
        assert!(load(&root.0).is_err());
        assert!(save(&root.0, None, project()).is_err());
        assert!(!file.exists());
    }

    #[test]
    fn invalid_paths_fail_before_publishing_an_import() {
        let root = Scratch::new();
        let mut bad = project();
        bad.boards.get_mut("main").unwrap()["frames"][0]["id"] = json!("../../other");
        assert!(save(&root.0, None, bad).is_err());
        assert!(load(&root.0).unwrap().is_none());
        save(&root.0, None, project()).unwrap();
    }

    #[test]
    fn deletes_only_managed_sources() {
        let root = Scratch::new();
        let rev = save(&root.0, None, project()).unwrap();
        let dir = root.0.join(".sololab/canvas/main");
        fs::write(dir.join("assets/keep.txt"), "keep").unwrap();
        let mut next = project();
        next.boards.get_mut("main").unwrap()["frames"] = json!([]);
        save(&root.0, Some(rev), next).unwrap();
        assert!(!dir.join("frames/one.html").exists());
        assert_eq!(required(&dir.join("assets/keep.txt")).unwrap(), "keep");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_in_project_and_frame_paths() {
        use std::os::unix::fs::symlink;
        let root = Scratch::new();
        let other = Scratch::new();
        symlink(&other.0, root.0.join(".sololab")).unwrap();
        assert!(save(&root.0, None, project()).is_err());
        assert!(!other.0.join("canvas").exists());
        fs::remove_file(root.0.join(".sololab")).unwrap();
        save(&root.0, None, project()).unwrap();
        let file = root.0.join(".sololab/canvas/main/frames/one.html");
        fs::remove_file(&file).unwrap();
        symlink(other.0.join("missing"), file).unwrap();
        assert!(load(&root.0).is_err());
    }
}
