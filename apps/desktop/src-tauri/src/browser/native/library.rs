//! Only the main workbench can read this index. No session bindings, page
//! contents, form values, or private tabs are part of the restore format.
use super::*;
use crate::browser::context;
use serde::Deserialize;
use std::{fs, io::Write, path::PathBuf};
use tauri::Url;

const MAX_BOOKMARKS: usize = 500;
const MAX_HISTORY: usize = 250;
const MAX_RECENT: usize = 25;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Entry {
    url: String,
    title: String,
    time: i64,
}

fn recordable(raw: &str) -> bool {
    if raw.len() > 4096 || !allowed(raw) {
        return false;
    }
    // Keep useful search parameters and SPA routes, but do not make sign-in
    // redirects, signed links or password-reset URLs into replayable links.
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    let sensitive = |key: &str| {
        let key = key.to_ascii_lowercase().replace(['-', '_'], "");
        [
            "token",
            "secret",
            "password",
            "passwd",
            "signature",
            "apikey",
            "credential",
            "authorization",
        ]
        .iter()
        .any(|s| key.contains(s))
            || matches!(
                key.as_str(),
                "auth"
                    | "code"
                    | "sig"
                    | "key"
                    | "ticket"
                    | "session"
                    | "sessionid"
                    | "samlresponse"
            )
    };
    if url.query_pairs().any(|(k, _)| sensitive(&k))
        || url.path_segments().into_iter().flatten().any(|s| {
            matches!(
                s.to_ascii_lowercase().as_str(),
                "reset-password" | "magic-link" | "oauth" | "oauth2"
            )
        })
    {
        return false;
    }
    if let Some(fragment) = url.fragment() {
        let mut parts = url.clone();
        parts.set_query(Some(fragment.split_once('?').map_or(fragment, |(_, q)| q)));
        if parts.query_pairs().any(|(k, _)| sensitive(&k)) {
            return false;
        }
    }
    true
}

