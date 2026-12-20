use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
fn destination(window: &tauri::Window, name: String) -> Result<Option<PathBuf>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
            use objc2_foundation::{MainThreadMarker, NSArray, NSString};
            let path = MainThreadMarker::new().and_then(|mtm| {
                let panel = NSSavePanel::savePanel(mtm);
                panel.setNameFieldStringValue(&NSString::from_str(&name));
                panel.setMessage(Some(&NSString::from_str(
                    "导出当前会话快照，可能包含附件、笔记、记忆和命令输出。请妥善保管。",
                )));
                #[allow(deprecated)]
                panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&[
                    NSString::from_str("json"),
                ])));
                if panel.runModal() == NSModalResponseOK {
                    panel.URL().and_then(|url| url.to_file_path())
                } else {
                    None
                }
            });
            let _ = tx.send(path);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|_| "无法打开保存窗口".into())
}

#[cfg(not(target_os = "macos"))]
fn destination(_: &tauri::Window, name: String) -> Result<Option<PathBuf>, String> {
    let dir = dirs::download_dir().ok_or("找不到下载目录")?;
    Ok(Some(dir.join(name)))
}

fn save(path: &Path, json: &str) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_file_name(format!(".sololab-{}.tmp", uuid::Uuid::new_v4()));
    let mut options = std::fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.create_new(true).write(true).open(&tmp)?;
    let result = file.write_all(json.as_bytes()).and_then(|_| {
        drop(file);
        std::fs::rename(&tmp, path)
    });
    if result.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    result
}

#[tauri::command]
pub async fn export_conversation(window: tauri::Window, json: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅限主窗口导出会话".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let name = format!(
            "SoloLab-{}.json",
            chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")
        );
        if let Some(path) = destination(&window, name)? {
            save(&path, &json).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn writes_unicode_json_and_replaces_existing_file() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("chat.json");
        std::fs::write(&path, "old").unwrap();
        let json = r#"{"turns":["对话"]}"#;
        super::save(&path, json).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), json);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}
