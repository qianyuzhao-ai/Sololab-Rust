#[cfg(target_os = "macos")]
pub(crate) fn pick_path(
    window: &tauri::Window,
    name: String,
) -> Result<Option<std::path::PathBuf>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
            use objc2_foundation::{MainThreadMarker, NSString};
            let picked = MainThreadMarker::new().and_then(|mtm| {
                let panel = NSSavePanel::savePanel(mtm);
                panel.setNameFieldStringValue(&NSString::from_str(&name));
                if panel.runModal() == NSModalResponseOK {
                    panel.URL().and_then(|u| u.to_file_path())
                } else {
                    None
                }
            });
            let _ = tx.send(picked);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|_| "保存对话框已取消".to_string())
}

fn markdown_name(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .take(60)
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = cleaned.trim_matches([' ', '.']);
    format!("{}.md", if name.is_empty() { "无标题" } else { name })
}

#[tauri::command]
pub async fn export_note_markdown(
    window: tauri::Window,
    title: String,
    markdown: String,
) -> Result<Option<String>, String> {
    let name = markdown_name(&title);
    #[cfg(target_os = "macos")]
    let Some(path) = pick_path(&window, name)?
    else {
        return Ok(None);
    };
    #[cfg(not(target_os = "macos"))]
    let path = {
        let _ = window;
        let base = dirs::download_dir().ok_or("无法定位下载目录")?;
        base.join(format!(
            "{}-{name}",
            chrono::Local::now().format("%Y%m%d-%H%M%S")
        ))
    };
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true);
    #[cfg(target_os = "macos")]
    options.create(true).truncate(true);
    #[cfg(not(target_os = "macos"))]
    options.create_new(true);
    options
        .open(&path)
        .and_then(|mut file| file.write_all(markdown.as_bytes()))
        .map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_filename_keeps_unicode_and_cannot_traverse_directories() {
        assert_eq!(markdown_name("产品设计"), "产品设计.md");
        assert_eq!(markdown_name("../目录\\笔记:草稿"), "_目录_笔记_草稿.md");
        assert_eq!(markdown_name(" ... "), "无标题.md");
        assert_eq!(markdown_name(&"文".repeat(200)).chars().count(), 63);
    }
}
