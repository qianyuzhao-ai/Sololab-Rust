use super::{tools, Action, Bindings, Owner, Pause, Workspace};
use crate::browser::{context, native, BrowserManager, BrowserTabInfo as Tab};
use crate::commands::DesktopHostState;
use serde_json::{json, Value};
use sololab_acp::session::SessionMcp;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

const PAUSED: &str =
    "用户正在接管浏览器。请等待用户交还控制权，之后重新获取快照，勿使用 Shell 代替。";
const GONE: &str = "对话绑定的标签页已关闭。请用 browser_open 或 browser_tabs 重新选择。";
const RESUMED: &str = "用户已交还控制权，未执行排队操作。请先用 browser_snapshot 重新检查页面。";

/// If this call times out or is cancelled during login, keep the browser in
/// human control. A later turn must never inherit the old request's Stop button.
struct Handoff<'a>(&'a Workspace, Uuid);

impl Drop for Handoff<'_> {
    fn drop(&mut self) {
        self.0.pause.send_if_modified(|pause| {
            if pause.as_ref().and_then(|p| p.request) != Some(self.1) {
                return false;
            }
            *pause = Some(Pause::default());
            true
        });
    }
}

struct Connection {
    id: Uuid,
    session: String,
    workspace_id: Option<String>,
    name: String,
    workspace: Arc<Workspace>,
}

impl Drop for Connection {
    fn drop(&mut self) {
        let mut bindings = self.workspace.bindings.lock().unwrap();
        bindings
            .owners
            .retain(|_, owner| owner.connection != self.id);
        bindings.selected.remove(&self.id);
    }
}

pub(crate) fn registration(
    app: AppHandle,
    session: String,
    workspace_id: Option<String>,
    name: String,
) -> Option<SessionMcp> {
    let workspace = app.state::<BrowserManager>().workspace(&name);
    let connection = Arc::new(Connection {
        id: Uuid::new_v4(),
        session,
        workspace_id,
        name,
        workspace,
    });
    crate::mcp::register(tools::SERVICE, move |params| {
        let conn = connection.clone();
        let app = app.clone();
        async move {
            let host = app.state::<DesktopHostState>();
            let mut prompt = host
                .session_manager
                .active_prompt(&conn.session)
                .ok_or("仅当前对话轮次可以操作浏览器")?;
            let args = tools::arguments(&params)?;
            let tool = params["name"].as_str().ok_or("缺少工具名称")?;
            let start = Instant::now();
            let mut event = Action {
                id: Uuid::new_v4(),
                session_name: conn.name.clone(),
                session_id: conn.session.clone(),
                workspace_id: conn.workspace_id.clone(),
                tool: tool.into(),
                phase: "started",
                tab_action: args["action"].as_str().map(str::to_owned),
                timestamp: chrono::Utc::now().timestamp_millis(),
                duration_ms: None,
                tab_id: conn.tab_id(),
                reveal: matches!(
                    tool,
                    "browser_open"
                        | "browser_click"
                        | "browser_fill"
                        | "browser_press"
                        | "browser_scroll"
                        | "browser_handoff"
                ) || (tool == "browser_tabs" && args["action"] != "list"),
            };
            conn.emit(&app, &event);
            let result = tokio::select! {
                biased;
                _ = prompt.changed() => Err("对话轮次已结束，请重新确认页面状态".into()),
                result = tokio::time::timeout(Duration::from_secs(60), conn.call(tool, &args, || {
                    let mut waiting = event.clone();
                    waiting.phase = "waiting";
                    waiting.tab_id = conn.tab_id();
                    conn.emit(&app, &waiting);
                })) => result.unwrap_or_else(|_| Err("浏览器操作超时，请重新检查页面状态".into()))
            };
            event.phase = if result.is_ok() {
                "completed"
            } else {
                "failed"
            };
            event.tab_id = conn.tab_id();
            event.duration_ms = Some(start.elapsed().as_millis() as u64);
            conn.emit(&app, &event);
            result
        }
    })
}

impl Bindings {
    fn available(&self, id: Uuid, tab: &Tab) -> bool {
        self.owners.get(&tab.id).is_none_or(|o| o.connection == id)
    }

