use crate::{commands::DesktopHostState, project_context::workspace};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sololab_env::shell_path::{resolve_login_shell_path, which_in_path};
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::State;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    entry: String,
    export_name: String,
    app_dir: String,
    css: String,
    provider: String,
}

#[derive(Deserialize, Serialize)]
pub struct Bundle {
    js: String,
    styles: String,
    sources: BTreeMap<String, String>,
    texts: BTreeMap<String, String>,
}

pub(crate) fn validate_path(root: &Path, name: &str, extensions: &[&str]) -> Result<(), String> {
    let path = Path::new(name);
    if name.is_empty()
        || name.contains(['\\', '\n', '\r', '?', '#'])
        || path
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
        || name
            .split('/')
            .any(|part| part.is_empty() || part.starts_with('.') || part == "node_modules")
        || !extensions.contains(&path.extension().and_then(|s| s.to_str()).unwrap_or(""))
    {
        return Err(format!("请使用项目内的相对路径 {name}"));
    }
    let full = root.join(path);
    if !full.is_file() || full.canonicalize().ok().as_ref() != Some(&full) {
        return Err(format!("文件不存在或路径包含符号链接 {name}"));
    }
    Ok(())
}

impl Source {
    fn validate(&self, root: &Path) -> Result<(), String> {
        let code = &["tsx", "jsx", "ts", "js", "mjs"];
        validate_path(root, &self.entry, code)?;
        if !self.css.is_empty() {
            validate_path(root, &self.css, &["css"])?;
        }
        if !self.provider.is_empty() {
            validate_path(root, &self.provider, code)?;
        }
        let package = if self.app_dir.is_empty() {
            "package.json".to_string()
        } else {
            format!("{}/package.json", self.app_dir)
        };
        validate_path(root, &package, &["json"])?;
        if self.export_name.is_empty()
            || !self.export_name.chars().enumerate().all(|(index, c)| {
                c.is_ascii_alphabetic() || c == '$' || c == '_' || (index > 0 && c.is_ascii_digit())
            })
        {
            return Err("请填写 default 或有效的组件导出名".into());
        }
        Ok(())
    }
}

struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

async fn build(root: PathBuf, source: Source, path: String) -> Result<Bundle, String> {
    build_patched(root, source, path, BTreeMap::new()).await
}

pub(crate) async fn build_patched(
    root: PathBuf,
    source: Source,
    path: String,
    changes: BTreeMap<String, String>,
) -> Result<Bundle, String> {
    let root = root.canonicalize().map_err(|_| "无法访问项目目录")?;
    source.validate(&root)?;
    let node = which_in_path("node", &path).ok_or("请先安装 Node.js")?;
    let dir = std::env::temp_dir().join(format!("sololab-react-{}", uuid::Uuid::new_v4()));
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&dir).map_err(|e| e.to_string())?;
    let scratch = Scratch(dir);
    if scratch
        .0
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(&root)
    {
        return Err("请选择独立的项目目录".into());
    }
    let dir = &scratch.0;
    if !changes.is_empty() {
        std::fs::write(
            dir.join("patch.json"),
            serde_json::to_vec(&changes).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
    }
    std::fs::write(dir.join("build.mjs"), include_str!("react_preview.mjs"))
        .map_err(|e| e.to_string())?;
    let mut command = tokio::process::Command::new(node);
    command
        .current_dir(dir)
        .env_clear()
        .env("PATH", path)
        .env("NODE_ENV", "production")
        .arg("build.mjs")
        .arg(&root)
        .arg(serde_json::to_string(&source).map_err(|e| e.to_string())?)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for key in ["HOME", "TMPDIR", "SYSTEMROOT", "USERPROFILE"] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    let status = tokio::time::timeout(Duration::from_secs(45), command.status())
        .await
        .map_err(|_| "组件构建超时，请缩小项目范围")?
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(std::fs::read_to_string(dir.join("error.txt"))
            .unwrap_or_else(|_| "构建失败，请检查 Node.js、Vite 和项目依赖".into()));
    }
    let result = dir.join("preview.json");
    if std::fs::symlink_metadata(&result)
        .map_or(true, |meta| !meta.is_file() || meta.len() > 3 * 1024 * 1024)
    {
        return Err("无效的预览产物".into());
    }
    let bytes = std::fs::read(result).map_err(|e| e.to_string())?;
    let bundle: Bundle = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    for (file, text) in changes {
        if bundle.sources.get(&file) != Some(&source_digest(text.as_bytes())) {
            return Err(format!("构建未使用修改后的 {file}，已取消同步"));
        }
    }
    Ok(bundle)
}

