//! The CEF singleton and its project directories share one private root.
//! Keep the lock through CEF shutdown, including deferred profile removal.
use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
};

pub(super) fn project_key(name: &str, workspace: Option<&str>) -> String {
    let mut hash = Sha256::new();
    hash.update(name.as_bytes());
    hash.update([0, workspace.is_some() as u8]);
    hash.update(workspace.unwrap_or_default().as_bytes());
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

pub(super) struct Profiles {
    _lock: File,
    pub(super) root: PathBuf,
    pub(super) library: library::Library,
}

fn directory(path: &Path) -> io::Result<PathBuf> {
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(path)?;
    if !path.symlink_metadata()?.is_dir() {
        return Err(io::Error::other("浏览器目录无效"));
    }
    path.canonicalize()
}

impl Profiles {
    pub(super) fn new(path: &Path) -> Result<Self, String> {
        let create = || -> io::Result<Self> {
            let home = directory(path)?;
            let lock = File::options()
                .mode(0o600)
                .write(true)
                .create(true)
                .truncate(false)
                .open(home.join("lock"))?;
            lock.try_lock()
                .map_err(|_| io::Error::other("该目录正被另一个 SoloLab 窗口使用"))?;
            let profiles = Self {
                _lock: lock,
                root: directory(&home.join("Chromium"))?,
                library: library::Library::new(directory(&home.join("Library"))?),
            };
            // Also finish any requests left by an interrupted shutdown.
            profiles.clear_scheduled();
            Ok(profiles)
        };
        create().map_err(|err| format!("无法打开浏览器数据目录：{err}"))
    }

    fn path(&self, key: &str) -> PathBuf {
        self.root.join(format!("Project-{key}"))
    }

    pub(super) fn prepare(&self, key: &str) -> Result<CString, String> {
        if self.scheduled(key) && !self.library.loaded(key) {
            return Err("上次清除网站数据未完成，请检查浏览器数据目录权限后再试。".into());
        }
        let dir = directory(&self.path(key)).map_err(|e| e.to_string())?;
        if dir.parent() != Some(self.root.as_path()) {
            return Err("项目浏览器目录无效".into());
        }
        self.library.load(key);
        CString::new(dir.as_os_str().as_encoded_bytes()).map_err(|e| e.to_string())
    }

    fn marker(&self, key: &str) -> PathBuf {
        self.root.join(format!("Clear-{key}"))
    }

    pub(super) fn scheduled(&self, key: &str) -> bool {
        self.marker(key).exists()
    }

    pub(super) fn schedule(&self, key: &str, enabled: bool) -> Result<(), String> {
        let marker = self.marker(key);
        if enabled {
            File::options()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(marker)
                .map(|_| ())
                .or_else(|e| {
                    if e.kind() == io::ErrorKind::AlreadyExists {
                        Ok(())
                    } else {
                        Err(e)
                    }
                })
        } else {
            remove_if_exists(fs::remove_file(marker))
        }
        .map_err(|err| format!("无法更新清除计划：{err}"))
    }

    // Never remove files from a live Chromium profile. Markers contain no paths.
    pub(super) fn clear_scheduled(&self) {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(key) = name
                .to_str()
                .and_then(|s| s.strip_prefix("Clear-"))
                .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            else {
                continue;
            };
            if remove_if_exists(fs::remove_dir_all(self.path(key))).is_ok() {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

fn remove_if_exists(result: io::Result<()>) -> io::Result<()> {
    result.or_else(|e| {
        if e.kind() == io::ErrorKind::NotFound {
            Ok(())
        } else {
            Err(e)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profiles_are_exclusive_scoped_and_cleared_only_after_cef_stops() {
        let tmp = tempfile::tempdir().unwrap();
        let a = project_key("project", Some("a"));
        let b = project_key("project", Some("b"));
        assert_ne!(a, b);
        assert_ne!(a, project_key("other", Some("a")));
        assert_ne!(
            project_key("project", None),
            project_key("project", Some(""))
        );
        let files = Profiles::new(tmp.path()).unwrap();
        assert!(Profiles::new(tmp.path()).is_err());
        for key in [&a, &b] {
            files.prepare(key).unwrap();
            fs::write(files.path(key).join("fixture"), "site").unwrap();
            files.schedule(key, true).unwrap();
            assert!(files.prepare(key).is_ok());
            assert!(files.path(key).join("fixture").exists());
        }
        files.schedule(&b, false).unwrap();
        fs::write(files.root.join("Clear-Other"), "").unwrap();
        fs::create_dir(files.root.join("Project-Other")).unwrap();
        drop(files);
        let files = Profiles::new(tmp.path()).unwrap();
        assert!(!files.path(&a).exists());
        assert!(files.path(&b).join("fixture").exists());
        assert!(files.root.join("Project-Other").exists());
        assert!(!files.scheduled(&a));
    }
}
