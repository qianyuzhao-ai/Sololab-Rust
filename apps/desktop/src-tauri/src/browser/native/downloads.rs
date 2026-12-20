//! Download paths never round-trip through the UI. The only filesystem action
//! is revealing the exact completed file that CEF reported for this project.
use super::*;
use serde::Deserialize;
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Status {
    Running,
    Paused,
    Complete,
    Cancelled,
    Failed,
}

impl Status {
    fn active(self) -> bool {
        matches!(self, Self::Running | Self::Paused)
    }
}

#[derive(Deserialize, Serialize)]
struct Item {
    id: u32,
    name: String,
    status: Status,
    received: i64,
    total: i64,
    #[serde(skip_serializing)]
    path: PathBuf,
}

#[derive(Serialize)]
pub(super) struct Download {
    #[serde(skip)]
    owner: i32,
    #[serde(skip)]
    project: String,
    #[serde(skip)]
    isolated: bool,
    key: String,
    #[serde(flatten)]
    item: Item,
}

impl Download {
    fn visible(&self, tab: &Tab, id: i32) -> bool {
        self.project == tab.project
            && self.isolated == tab.page.isolated
            && (!self.isolated || self.owner == id)
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Action {
    Read,
    Clear,
    Control { key: String, command: Control },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Control {
    Pause,
    Resume,
    Cancel,
    Reveal,
}

impl Engine {
    fn downloads_changed(&self, workspace: &Option<String>) {
        let _ = self
            .app
            .emit_to("main", "sololab://browser-downloads", workspace);
    }

    pub(super) fn download_update(&self, owner: i32, data: &[u8]) {
        let Ok(item) = serde_json::from_slice::<Item>(data) else {
            return;
        };
        let mut state = self.state.lock().unwrap();
        let Some(tab) = state.tabs.get(&owner).filter(|t| !t.closing) else {
            return;
        };
        let workspace = tab.page.workspace_id.clone();
        let key = format!("t{owner}-{}", item.id);
        let row = Download {
            owner,
            project: tab.project.clone(),
            isolated: tab.page.isolated,
            key,
            item,
        };
        if let Some(old) = state.downloads.iter_mut().find(|d| d.key == row.key) {
            *old = row;
        } else {
            state.downloads.push_front(row);
        }
        let mut finished = 0;
        state.downloads.retain(|d| {
            d.item.status.active() || {
                finished += 1;
                finished <= 100
            }
        });
        drop(state);
        self.downloads_changed(&workspace);
    }

    pub(super) fn downloads_closed(&self, id: i32, page: &Page) {
        let mut state = self.state.lock().unwrap();
        let mut changed = false;
        state.downloads.retain_mut(|row| {
            if row.owner != id {
                return true;
            }
            if row.isolated {
                return false;
            }
            if row.item.status.active() {
                row.item.status = Status::Cancelled;
                changed = true;
            }
            true
        });
        drop(state);
        if changed {
            self.downloads_changed(&page.workspace_id);
        }
    }

    pub(super) async fn downloads(&'static self, id: i32, action: Action) -> Result<Value, String> {
        let (owner, number, name) = {
            let mut state = self.state.lock().unwrap();
            let State {
                downloads, tabs, ..
            } = &mut *state;
            let tab = tabs.get(&id).filter(|t| !t.closing).ok_or(GONE)?;
            match action {
                Action::Read => {
                    return Ok(json!(downloads
                        .iter()
                        .filter(|d| d.visible(tab, id))
                        .collect::<Vec<_>>()))
                }
                Action::Clear => {
                    downloads.retain(|d| !d.visible(tab, id) || d.item.status.active());
                    let workspace = tab.page.workspace_id.clone();
                    drop(state);
                    self.downloads_changed(&workspace);
                    return Ok(Value::Null);
                }
                Action::Control { key, command } => {
                    let row = downloads
                        .iter()
                        .find(|d| d.key == key && d.visible(tab, id))
                        .ok_or("找不到下载记录")?;
                    let name = match (command, row.item.status) {
                        (Control::Pause, Status::Running) => "downloadPause",
                        (Control::Resume, Status::Paused) => "downloadResume",
                        (Control::Cancel, status) if status.active() => "downloadCancel",
                        (Control::Reveal, Status::Complete) => {
                            let path = row.item.path.clone();
                            drop(state);
                            if !path.is_absolute() || !path.is_file() {
                                return Err("下载文件已移动或删除".into());
                            }
                            let status = std::process::Command::new("/usr/bin/open")
                                .arg("-R")
                                .arg(path)
                                .status()
                                .map_err(|e| e.to_string())?;
                            return if status.success() {
                                Ok(Value::Null)
                            } else {
                                Err("无法在访达中显示文件".into())
                            };
                        }
                        _ => return Err("下载状态已变化，请重试".into()),
                    };
                    (row.owner, row.item.id, name)
                }
            }
        };
        if name == "downloadResume" {
            self.authorize("download", None)?;
        }
        self.send(owner, name, number.to_string())
            .await
            .map_err(|_| "此下载已结束")?;
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_paths_are_never_in_download_metadata() {
        let item: Item = serde_json::from_value(json!({
            "id":12, "name":"report.pdf", "path":"/private/report.pdf",
            "received":530, "total":530, "status":"complete",
        }))
        .unwrap();
        assert!(!item.status.active());
        let row = Download {
            owner: 1,
            key: "t1-12".into(),
            project: "secret".into(),
            isolated: false,
            item,
        };
        let public = json!(row);
        assert_eq!(public["name"], "report.pdf");
        assert!(public.get("path").is_none() && public.get("project").is_none());
    }
}