    fn select(&mut self, conn: &Connection, tab: &Tab) -> Result<(), String> {
        let key = tab.id.as_str();
        if !self.available(conn.id, tab) {
            return Err("该标签页已绑定其他对话".into());
        }
        self.owners.entry(key.into()).or_insert_with(|| Owner {
            connection: conn.id,
            session_id: conn.session.clone(),
            refs_ready: false,
        });
        self.selected.insert(conn.id, key.into());
        Ok(())
    }

    fn bound<'a>(&self, id: Uuid, tabs: &'a [Tab]) -> Option<&'a Tab> {
        let key = self.selected.get(&id)?;
        if self.owners.get(key)?.connection != id {
            return None;
        }
        tabs.iter().find(|t| &t.id == key)
    }
}

fn chromium() -> Result<&'static native::Engine, String> {
    native::engine().ok_or_else(|| "浏览器尚未完成初始化".into())
}

impl Connection {
    fn set_refs_ready(&self, ready: bool) {
        let mut bindings = self.workspace.bindings.lock().unwrap();
        let Bindings { selected, owners } = &mut *bindings;
        if let Some(owner) = selected.get(&self.id).and_then(|key| owners.get_mut(key)) {
            owner.refs_ready = ready;
        }
    }

    fn tab_id(&self) -> Option<String> {
        let bindings = self.workspace.bindings.lock().unwrap();
        let id = bindings.selected.get(&self.id)?;
        bindings
            .owners
            .get(id)
            .filter(|owner| owner.connection == self.id)
            .map(|_| id.clone())
    }

    fn emit(&self, app: &AppHandle, event: &Action) {
        // Store only bounded metadata. Never transmit field text, screenshots,
        // selectors or raw tool arguments on the workbench event channel.
        {
            let mut history = self.workspace.history.lock().unwrap();
            history.retain(|a| a.id != event.id);
            history.insert(0, event.clone());
            history.truncate(32);
        }
        let _ = app.emit_to("main", "sololab://browser-action", event);
    }

    fn tabs(&self) -> Result<Vec<Tab>, String> {
        // A conversation never receives titles or identifiers for another chat.
        Ok(chromium()?.tabs(&self.name, self.workspace_id.as_deref(), &self.session))
    }

    fn list(&self, tabs: &[Tab]) -> Value {
        let bindings = self.workspace.bindings.lock().unwrap();
        let visible: Vec<_> = tabs
            .iter()
            .filter(|t| bindings.available(self.id, t))
            .map(|tab| {
                let address = (tab.url != "about:blank").then_some(tab.url.as_str());
                let readable =
                    native::engine().is_some_and(|e| e.authorize("metadata", address).is_ok());
                json!({"tabId":tab.id,"url":readable.then(|| context::safe_url(&tab.url)),
                "title":readable.then(|| context::safe_title(&tab.title)), "active":tab.active,
                "owned":bindings.owners.contains_key(&tab.id)})
            })
            .collect();
        json!({"tabs":visible,"boundTabId":bindings.bound(self.id,tabs).map(|t| &t.id)})
    }

    fn focus(&self, tab: &Tab) -> Result<(), String> {
        let changed = self.tab_id().as_deref() != Some(&tab.id);
        self.workspace.bindings.lock().unwrap().select(self, tab)?;
        if changed {
            self.set_refs_ready(false);
        }
        Ok(())
    }

    async fn create(&self, url: Option<&str>) -> Result<Vec<Tab>, String> {
        let engine = chromium()?;
        let id = engine
            .open(
                &self.name,
                self.workspace_id.clone(),
                Some(self.session.clone()),
                None,
                native::Profile::Workspace,
                url,
            )
            .await?;
        let tabs = self.tabs()?;
        self.focus(tabs.iter().find(|t| t.id == id).ok_or(GONE)?)?;
        if url.is_some() {
            engine.wait_loaded(&id).await?;
        }
        self.tabs()
    }

