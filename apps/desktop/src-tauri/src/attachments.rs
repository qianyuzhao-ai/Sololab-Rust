use crate::commands::DesktopHostState;
use serde::{Deserialize, Serialize};
use sololab_protocol::PromptContentBlock;
use sololab_storage::LocalStore;
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    State,
};

pub const MAX_INLINE_IMAGE_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_INLINE_TEXT_BYTES: u64 = 512 * 1024;
const MAX_PREVIEW_IMAGE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_STAGED_ATTACHMENT_BYTES: usize = 256 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_MESSAGE: usize = 8;

/// Allowlist of canonicalized paths explicitly attached by the user in this app session.
#[derive(Default)]
pub(crate) struct AttachmentRegistry(Mutex<HashSet<PathBuf>>);

impl AttachmentRegistry {
    pub(crate) fn allow(&self, path: &Path) {
        if let Ok(canonical) = path.canonicalize() {
            if canonical.is_file() {
                if let Ok(mut guard) = self.0.lock() {
                    guard.insert(canonical);
                }
            }
        }
    }

    pub(crate) fn contains(&self, canonical: &Path) -> bool {
        self.0
            .lock()
            .map(|guard| guard.contains(canonical))
            .unwrap_or(false)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedAttachment {
    pub name: String,
    pub size: u64,
    pub path: String,
    pub is_image: bool,
    pub content: PromptContentBlock,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickAttachmentsResponse {
    pub attachments: Vec<PreparedAttachment>,
    pub issues: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteboardFileDescriptor {
    pub name: String,
    pub size: u64,
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn format_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        return format!("{bytes} B");
    }
    if bytes < 1024 * 1024 {
        let kb = bytes as f64 / 1024.0;
        return if kb < 10.0 {
            format!("{} KB", trim_trailing_zero(format!("{kb:.1}")))
        } else {
            format!("{} KB", kb.round() as u64)
        };
    }
    if bytes < 1024 * 1024 * 1024 {
        let mb = bytes as f64 / (1024.0 * 1024.0);
        return format!("{} MB", trim_trailing_zero(format!("{mb:.1}")));
    }
    let gb = bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    format!("{} GB", trim_trailing_zeros(format!("{gb:.2}")))
}

fn trim_trailing_zero(value: String) -> String {
    value.strip_suffix(".0").unwrap_or(&value).to_owned()
}

fn trim_trailing_zeros(value: String) -> String {
    value.trim_end_matches('0').trim_end_matches('.').to_owned()
}

fn inline_image_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn is_previewable_image(path: &Path) -> bool {
    if inline_image_mime(path).is_some() {
        return true;
    }
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("avif")
    )
}

fn format_path_reference(name: &str, path: &str, size: u64, is_image: bool) -> String {
    let formatted_size = format_bytes(size);
    if is_image {
        format!(
            "图片附件 {name}（大小 {formatted_size}，超出 4 MB 内联限制，未直接附加图片数据；请按路径自行读取）：{path}"
        )
    } else {
        format!(
            "附件 {name}（大小 {formatted_size}，超出 512 KB 内联限制，未直接附加内容；请按路径自行读取）：{path}"
        )
    }
}

fn prepare_path_attachment(
    path: &Path,
    registry: &AttachmentRegistry,
) -> Result<PreparedAttachment, String> {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_owned)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "无法识别附件文件名".to_string())?;

    let meta = fs::metadata(path).map_err(|_| format!("无法读取 {name}"))?;
    if !meta.is_file() {
        return Err(format!("{name} 不是普通文件，暂不支持直接添加文件夹"));
    }

    let size = meta.len();
    let display_path = path.to_string_lossy().into_owned();
    let inline_mime = inline_image_mime(path);
    let previewable_image = inline_mime.is_some() || is_previewable_image(path);

    if let Some(mime_type) = inline_mime {
        if size > MAX_INLINE_IMAGE_BYTES {
            registry.allow(path);
            return Ok(PreparedAttachment {
                name: name.clone(),
                size,
                path: display_path.clone(),
                is_image: true,
                content: PromptContentBlock::Text {
                    text: format_path_reference(&name, &display_path, size, true),
                },
            });
        }
        let bytes = fs::read(path).map_err(|_| format!("读取图片 {name} 失败"))?;
        if bytes.is_empty() {
            return Err(format!("{name} 为空或不支持该格式"));
        }
        return Ok(PreparedAttachment {
            name,
            size,
            path: display_path,
            is_image: true,
            content: PromptContentBlock::Image {
                data: encode_base64(&bytes),
                mime_type: mime_type.to_owned(),
            },
        });
    }