#[tauri::command]
pub async fn build_react_preview(
    workspace_id: String,
    source: Source,
    state: State<'_, DesktopHostState>,
) -> Result<Bundle, String> {
    let root = workspace(&state, &workspace_id)?;
    build(root, source, resolve_login_shell_path()).await
}

pub(crate) fn source_digest(data: &[u8]) -> String {
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(data) {
        write!(&mut hex, "{byte:02x}").unwrap();
    }
    hex
}

fn changed(root: &Path, sources: &BTreeMap<String, String>) -> Result<bool, String> {
    let root = root.canonicalize().map_err(|_| "无法访问项目目录")?;
    if sources.is_empty() || sources.len() > 1024 {
        return Err("自动刷新需要 1–1024 个源文件，请使用手动构建".into());
    }
    let mut bytes = 0;
    for (file, digest) in sources {
        validate_path(
            &root,
            file,
            &[
                "js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "css", "svg", "png", "webp",
                "jpg", "jpeg", "gif", "woff", "woff2", "ttf", "otf",
            ],
        )?;
        let path = root.join(file);
        bytes += std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if bytes > 16 * 1024 * 1024 {
            return Err("自动刷新源文件超过 16 MiB，请使用手动构建".into());
        }
        let data = std::fs::read(path).map_err(|e| e.to_string())?;
        if &source_digest(&data) != digest {
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
pub async fn react_preview_changed(
    workspace_id: String,
    sources: BTreeMap<String, String>,
    state: State<'_, DesktopHostState>,
) -> Result<bool, String> {
    let root = workspace(&state, &workspace_id)?;
    tauri::async_runtime::spawn_blocking(move || changed(&root, &sources))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn button() -> Source {
        Source {
            entry: "packages/ui/src/ui/button.tsx".into(),
            export_name: "Button".into(),
            app_dir: "apps/desktop".into(),
            css: "packages/ui/src/styles/tokens.css".into(),
            provider: String::new(),
        }
    }
    fn repo() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../..")
            .canonicalize()
            .unwrap()
    }

    #[test]
    fn rejects_paths_outside_the_project_and_generated_code_in_exports() {
        let root = repo();
        assert!(button().validate(&root).is_ok());
        for entry in [
            "/tmp/app.tsx",
            "../app.tsx",
            "packages/../app.tsx",
            "node_modules/app.tsx",
            ".env",
        ] {
            assert!(Source {
                entry: entry.into(),
                ..button()
            }
            .validate(&root)
            .is_err());
        }
        assert!(Source {
            export_name: "Button } from 'fs'".into(),
            ..button()
        }
        .validate(&root)
        .is_err());
        assert!(Source {
            app_dir: "..".into(),
            ..button()
        }
        .validate(&root)
        .is_err());
    }

    #[tokio::test]
    #[ignore = "requires Node.js and installed workspace dependencies"]
    async fn builds_the_real_button_with_theme_and_source_digests() {
        let preview = build(repo(), button(), std::env::var("PATH").unwrap())
            .await
            .unwrap();
        assert!(preview.js.contains("data-slot"));
        assert!(preview.js.contains("data-sololab-jsx"));
        assert!(preview.js.contains(&button().entry));
        assert!(!preview.js.contains("process.env.NODE_ENV"));
        assert!(preview.styles.contains("--color-") && preview.styles.contains(".bg-primary"));
        assert!(preview.sources.contains_key(&button().entry));
        assert!(preview.sources.contains_key(&button().css));
        assert!(!changed(&repo(), &preview.sources).unwrap());
    }

    #[test]
    fn preview_changes_compare_snapshot_contents_and_reject_external_files() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let scratch = Scratch(dir);
        let file = scratch.0.join("item.tsx");
        std::fs::write(&file, "abc").unwrap();
        let sources = BTreeMap::from([("item.tsx".into(), source_digest(b"abc"))]);
        assert!(!changed(&scratch.0, &sources).unwrap());
        std::fs::write(&file, "def").unwrap();
        assert!(changed(&scratch.0, &sources).unwrap());
        assert!(changed(
            &scratch.0,
            &BTreeMap::from([("../item.tsx".into(), String::new())])
        )
        .is_err());
    }
}