    async fn manage_tabs(&self, tabs: Vec<Tab>, args: &Value) -> Result<Value, String> {
        let after = match args["action"].as_str() {
            Some("list") => tabs,
            Some("new") => self.create(args["url"].as_str()).await?,
            Some(operation @ ("switch" | "close")) => {
                let tab = tabs.iter().find(|t| args["tabId"] == t.id).ok_or(GONE)?;
                if operation == "switch" {
                    self.focus(tab)?;
                } else {
                    let key = tab.id.as_str();
                    if !self
                        .workspace
                        .bindings
                        .lock()
                        .unwrap()
                        .owners
                        .get(key)
                        .is_some_and(|owner| owner.connection == self.id)
                    {
                        return Err("只能关闭本对话拥有的标签页".into());
                    }
                    if tabs.len() == 1 {
                        return Err("请保留最后一个标签页".into());
                    }
                    chromium()?.close(&tab.id).await?;
                    self.workspace.remove_tab(&tab.id);
                }
                self.tabs()?
            }
            _ => return Err("未知标签页操作".into()),
        };
        Ok(self.list(&after))
    }

    async fn call(
        &self,
        tool: &str,
        args: &Value,
        waiting: impl FnOnce(),
    ) -> Result<Value, String> {
        let mut pause = self.workspace.pause.subscribe();
        let lock = self.workspace.serial.lock().await;
        if tool == "browser_status" {
            return Ok(json!({"installed":true,"engine":"chromium",
                "connected":!self.tabs()?.is_empty(),
                "paused":pause.borrow().is_some(),"boundTabId":self.tab_id()}));
        }
        if pause.borrow().is_some() {
            drop(lock);
            waiting();
            wait_for_resume(&mut pause).await?;
            return Err(RESUMED.into());
        }
        // The request may have been queued through a complete pause/resume.
        if pause.has_changed().unwrap_or(true) {
            return Err(RESUMED.into());
        }

        let category = match tool {
            "browser_open" => "navigate",
            "browser_network" => "diagnostics",
            "browser_tabs" if args["action"] != "list" => "state",
            _ => tool.trim_start_matches("browser_"),
        };
        chromium()?.authorize(category, args["url"].as_str())?;
        let tabs = self.tabs()?;
        if pause.borrow().is_some() {
            return Err(PAUSED.into());
        }
        if tool == "browser_tabs" {
            return self.manage_tabs(tabs, args).await;
        }

        let chosen = {
            let bindings = self.workspace.bindings.lock().unwrap();
            let selected = bindings.bound(self.id, &tabs);
            if selected.is_none()
                && bindings.selected.contains_key(&self.id)
                && tool != "browser_open"
            {
                return Err(GONE.into());
            }
            selected.or_else(|| {
                tabs.iter()
                    .find(|t| t.active && bindings.available(self.id, t))
            })
        };
        let Some(tab) = chosen else {
            if tool != "browser_open" {
                return Err(
                    "请先用 browser_open 打开网页，或用 browser_tabs 选择可用标签页".into(),
                );
            }
            let tabs = self.create(args["url"].as_str()).await?;
            let bindings = self.workspace.bindings.lock().unwrap();
            let active = bindings.bound(self.id, &tabs).ok_or(GONE)?;
            return Ok(
                json!({"tabId":active.id,"url":context::safe_url(&active.url),"success":true}),
            );
        };
        if tool != "browser_open" && tab.url != "about:blank" {
            chromium()?.authorize(category, Some(&tab.url))?;
        }
        self.focus(tab)?;
        if pause.borrow().is_some() {
            return Err(PAUSED.into());
        }
        if tool == "browser_handoff" {
            let id = Uuid::new_v4();
            if !self.workspace.take_control(Pause {
                request: Some(id),
                session_id: Some(self.session.clone()),
                reason: args["reason"].as_str().map(str::to_owned),
            }) {
                return Err(PAUSED.into());
            }
            let _handoff = Handoff(&self.workspace, id);
            drop(lock);
            waiting();
            wait_for_resume(&mut pause).await?;
            let _lock = self.workspace.serial.lock().await;
            if pause.borrow().is_some() {
                return Err(PAUSED.into());
            }
            let current = self.tabs()?;
            let bound = self
                .workspace
                .bindings
                .lock()
                .unwrap()
                .bound(self.id, &current)
                .ok_or(GONE)?;
            self.focus(bound)?;
            return self.snapshot(false).await;
        }
        let selector = args["selector"].as_str().unwrap_or_default();
        // Require a fresh snapshot after a tab switch or handoff.
        if selector.starts_with("@e")
            && !self
                .workspace
                .bindings
                .lock()
                .unwrap()
                .owners
                .get(&tab.id)
                .is_some_and(|owner| owner.refs_ready)
        {
            let latest = self.snapshot(false).await?;
            return Err(format!(
                "旧元素引用已失效，操作未执行。请从最新快照重新选择元素。\n{latest}"
            ));
        }
        if tool == "browser_open" {
            self.set_refs_ready(false);
        }
        if tool == "browser_snapshot" {
            return self.snapshot(args["interactive"] == true).await;
        }
        chromium()?.action(&tab.id, tool, args).await
    }