    if size > MAX_INLINE_TEXT_BYTES {
        if previewable_image {
            registry.allow(path);
        }
        return Ok(PreparedAttachment {
            name: name.clone(),
            size,
            path: display_path.clone(),
            is_image: previewable_image,
            content: PromptContentBlock::Text {
                text: format_path_reference(&name, &display_path, size, previewable_image),
            },
        });
    }

    let bytes = fs::read(path).map_err(|_| format!("读取文件 {name} 失败"))?;
    let text = String::from_utf8(bytes).map_err(|_| format!("{name} 不是可读取的 UTF-8 文件"))?;
    if text.contains('\0') || text.trim().is_empty() {
        return Err(format!("{name} 为空或不支持该格式"));
    }
    Ok(PreparedAttachment {
        name: name.clone(),
        size,
        path: display_path,
        is_image: false,
        content: PromptContentBlock::Text {
            text: format!("附件 {name}\n{text}"),
        },
    })
}

fn match_paths_to_descriptors(
    candidates: &[PathBuf],
    descriptors: &[PasteboardFileDescriptor],
) -> Vec<Option<PathBuf>> {
    let mut used = vec![false; candidates.len()];
    let mut results = Vec::with_capacity(descriptors.len());
    for desc in descriptors {
        let mut matched = None;
        for (idx, candidate) in candidates.iter().enumerate() {
            if used[idx] {
                continue;
            }
            let Some(file_name) = candidate.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if file_name != desc.name {
                continue;
            }
            let Ok(meta) = fs::metadata(candidate) else {
                continue;
            };
            if meta.is_file() && meta.len() == desc.size {
                used[idx] = true;
                matched = Some(candidate.clone());
                break;
            }
        }
        results.push(matched);
    }
    results
}

