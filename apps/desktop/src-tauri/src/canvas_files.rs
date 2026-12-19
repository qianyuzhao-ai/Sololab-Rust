//! The live library belongs to SoloLab. Only the one-time importer reads old
//! project files, and the webview can never supply a filesystem path.
use crate::commands::DesktopHostState;
use serde::Serialize;
use serde_json::Value;
use sololab_storage::canvas::{CanvasStore, Change, Collection, Library, Snapshot};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tauri::State;

#[derive(Serialize)]
pub struct OpenLibrary {
    snapshot: Option<Snapshot>,
    legacy: Vec<LegacySource>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LegacySource {
    // Only used to deduplicate the old on-disk and WebView versions.
    source_id: String,
    data: Option<Collection>,
    error: Option<String>,
}

fn legacy_directory(parent: &Path, name: &str) -> Result<Option<PathBuf>, String> {
    let path = parent.join(name);
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_dir() => Ok(Some(path)),
        Ok(_) => Err(format!("旧版画布目录 {name} 无效")),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn legacy_file(path: &Path) -> Result<String, String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("无法导入非普通文件".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

fn check_id<'a>(id: &'a str, seen: &mut BTreeSet<String>) -> Result<&'a str, String> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        || !seen.insert(id.to_ascii_lowercase())
    {
        return Err("旧版画布 ID 无效或重复".into());
    }
    Ok(id)
}

fn legacy_collection(root: &Path) -> Result<Option<Collection>, String> {
    let Some(parent) = legacy_directory(root, ".sololab")? else {
        return Ok(None);
    };
    let Some(dir) = legacy_directory(&parent, "canvas")? else {
        return Ok(None);
    };
    if fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .next()
        .is_none()
    {
        return Ok(None);
    }
    let library: Library =
        serde_json::from_str(&legacy_file(&dir.join("index.json"))?).map_err(|e| e.to_string())?;
    let mut boards = BTreeMap::new();
    let mut board_ids = BTreeSet::new();
    for board in &library.boards {
        let id = check_id(&board.id, &mut board_ids)?;
        let folder = legacy_directory(&dir, id)?.ok_or("缺少旧版画布目录")?;
        let mut doc: Value = serde_json::from_str(&legacy_file(&folder.join("canvas.json"))?)
            .map_err(|e| e.to_string())?;
        let files = legacy_directory(&folder, "frames")?;
        let mut frame_ids = BTreeSet::new();
        for frame in doc["frames"].as_array_mut().ok_or("旧版画布格式错误")? {
            let key = check_id(frame["id"].as_str().ok_or("缺少画板 ID")?, &mut frame_ids)?;
            if frame.get("react").is_none() {
                let file = files
                    .as_ref()
                    .ok_or("缺少旧版画板目录")?
                    .join(format!("{key}.html"));
                frame["html"] = Value::String(legacy_file(&file)?);
                // Imported project files can have been changed by a repository
                // checkout. Viewing the personal list must never run their JS.
                frame["previewScripts"] = Value::Bool(false);
            }
        }
        boards.insert(id.to_string(), doc);
    }
    let data = Collection { library, boards };
    data.validate().map_err(|e| e.to_string())?;
    Ok(Some(data))
}

fn open(app_data: &Path, old_sources: Vec<(String, PathBuf)>) -> Result<OpenLibrary, String> {
    let snapshot = CanvasStore::open(app_data)
        .and_then(|mut store| store.load())
        .map_err(|e| e.to_string())?;
    let mut legacy = Vec::new();
    if snapshot.is_none() {
        for (source_id, root) in old_sources {
            let (data, error) = match legacy_collection(&root) {
                Ok(None) => continue,
                Ok(data) => (data, None),
                Err(error) => {
                    let path = root.join(".sololab/canvas");
                    (None, Some(format!("{} 读取失败。{error}", path.display())))
                }
            };
            legacy.push(LegacySource {
                source_id,
                data,
                error,
            });
        }
    }
    Ok(OpenLibrary { snapshot, legacy })
}

#[tauri::command]
pub async fn load_canvas_library(
    state: State<'_, DesktopHostState>,
) -> Result<OpenLibrary, String> {
    let (app_data, sources) = {
        let store = state.store.lock().map_err(|_| "无法打开画布库")?;
        let sources = store
            .list_workspaces()
            .into_iter()
            .map(|item| (item.id, PathBuf::from(item.root_path)))
            .collect();
        (store.root_dir().to_path_buf(), sources)
    };
    tauri::async_runtime::spawn_blocking(move || open(&app_data, sources))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_canvas_library(
    expected: Option<String>,
    change: Change,
    state: State<'_, DesktopHostState>,
) -> Result<String, String> {
    let app_data = state
        .store
        .lock()
        .map_err(|_| "无法保存画布库")?
        .root_dir()
        .to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        CanvasStore::open(&app_data)
            .and_then(|mut store| store.save(expected.as_deref(), change))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use uuid::Uuid;

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn legacy(&self) -> PathBuf {
            let dir = self.0.join(".sololab/canvas");
            fs::create_dir_all(dir.join("main/frames")).unwrap();
            fs::write(dir.join("index.json"), json!({
                "version":1,"active":"main","boards":[{"id":"main","name":"旧画布","tokens":{"--brand":"red"}}]
            }).to_string()).unwrap();
            fs::write(
                dir.join("main/canvas.json"),
                json!({
                    "version":1, "frames":[{"id":"one","name":"页面","previewScripts":true},
                        {"id":"archived","html":"","react":{"bundle":0}}],
                    "drawings":[{"id":"pen","kind":"pen","points":[[0,0],[1,1]]}],
                    "bundles":[{"js":"legacy"}]
                })
                .to_string(),
            )
            .unwrap();
            fs::write(dir.join("main/frames/one.html"), "<p>首页</p>").unwrap();
            dir
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn imports_project_once_and_never_writes_back_or_follows_project_changes() {
        let app = Scratch::new();
        let old = Scratch::new();
        let empty = Scratch::new();
        let dir = old.legacy();
        let source = dir.join("main/frames/one.html");
        let meta = fs::read(dir.join("main/canvas.json")).unwrap();
        let projects = vec![
            ("old".into(), old.0.clone()),
            ("empty".into(), empty.0.clone()),
        ];
        let mut opened = open(&app.0, projects.clone()).unwrap();
        assert!(opened.snapshot.is_none());
        assert_eq!(opened.legacy.len(), 1);
        let data = opened.legacy.pop().unwrap().data.unwrap();
        let mut board = data.boards["main"].clone();
        assert_eq!(board["frames"][0]["html"], "<p>首页</p>");
        assert_eq!(board["frames"][0]["previewScripts"], false);
        assert_eq!(board["frames"][1]["react"]["bundle"], 0);
        assert_eq!(board["bundles"][0]["js"], "legacy");
        assert_eq!(board["drawings"][0]["points"][1], json!([1, 1]));
        let mut store = CanvasStore::open(&app.0).unwrap();
        let rev = store.save(None, Change::Initialize { data }).unwrap();
        board["frames"][0]["html"] = json!("个人笔记");
        store
            .save(
                Some(&rev),
                Change::Scene {
                    id: "main".into(),
                    board: board.clone(),
                },
            )
            .unwrap();
        assert_eq!(fs::read_to_string(&source).unwrap(), "<p>首页</p>");
        assert_eq!(fs::read(dir.join("main/canvas.json")).unwrap(), meta);
        assert!(!empty.0.join(".sololab").exists());
        fs::remove_dir_all(&dir).unwrap();
        empty.legacy();
        let reopened = open(&app.0, projects).unwrap();
        assert!(reopened.legacy.is_empty());
        assert_eq!(reopened.snapshot.unwrap().data.boards["main"], board);
    }

    #[test]
    fn invalid_import_does_not_mask_good_sources_or_write_partial_data() {
        let app = Scratch::new();
        let old = Scratch::new();
        let good = Scratch::new();
        let dir = old.legacy();
        good.legacy();
        fs::write(
            dir.join("main/canvas.json"),
            r#"{"version":1,"frames":[{"id":"../../file"}]}"#,
        )
        .unwrap();
        let opened = open(
            &app.0,
            vec![("bad".into(), old.0.clone()), ("ok".into(), good.0.clone())],
        )
        .unwrap();
        assert_eq!(opened.legacy.len(), 2);
        assert!(opened.legacy[0].error.is_some());
        assert!(opened.legacy[1].data.is_some());
        assert!(CanvasStore::open(&app.0).unwrap().load().unwrap().is_none());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_in_legacy_directories_and_html_sources() {
        use std::os::unix::fs::symlink;
        let old = Scratch::new();
        let other = Scratch::new();
        symlink(&other.0, old.0.join(".sololab")).unwrap();
        assert!(legacy_collection(&old.0).is_err());
        fs::remove_file(old.0.join(".sololab")).unwrap();
        let file = old.legacy().join("main/frames/one.html");
        fs::remove_file(&file).unwrap();
        symlink(other.0.join("missing"), file).unwrap();
        assert!(legacy_collection(&old.0).is_err());
    }
}