impl Entry {
    fn from_page(page: &Page) -> Option<Self> {
        if page.isolated || page.error.is_some() || !recordable(&page.url) {
            return None;
        }
        Some(Self {
            url: page.url.clone(),
            title: context::safe_title(&page.title),
            time: chrono::Utc::now().timestamp_millis(),
        })
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Index {
    bookmarks: Vec<Entry>,
    history: Vec<Entry>,
    closed: Vec<Entry>,
    previous: Vec<Entry>,
    open: BTreeMap<i32, Entry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum List {
    Bookmarks,
    History,
    Closed,
    Previous,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Action {
    Read,
    Bookmark { url: String },
    Forget { list: List, url: String },
    ClearHistory,
    ScheduleClear { enabled: bool },
}

fn insert(list: &mut Vec<Entry>, row: Entry, limit: usize) {
    list.retain(|entry| entry.url != row.url);
    list.insert(0, row);
    list.truncate(limit);
}

impl Index {
    fn restore(&mut self) {
        for (list, limit) in [
            (&mut self.bookmarks, MAX_BOOKMARKS),
            (&mut self.history, MAX_HISTORY),
            (&mut self.previous, MAX_RECENT),
            (&mut self.closed, MAX_RECENT),
        ] {
            list.retain(|row| recordable(&row.url));
            list.truncate(limit);
        }
        let mut open: Vec<_> = std::mem::take(&mut self.open).into_values().collect();
        open.sort_by_key(|row| row.time);
        for row in open.into_iter().filter(|row| recordable(&row.url)) {
            self.closed.retain(|other| other.url != row.url);
            insert(&mut self.previous, row, MAX_RECENT);
        }
    }

    fn visit(&mut self, id: i32, page: &Page, title_only: bool) -> bool {
        if page.isolated {
            return false;
        }
        let Some(row) = Entry::from_page(page) else {
            return self.open.remove(&id).is_some();
        };
        if title_only {
            let Some(old) = self
                .open
                .get_mut(&id)
                .filter(|r| r.url == row.url && r.title != row.title)
            else {
                return false;
            };
            old.title.clone_from(&row.title);
            if let Some(hist) = self.history.iter_mut().find(|r| r.url == row.url) {
                hist.title = row.title;
            }
        } else {
            self.previous.retain(|other| other.url != row.url);
            self.closed.retain(|other| other.url != row.url);
            self.open.insert(id, row.clone());
            insert(&mut self.history, row, MAX_HISTORY);
        }
        true
    }

    fn close(&mut self, id: i32) -> bool {
        let Some(mut row) = self.open.remove(&id) else {
            return false;
        };
        row.time = chrono::Utc::now().timestamp_millis();
        insert(&mut self.closed, row, MAX_RECENT);
        true
    }

    fn change(&mut self, page: &Page, action: Action) -> Result<(), String> {
        if page.isolated {
            return Err("独立标签页不记录浏览数据".into());
        }
        match action {
            Action::Bookmark { url } => {
                let row = Entry::from_page(page)
                    .filter(|row| !page.loading && row.url == url)
                    .ok_or("网页已切换或网址包含敏感参数，无法添加书签")?;
                if self.bookmarks.len() >= MAX_BOOKMARKS {
                    return Err("已达到书签上限，请先移除不用的书签".into());
                }
                insert(&mut self.bookmarks, row, MAX_BOOKMARKS);
            }
            Action::Forget { list, url } => match list {
                List::Bookmarks => self.bookmarks.retain(|e| e.url != url),
                List::Previous => self.previous.retain(|e| e.url != url),
                List::Closed => self.closed.retain(|e| e.url != url),
                List::History => {
                    self.history.retain(|e| e.url != url);
                    self.previous.retain(|e| e.url != url);
                    self.closed.retain(|e| e.url != url);
                    self.open.retain(|_, e| e.url != url);
                }
            },
            Action::ClearHistory => {
                self.history.clear();
                self.closed.clear();
                self.previous.clear();
                self.open.clear();
            }
            Action::Read | Action::ScheduleClear { .. } => {}
        }
        Ok(())
    }
}

#[derive(Default)]
struct Project {
    index: Index,
    dirty: bool,
    error: Option<String>,
}

pub(super) struct Library {
    root: PathBuf,
    projects: Mutex<HashMap<String, Project>>,
    writer: Mutex<()>,
}

impl Library {
    pub(super) fn new(root: PathBuf) -> Self {
        Self {
            root,
            projects: Default::default(),
            writer: Default::default(),
        }
    }

    pub(super) fn loaded(&self, key: &str) -> bool {
        self.projects.lock().unwrap().contains_key(key)
    }

    pub(super) fn load(&self, key: &str) {
        self.projects
            .lock()
            .unwrap()
            .entry(key.to_string())
            .or_insert_with(|| {
                let mut project = Project::default();
                let path = self.root.join(format!("{key}.json"));
                if path.exists() {
                    match fs::read(path)
                        .ok()
                        .and_then(|v| serde_json::from_slice::<Index>(&v).ok())
                    {
                        Some(mut index) => {
                            index.restore();
                            project.index = index;
                        }
                        None => project.error = Some("无法读取项目浏览记录，已保留原文件".into()),
                    }
                }
                project
            });
    }

    fn save(&self, key: &str, index: &Index) -> std::io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(&self.root)?;
        file.write_all(&serde_json::to_vec(index)?)?;
        file.persist(self.root.join(format!("{key}.json")))?;
        Ok(())
    }

    // Serialize writes, never hold the index mutex during filesystem I/O.
    pub(super) fn flush(&self) -> Result<(), String> {
        let _writer = self.writer.lock().unwrap();
        let dirty: Vec<_> = self
            .projects
            .lock()
            .unwrap()
            .iter_mut()
            .filter_map(|(key, project)| {
                std::mem::take(&mut project.dirty).then(|| (key.clone(), project.index.clone()))
            })
            .collect();
        let mut result = Ok(());
        for (key, index) in dirty {
            if let Err(e) = self.save(&key, &index) {
                self.projects.lock().unwrap().get_mut(&key).unwrap().dirty = true;
                result = Err(format!("无法保存浏览记录：{e}"));
            }
        }
        result
    }

    fn update(&self, key: &str, change: impl FnOnce(&mut Index) -> bool) -> Option<bool> {
        let mut projects = self.projects.lock().unwrap();
        let p = projects.get_mut(key)?;
        if p.error.is_some() || !change(&mut p.index) {
            return None;
        }
        Some(!std::mem::replace(&mut p.dirty, true))
    }

    pub(super) fn last_closed(&self, key: &str) -> Option<String> {
        let projects = self.projects.lock().unwrap();
        let index = &projects.get(key)?.index;
        index
            .closed
            .first()
            .or(index.previous.first())
            .map(|r| r.url.clone())
    }
}

impl Engine {
    pub(super) fn reopen(&self, key: &str) -> Option<String> {
        if let Some(files) = self.profiles.get().filter(|p| p.library.loaded(key)) {
            return files.library.last_closed(key);
        }
        // This shortcut also works before launching Chromium. Read only the
        // selected project's last atomic snapshot, without initializing CEF.
        let library = Library::new(self.data_dir.join("Library"));
        library.load(key);
        library.last_closed(key)
    }

    fn library_changed(&self, page: &Page) {
        let _ = self
            .app
            .emit_to("main", "sololab://browser-library", &page.workspace_id);
    }

    pub(super) fn track(&'static self, id: i32, key: &str, page: &Page, event: &[u8]) {
        if page.isolated {
            return;
        }
        let Some(files) = self.profiles.get() else {
            return;
        };
        let library = &files.library;
        let Some(flush) = library.update(key, |index| match event {
            b"closed" => index.close(id),
            b"committed" => index.visit(id, page, false),
            // Same-document URL changes do not fire CEF's on_load_start.
            b"address" if !page.loading => index.visit(id, page, false),
            b"title" => index.visit(id, page, true),
            _ => false,
        }) else {
            return;
        };
        self.library_changed(page);
        if flush {
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(300)).await;
                let _ = tauri::async_runtime::spawn_blocking(move || library.flush()).await;
            });
        }
    }