fn sanitize_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | '\0'))
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "attachment".to_owned()
    } else {
        cleaned
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn stage_bytes_in_dir(base_dir: &Path, raw_name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    if bytes.len() > MAX_STAGED_ATTACHMENT_BYTES {
        return Err(
            "剪贴板或拖拽文件超过 256 MB 暂存上限，请通过文件选择器直接引用本地路径".into(),
        );
    }
    let dir = base_dir
        .join("attachments")
        .join(uuid::Uuid::new_v4().to_string());
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建附件暂存目录: {e}"))?;
    let file_path = dir.join(sanitize_filename(raw_name));
    fs::write(&file_path, bytes).map_err(|e| format!("无法写入暂存附件: {e}"))?;
    Ok(file_path)
}

fn read_allowed_raster(path: &Path, registry: &AttachmentRegistry) -> Result<Vec<u8>, String> {
    let canonical = path.canonicalize().map_err(|_| "图片不存在")?;
    if !registry.contains(&canonical) {
        return Err("图片不在允许预览的附件列表中".into());
    }
    if !canonical.is_file() {
        return Err("无效的图片文件".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(canonical)
        .map_err(|_| "无法打开图片")?
        .take(MAX_PREVIEW_IMAGE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "无法读取图片")?;
    if bytes.len() as u64 > MAX_PREVIEW_IMAGE_BYTES {
        return Err("图片超过 64 MB 预览上限".into());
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

#[cfg(target_os = "macos")]
fn pick_paths_native(window: &tauri::Window) -> Result<Option<Vec<PathBuf>>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
            use objc2_foundation::MainThreadMarker;
            let picked = MainThreadMarker::new().and_then(|mtm| {
                let panel = NSOpenPanel::openPanel(mtm);
                panel.setCanChooseFiles(true);
                panel.setCanChooseDirectories(false);
                panel.setAllowsMultipleSelection(true);
                if panel.runModal() == NSModalResponseOK {
                    let urls = panel.URLs();
                    let mut paths = Vec::with_capacity(urls.len());
                    for url in urls.iter() {
                        if let Some(path) = url.to_file_path() {
                            paths.push(path);
                        }
                    }
                    Some(paths)
                } else {
                    None
                }
            });
            let _ = tx.send(picked);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|_| "文件选择已取消".to_string())
}

#[cfg(not(target_os = "macos"))]
fn pick_paths_native(_window: &tauri::Window) -> Result<Option<Vec<PathBuf>>, String> {
    Ok(None)
}

#[cfg(target_os = "macos")]
fn read_pasteboard_file_urls(window: &tauri::Window, source: &str) -> Result<Vec<PathBuf>, String> {
    let use_drag = source == "drag";
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            use objc2::ClassType;
            use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag};
            use objc2_foundation::{NSArray, NSURL};

            let mut paths = Vec::new();
            unsafe {
                let pb = if use_drag {
                    NSPasteboard::pasteboardWithName(NSPasteboardNameDrag)
                } else {
                    NSPasteboard::generalPasteboard()
                };
                let url_classes = NSArray::from_slice(&[NSURL::class()]);
                if let Some(items) = pb.readObjectsForClasses_options(&url_classes, None) {
                    for item in items.iter() {
                        if let Some(url) = item.downcast_ref::<NSURL>() {
                            if !url.isFileURL() {
                                continue;
                            }
                            if let Some(path) = url
                                .filePathURL()
                                .and_then(|resolved| resolved.to_file_path())
                                .or_else(|| url.to_file_path())
                            {
                                paths.push(path);
                            }
                        }
                    }
                }
            }
            let _ = tx.send(paths);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|_| "读取系统剪贴板失败".to_string())
}

#[cfg(not(target_os = "macos"))]
fn read_pasteboard_file_urls(
    _window: &tauri::Window,
    _source: &str,
) -> Result<Vec<PathBuf>, String> {
    Ok(Vec::new())
}

#[tauri::command]
pub async fn pick_attachment_files(
    window: tauri::Window,
    max_count: Option<usize>,
    state: State<'_, DesktopHostState>,
) -> Result<Option<PickAttachmentsResponse>, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let Some(paths) = pick_paths_native(&window)? else {
        return Ok(None);
    };
    if paths.is_empty() {
        return Ok(None);
    }
    let limit = max_count.unwrap_or(MAX_ATTACHMENTS_PER_MESSAGE);
    if paths.len() > limit {
        return Ok(Some(PickAttachmentsResponse {
            attachments: Vec::new(),
            issues: vec![format!("每条消息最多 {MAX_ATTACHMENTS_PER_MESSAGE} 个附件")],
        }));
    }

    let registry = std::sync::Arc::clone(&state.attachments);
    let response = tauri::async_runtime::spawn_blocking(move || {
        let mut attachments = Vec::with_capacity(paths.len());
        let mut issues = Vec::new();
        for path in paths {
            match prepare_path_attachment(&path, &registry) {
                Ok(item) => attachments.push(item),
                Err(err) => issues.push(err),
            }
        }
        PickAttachmentsResponse {
            attachments,
            issues,
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(Some(response))
}

#[tauri::command]
pub async fn resolve_pasteboard_file_paths(
    window: tauri::Window,
    source: String,
    files: Vec<PasteboardFileDescriptor>,
    state: State<'_, DesktopHostState>,
) -> Result<Vec<Option<String>>, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let candidates = read_pasteboard_file_urls(&window, &source)?;
    let registry = std::sync::Arc::clone(&state.attachments);
    tauri::async_runtime::spawn_blocking(move || {
        let matched = match_paths_to_descriptors(&candidates, &files);
        matched
            .into_iter()
            .map(|entry| {
                entry.map(|path| {
                    if is_previewable_image(&path) {
                        registry.allow(&path);
                    }
                    path.to_string_lossy().into_owned()
                })
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn stage_oversized_attachment(
    window: tauri::Window,
    request: Request<'_>,
    state: State<'_, DesktopHostState>,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let raw_name = request
        .headers()
        .get("x-attachment-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_else(|| "attachment".to_owned());

    let bytes = match request.body() {
        InvokeBody::Raw(data) => data.clone(),
        InvokeBody::Json(_) => return Err("无效的附件二进制载荷".into()),
    };

    let registry = std::sync::Arc::clone(&state.attachments);
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = LocalStore::default_data_dir();
        let path = stage_bytes_in_dir(&base_dir, &raw_name, &bytes)?;
        if is_previewable_image(&path) {
            registry.allow(&path);
        }
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_attachment_image(
    window: tauri::Window,
    path: String,
    state: State<'_, DesktopHostState>,
) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let registry = std::sync::Arc::clone(&state.attachments);
    tauri::async_runtime::spawn_blocking(move || {
        read_allowed_raster(Path::new(&path), &registry).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oversized_files_reference_path_without_inlining_content() {
        let root = std::env::temp_dir().join(format!("sololab-attach-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let registry = AttachmentRegistry::default();

        // Oversized text/data file (> 512 KB)
        let big_csv = root.join("sales.csv");
        let csv_bytes = vec![b'a'; (MAX_INLINE_TEXT_BYTES + 1024) as usize];
        fs::write(&big_csv, &csv_bytes).unwrap();
        let prepared = prepare_path_attachment(&big_csv, &registry).unwrap();
        assert_eq!(prepared.name, "sales.csv");
        assert_eq!(prepared.size, csv_bytes.len() as u64);
        assert!(!prepared.is_image);
        match prepared.content {
            PromptContentBlock::Text { text } => {
                assert!(text.contains(big_csv.to_str().unwrap()));
                assert!(text.contains("513 KB"));
            }
            other => panic!("expected text block, got {other:?}"),
        }

        // Oversized PNG image (> 4 MB)
        let big_png = root.join("hero.png");
        let mut png_bytes = vec![0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n'];
        png_bytes.resize((MAX_INLINE_IMAGE_BYTES + 2048) as usize, 0);
        fs::write(&big_png, &png_bytes).unwrap();
        let prepared_img = prepare_path_attachment(&big_png, &registry).unwrap();
        assert_eq!(prepared_img.name, "hero.png");
        assert_eq!(prepared_img.size, png_bytes.len() as u64);
        assert!(prepared_img.is_image);
        match prepared_img.content {
            PromptContentBlock::Text { text } => {
                assert!(text.contains(big_png.to_str().unwrap()));
                assert!(text.contains("4 MB"));
            }
            other => panic!("expected path text block for oversized image, got {other:?}"),
        }
        // Oversized image path must be allowlisted for preview reading.
        let preview = read_allowed_raster(&big_png, &registry).unwrap();
        assert_eq!(preview.len(), png_bytes.len());

        // Unregistered image must be rejected.
        let secret_png = root.join("secret.png");
        fs::write(&secret_png, b"\x89PNG\r\n\x1a\n1234").unwrap();
        assert!(read_allowed_raster(&secret_png, &registry).is_err());

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn small_files_stay_inline_and_directories_fail_cleanly() {
        let root = std::env::temp_dir().join(format!("sololab-attach-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let registry = AttachmentRegistry::default();

        let small_txt = root.join("note.txt");
        fs::write(&small_txt, "hello world\n").unwrap();
        let prepared = prepare_path_attachment(&small_txt, &registry).unwrap();
        assert!(!prepared.is_image);
        match prepared.content {
            PromptContentBlock::Text { text } => {
                assert_eq!(text, "附件 note.txt\nhello world\n");
            }
            other => panic!("expected inline text, got {other:?}"),
        }

        let small_png = root.join("tiny.png");
        let png = include_bytes!("../icons/32x32.png");
        fs::write(&small_png, png).unwrap();
        let prepared_img = prepare_path_attachment(&small_png, &registry).unwrap();
        assert!(prepared_img.is_image);
        match prepared_img.content {
            PromptContentBlock::Image { mime_type, data } => {
                assert_eq!(mime_type, "image/png");
                assert!(!data.is_empty());
            }
            other => panic!("expected inline image, got {other:?}"),
        }

        assert!(prepare_path_attachment(&root, &registry).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn pasteboard_matching_verifies_name_and_size_and_consumes_each_path_once() {
        let root = std::env::temp_dir().join(format!("sololab-match-{}", uuid::Uuid::new_v4()));
        let dir_a = root.join("a");
        let dir_b = root.join("b");
        fs::create_dir_all(&dir_a).unwrap();
        fs::create_dir_all(&dir_b).unwrap();
        let f1 = dir_a.join("demo.log");
        let f2 = dir_b.join("demo.log");
        fs::write(&f1, "12345").unwrap();
        fs::write(&f2, "123456789").unwrap();

        let matched = match_paths_to_descriptors(
            &[f1.clone(), f2.clone()],
            &[
                PasteboardFileDescriptor {
                    name: "demo.log".into(),
                    size: 9,
                },
                PasteboardFileDescriptor {
                    name: "demo.log".into(),
                    size: 5,
                },
                PasteboardFileDescriptor {
                    name: "demo.log".into(),
                    size: 5,
                },
            ],
        );
        assert_eq!(matched, vec![Some(f2), Some(f1), None]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sanitize_and_stage_handles_special_names_safely() {
        assert_eq!(sanitize_filename("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_filename(".."), "attachment");
        assert_eq!(sanitize_filename("report 2026.pdf"), "report 2026.pdf");
        assert_eq!(percent_decode("%E6%B5%8B%E8%AF%95%201.png"), "测试 1.png");

        let root = std::env::temp_dir().join(format!("sololab-stage-{}", uuid::Uuid::new_v4()));
        let saved = stage_bytes_in_dir(&root, "../截图 1.png", b"\x89PNG\r\n\x1a\n").unwrap();
        assert!(saved.starts_with(root.join("attachments")));
        assert_eq!(saved.file_name().unwrap().to_str().unwrap(), "截图 1.png");
        assert_eq!(fs::read(&saved).unwrap(), b"\x89PNG\r\n\x1a\n");
        fs::remove_dir_all(root).unwrap();
    }
}
