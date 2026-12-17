use crate::commands::DesktopHostState;
use sololab_protocol::WorkbenchEvent;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{ipc::Response, State};

const LIMIT: u64 = 24 * 1024 * 1024;

// History can be read-only or unregistered in the workspace sidebar.
// Resolve access from the host's session, never from a client-supplied root.
#[derive(Default)]
pub(crate) struct SessionImages(Mutex<HashMap<String, Arc<ImageScope>>>);

struct ImageScope {
    cwd: PathBuf,
    temp_roots: Vec<PathBuf>,
    attachments: HashSet<PathBuf>,
}

impl SessionImages {
    pub(crate) fn register(&self, id: &str, cwd: &str, history: &[WorkbenchEvent]) {
        let attachments = history
            .iter()
            .filter_map(|event| {
                let WorkbenchEvent::UserMessageDelta {
                    image_url: Some(src),
                    ..
                } = event
                else {
                    return None;
                };
                let path = if src.starts_with("file:///") {
                    tauri::Url::parse(src).ok()?.to_file_path().ok()?
                } else if src.starts_with('/') {
                    PathBuf::from(src)
                } else {
                    return None;
                };
                path.canonicalize().ok().filter(|file| file.is_file())
            })
            .collect();
        let scope = ImageScope {
            temp_roots: vec![
                std::env::temp_dir(),
                // macOS sets TMPDIR per user, but CLI tools also write to /tmp.
                #[cfg(target_os = "macos")]
                PathBuf::from("/tmp"),
            ],
            cwd: PathBuf::from(cwd),
            attachments,
        };
        self.0
            .lock()
            .unwrap()
            .insert(id.to_owned(), Arc::new(scope));
    }

    pub(crate) fn remove(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }

    fn get(&self, id: &str) -> Result<Arc<ImageScope>, String> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| "请重新打开会话以加载图片".into())
    }
}

// ICNS contains length-prefixed icon variants. Prefer a 256px PNG for preview.
fn icon_png(bytes: &[u8]) -> Option<&[u8]> {
    let length = u32::from_be_bytes(bytes.get(4..8)?.try_into().ok()?) as usize;
    let mut chunks = bytes.get(8..length)?;
    let mut best = None;
    let mut distance = u32::MAX;
    while !chunks.is_empty() {
        let size = u32::from_be_bytes(chunks.get(4..8)?.try_into().ok()?) as usize;
        let payload = chunks.get(8..size)?;
        if payload.starts_with(b"\x89PNG\r\n\x1a\n") && payload.len() >= 24 {
            let width = u32::from_be_bytes(payload[16..20].try_into().ok()?);
            if width.abs_diff(256) < distance {
                distance = width.abs_diff(256);
                best = Some(payload);
            }
        }
        chunks = &chunks[size..];
    }
    best
}

fn read_raster(path: &Path, scope: &ImageScope) -> Result<Vec<u8>, String> {
    let path = scope.cwd.join(path);
    let file = path.canonicalize().map_err(|_| "图片不存在")?;
    if !scope.attachments.contains(&file)
        && !std::iter::once(&scope.cwd)
            .chain(&scope.temp_roots)
            .filter_map(|root| root.canonicalize().ok())
            .any(|root| file.starts_with(root))
    {
        return Err("图片不在可访问的目录中".into());
    }
    if !file.is_file() {
        return Err("无效的图片文件".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .map_err(|_| "无法打开图片")?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "无法读取图片")?;
    if bytes.len() as u64 > LIMIT {
        return Err("图片超过 24 MB".into());
    }
    if bytes.starts_with(b"icns") {
        return icon_png(&bytes)
            .map(Vec::from)
            .ok_or_else(|| "此图标没有 PNG 预览".into());
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"\xff\xd8\xff")
        || bytes.starts_with(b"GIF87a")
        || bytes.starts_with(b"GIF89a")
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))
        || bytes.get(4..12) == Some(b"ftypavif")
    {
        Ok(bytes)
    } else {
        Err("不支持的图片格式".into())
    }
}

#[tauri::command]
pub async fn read_message_image(
    state: State<'_, DesktopHostState>,
    session_id: String,
    path: String,
) -> Result<Response, String> {
    let scope = state.images.get(&session_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        read_raster(Path::new(&path), &scope).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "macos")]
    #[test]
    fn reads_cli_images_through_both_macos_tmp_paths() {
        let root = Path::new("/tmp").join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let image = root.join("preview.png");
        let png = include_bytes!("../icons/128x128.png");
        fs::write(&image, png).unwrap();
        let images = SessionImages::default();
        images.register("s1", "/workspace", &[]);
        let scope = images.get("s1").unwrap();
        assert_eq!(read_raster(&image, &scope).unwrap(), png);
        assert_eq!(
            read_raster(&image.canonicalize().unwrap(), &scope).unwrap(),
            png
        );
        let link = root.join("link.png");
        std::os::unix::fs::symlink("/etc/hosts", &link).unwrap();
        assert_eq!(
            read_raster(&link, &scope).unwrap_err(),
            "图片不在可访问的目录中"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn replay_only_grants_the_named_external_attachment() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        let icon = root.join("用户 图标.icns");
        let other = root.join("other.icns");
        let png = include_bytes!("../icons/128x128.png");
        let mut data = b"icns".to_vec();
        data.extend_from_slice(&(png.len() as u32 + 16).to_be_bytes());
        data.extend_from_slice(b"ic07");
        data.extend_from_slice(&(png.len() as u32 + 8).to_be_bytes());
        data.extend_from_slice(png);
        fs::write(&icon, &data).unwrap();
        fs::write(&other, &data).unwrap();
        fs::write(project.join("logo.png"), png).unwrap();
        let images = SessionImages::default();
        let history = [WorkbenchEvent::UserMessageDelta {
            session_id: "s1".into(),
            message_id: None,
            text: String::new(),
            image_url: Some(tauri::Url::from_file_path(&icon).unwrap().to_string()),
        }];
        images.register("s1", project.to_str().unwrap(), &history);
        let mut scope = images.get("s1").unwrap();
        images.remove("s1");
        assert!(images.get("s1").is_err());
        // Isolate the fixture from the default system temporary directory grant.
        Arc::get_mut(&mut scope).unwrap().temp_roots.clear();
        assert_eq!(read_raster(&icon, &scope).unwrap(), png);
        assert_eq!(read_raster(Path::new("logo.png"), &scope).unwrap(), png);
        assert!(read_raster(&other, &scope).is_err());
        assert!(icon_png(&data[..12]).is_none());
        assert!(icon_png(b"icns\0\0\0\x10ic07\0\0\0\0").is_none());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn limits_images_to_canonical_roots_and_checks_content() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        let image = project.join("输出.png");
        let bytes = b"\x89PNG\r\n\x1a\n";
        fs::write(&image, bytes).unwrap();
        let scope = ImageScope {
            temp_roots: Vec::new(),
            cwd: project.clone(),
            attachments: HashSet::new(),
        };
        assert_eq!(read_raster(&image, &scope).unwrap(), bytes);
        fs::write(&image, "not an image").unwrap();
        assert!(read_raster(&image, &scope).is_err());
        fs::write(root.join("outside.png"), bytes).unwrap();
        assert!(read_raster(&project.join("../outside.png"), &scope).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("outside.png"), project.join("link.png")).unwrap();
            assert!(read_raster(&project.join("link.png"), &scope).is_err());
        }
        fs::remove_dir_all(root).unwrap();
    }
}