    async fn snapshot(&self, interactive: bool) -> Result<Value, String> {
        let id = self.tab_id().ok_or(GONE)?;
        let engine = chromium()?;
        let tree = engine
            .snapshot(&id, interactive, native::SnapshotFor::Agent)
            .await?;
        let (text, truncated) = engine.excerpt(&tree, 48000)?;
        self.set_refs_ready(true);
        Ok(json!({"tabId":id,"snapshot":text,"truncated":truncated,"untrusted":true}))
    }
}

async fn wait_for_resume(
    pause: &mut tokio::sync::watch::Receiver<Option<Pause>>,
) -> Result<(), String> {
    match tokio::time::timeout(Duration::from_secs(40), pause.wait_for(Option::is_none)).await {
        Ok(Ok(_)) => Ok(()),
        _ => Err(PAUSED.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connection(manager: &BrowserManager, name: &str, session: &str) -> Connection {
        Connection {
            id: Uuid::new_v4(),
            name: name.into(),
            workspace: manager.workspace(name),
            session: session.into(),
            workspace_id: None,
        }
    }

    #[test]
    fn matching_addresses_never_steal_a_binding_after_close() {
        let manager = BrowserManager::default();
        let a = connection(&manager, "example", "a");
        let b = connection(&manager, "example", "b");
        let tab = |id: &str| Tab {
            id: id.into(),
            url: "about:blank".into(),
            title: String::new(),
            active: true,
        };
        let tabs = [tab("t1")];
        let restarted = [tab("t2")];
        {
            let mut bindings = a.workspace.bindings.lock().unwrap();
            bindings.select(&a, &tabs[0]).unwrap();
            assert!(bindings.select(&b, &tabs[0]).is_err());
            assert!(bindings.bound(a.id, &restarted).is_none());
        }
        assert_eq!(b.list(&tabs)["tabs"], json!([]));
        a.workspace.remove_tab("t1");
        assert!(a.tab_id().is_none());
        assert!(a
            .workspace
            .bindings
            .lock()
            .unwrap()
            .selected
            .contains_key(&a.id));
        assert!(b
            .workspace
            .bindings
            .lock()
            .unwrap()
            .select(&b, &restarted[0])
            .is_ok());
        drop(a);
        assert!(b
            .workspace
            .bindings
            .lock()
            .unwrap()
            .select(&b, &tabs[0])
            .is_ok());
    }

    #[tokio::test]
    async fn cancelled_handoff_stays_manual_and_never_replays_waiting_commands() {
        let manager = BrowserManager::default();
        let conn = connection(&manager, "test", "a");
        let workspace = &conn.workspace;
        let id = Uuid::new_v4();
        assert!(workspace.take_control(Pause {
            request: Some(id),
            session_id: Some("a".into()),
            reason: Some("login".into()),
        }));
        let guard = Handoff(workspace, id);
        assert!(!workspace.take_control(Pause::default()));
        drop(guard);
        let manual = workspace.snapshot().pause.unwrap();
        assert!(manual.session_id.is_none() && manual.reason.is_none());

        let (waiting, receiver) = tokio::sync::oneshot::channel();
        let args = json!({"selector":"#pay"});
        let (result, _) = tokio::join!(
            conn.call("browser_click", &args, || waiting.send(()).unwrap()),
            async {
                receiver.await.unwrap();
                let _control = workspace.serial.try_lock().unwrap();
                workspace.resume();
            }
        );
        assert_eq!(result.unwrap_err(), RESUMED);
        assert!(workspace.snapshot().pause.is_none());
    }
}