    pub(super) fn library(&self, id: i32, action: Action) -> Result<Value, String> {
        let (page, key) = self.with_tab(id, |tab| (tab.page.clone(), tab.project.clone()))?;
        let files = self.profiles.get().ok_or(GONE)?;
        if page.isolated {
            return Err("独立标签页不记录浏览数据".into());
        }
        let library = &files.library;
        let mut modified = false;
        if let Action::ScheduleClear { enabled } = action {
            files.schedule(&key, enabled)?;
            modified = true;
        } else if !matches!(action, Action::Read) {
            {
                let mut projects = library.projects.lock().unwrap();
                let project = projects.get_mut(&key).ok_or(GONE)?;
                if let Some(err) = &project.error {
                    return Err(err.clone());
                }
                project.index.change(&page, action)?;
                project.dirty = true;
            }
            library.flush()?;
            modified = true;
        }
        if modified {
            self.library_changed(&page);
        }
        let projects = library.projects.lock().unwrap();
        let p = projects.get(&key).ok_or(GONE)?;
        Ok(json!({
            "bookmarks":p.index.bookmarks,"history":p.index.history,
            "closed":p.index.closed,"previous":p.index.previous,
            "clearOnExit":files.scheduled(&key),"error":p.error
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(url: &str) -> Page {
        Page {
            url: url.into(),
            title: "工作台".into(),
            ..Default::default()
        }
    }

    #[test]
    fn only_web_links_without_common_authorization_parameters_are_saved() {
        for url in [
            "about:blank",
            "file:///tmp/file",
            "https://me:pw@site.test/",
            "https://site.test/?Access_Token=hidden",
            "https://site.test/?%63ode=hidden",
            "https://site.test/#id_token=hidden",
            "https://site.test/#/callback?ticket=hidden",
            "https://site.test/?X-Amz-Signature=hidden",
            "https://site.test/oauth/a",
        ] {
            assert!(!recordable(url), "{url}");
        }
        assert!(recordable("https://site.test/?q=search#/project/23"));
        assert!(recordable("http://127.0.0.1:3000/"));
    }

    #[test]
    fn closed_and_live_tabs_survive_restart_without_restoring_bindings() {
        let root = tempfile::tempdir().unwrap();
        let library = Library::new(root.path().into());
        library.load("a");
        library.load("b");
        let mut live = page("https://site.test/?q=hello");
        live.session_id = Some("must-not-restore".into());
        let closed = page("https://site.test/closed");
        let private = Page {
            isolated: true,
            ..page("https://private.test/")
        };
        library.update("a", |index| {
            assert!(index.visit(1, &live, false));
            assert!(!index.visit(3, &private, false));
            assert!(index
                .change(
                    &private,
                    Action::Bookmark {
                        url: private.url.clone()
                    }
                )
                .is_err());
            assert!(index
                .change(
                    &live,
                    Action::Bookmark {
                        url: closed.url.clone()
                    }
                )
                .is_err());
            index
                .change(
                    &live,
                    Action::Bookmark {
                        url: live.url.clone(),
                    },
                )
                .unwrap();
            for _ in 0..2 {
                index.visit(2, &closed, false);
            }
            assert_eq!(index.history.len(), 2);
            index.close(2)
        });
        library.flush().unwrap();
        let raw = fs::read_to_string(root.path().join("a.json")).unwrap();
        assert!(!raw.contains("must-not-restore") && !raw.contains("private.test"));
        assert!(library.last_closed("b").is_none());
        drop(library);
        let library = Library::new(root.path().into());
        library.load("a");
        assert_eq!(library.last_closed("a"), Some(closed.url.clone()));
        library.update("a", |index| {
            assert!(index.open.is_empty());
            assert_eq!(index.previous[0].url, live.url);
            assert_eq!(index.closed[0].url, closed.url);
            index.visit(4, &closed, false);
            assert!(index.closed.is_empty());
            index.change(&live, Action::ClearHistory).unwrap();
            assert!(!index.visit(4, &closed, true));
            assert!(!index.close(4));
            assert!(index.history.is_empty() && index.previous.is_empty());
            assert_eq!(index.bookmarks.len(), 1);
            true
        });
        library.flush().unwrap();
        assert!(!fs::read_to_string(root.path().join("a.json"))
            .unwrap()
            .contains("/closed"));
    }

    #[test]
    fn a_committed_page_can_be_closed_before_its_assets_finish_loading() {
        let mut index = Index::default();
        let mut page = Page {
            loading: true,
            ..page("https://site.test/article")
        };
        assert!(!index.visit(1, &page, true));
        assert!(!index.close(1));
        assert!(index.visit(2, &page, false));
        page.title = "标题已显示".into();
        assert!(index.visit(2, &page, true));
        assert!(index.close(2));
        assert_eq!(index.closed[0].title, "标题已显示");
    }

    #[test]
    fn damaged_indexes_are_not_overwritten_during_browsing() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("a.json"), "bad-json").unwrap();
        let library = Library::new(root.path().into());
        library.load("a");
        assert_eq!(
            library.update("a", |index| index.visit(
                1,
                &page("http://site.test"),
                false
            )),
            None
        );
        library.flush().unwrap();
        assert_eq!(
            fs::read_to_string(root.path().join("a.json")).unwrap(),
            "bad-json"
        );
    }
}
