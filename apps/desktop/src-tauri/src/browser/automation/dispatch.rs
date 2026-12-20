use super::{tools, Action, Bindings, Owner, Pause, Workspace};
#[cfg(sololab_chromium)]
use crate::browser::native;
use crate::browser::{
    connected_stream_port, context, parse_snapshot_text, parse_tab_list, run_cli_json, screenshot,
    AgentBrowserManager, BrowserTabInfo as Tab,
};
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
    let workspace = app.state::<AgentBrowserManager>().workspace(&name);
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
            let manager = app.state::<AgentBrowserManager>();
            let mut prompt = host
                .session_manager
                .active_prompt(&conn.session)
                .ok_or("仅当前对话轮次可以操作浏览器")?;
            let args = tools::arguments(&params)?;
            let tool = params["name"].as_str().ok_or("缺少工具名称")?;
            manager.sync_security_env(&host);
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
                result = tokio::time::timeout(Duration::from_secs(60), conn.call(&manager, tool, &args, || {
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

fn target(tab: &Tab) -> Result<&str, String> {
    tab.target_id
        .as_deref()
        .filter(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_alphanumeric()))
        .ok_or_else(|| "缺少稳定的标签页标识，请升级 agent-browser".to_owned())
}

impl Bindings {
    fn available(&self, id: Uuid, tab: &Tab) -> bool {
        target(tab).is_ok_and(|key| self.owners.get(key).is_none_or(|o| o.connection == id))
    }

    fn select(&mut self, conn: &Connection, tab: &Tab) -> Result<(), String> {
        let key = target(tab)?;
        if !self.available(conn.id, tab) {
            return Err("该标签页已绑定其他对话".into());
        }
        self.owners.entry(key.into()).or_insert_with(|| Owner {
            connection: conn.id,
            session_id: conn.session.clone(),
            tab_id: tab.id.clone(),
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
        tabs.iter().find(|t| t.target_id.as_ref() == Some(key))
    }
}

fn native_enabled() -> bool {
    #[cfg(sololab_chromium)]
    {
        native::engine().is_some()
    }
    #[cfg(not(sololab_chromium))]
    {
        false
    }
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
        bindings
            .owners
            .get(bindings.selected.get(&self.id)?)
            .map(|owner| owner.tab_id.clone())
    }

    fn emit(&self, app: &AppHandle, event: &Action) {
        // Store only bounded metadata. Never transmit field text, screenshots,
        // selectors or raw CLI arguments on the workbench event channel.
        {
            let mut history = self.workspace.history.lock().unwrap();
            history.retain(|a| a.id != event.id);
            history.insert(0, event.clone());
            history.truncate(32);
        }
        let _ = app.emit_to("main", "sololab://browser-action", event);
    }

    async fn tabs(&self, manager: &AgentBrowserManager) -> Result<Vec<Tab>, String> {
        #[cfg(sololab_chromium)]
        if let Some(engine) = native::engine() {
            // This list is scoped to one conversation. Never prune bindings
            // for other conversations with a partial list.
            return Ok(engine.tabs(&self.name, self.workspace_id.as_deref(), &self.session));
        }
        let tabs = parse_tab_list(&run_cli_json(manager, &self.name, &["tab"]).await?);
        if tabs.is_empty() {
            return Err("无法读取标签页，请检查 agent-browser 版本".into());
        }
        for tab in &tabs {
            target(tab)?;
        }
        self.workspace.sync_tabs(&tabs);
        Ok(tabs)
    }

    fn list(&self, tabs: &[Tab]) -> Value {
        let bindings = self.workspace.bindings.lock().unwrap();
        let visible: Vec<_> = tabs
            .iter()
            .filter(|t| bindings.available(self.id, t))
            .map(|tab| {
                json!({"tabId":tab.id,"url":context::safe_url(&tab.url),
                "title":context::safe_title(&tab.title), "active":tab.active,
                "owned":bindings.owners.contains_key(target(tab).unwrap())})
            })
            .collect();
        json!({"tabs":visible,"boundTabId":bindings.bound(self.id,tabs).map(|t| &t.id)})
    }

    async fn focus(&self, manager: &AgentBrowserManager, tab: &Tab) -> Result<(), String> {
        let key = target(tab)?;
        if !self
            .workspace
            .bindings
            .lock()
            .unwrap()
            .available(self.id, tab)
        {
            return Err("该标签页已绑定其他对话".into());
        }
        if native_enabled() {
            let changed = self.tab_id().as_deref() != Some(&tab.id);
            self.workspace.bindings.lock().unwrap().select(self, tab)?;
            if changed {
                self.set_refs_ready(false);
            }
            return Ok(());
        }
        if !tab.active {
            let switched = run_cli_json(manager, &self.name, &["tab", key]).await?;
            if switched["targetId"] != key {
                return Err(GONE.into());
            }
        }
        self.workspace.bindings.lock().unwrap().select(self, tab)
    }

    async fn create(
        &self,
        manager: &AgentBrowserManager,
        url: Option<&str>,
    ) -> Result<Vec<Tab>, String> {
        #[cfg(sololab_chromium)]
        if let Some(engine) = native::engine() {
            let id = engine
                .open(
                    &self.name,
                    self.workspace_id.clone(),
                    Some(self.session.clone()),
                    None,
                    url,
                )
                .await?;
            let tabs = self.tabs(manager).await?;
            let tab = tabs.iter().find(|t| t.id == id).ok_or(GONE)?;
            self.focus(manager, tab).await?;
            if url.is_some() {
                engine.wait_loaded(&id).await?;
            }
            return self.tabs(manager).await;
        }
        let mut command = vec!["tab", "new"];
        if let Some(url) = url {
            command.push(url);
        }
        let new = run_cli_json(manager, &self.name, &command).await?;
        let tabs = self.tabs(manager).await?;
        let tab = tabs
            .iter()
            .find(|t| new["targetId"] == t.target_id.as_deref().unwrap())
            .ok_or(GONE)?;
        self.focus(manager, tab).await?;
        Ok(tabs)
    }

    async fn manage_tabs(
        &self,
        manager: &AgentBrowserManager,
        tabs: Vec<Tab>,
        args: &Value,
    ) -> Result<Value, String> {
        let after = match args["action"].as_str() {
            Some("list") => tabs,
            Some("new") => self.create(manager, args["url"].as_str()).await?,
            Some(operation @ ("switch" | "close")) => {
                let tab = tabs.iter().find(|t| args["tabId"] == t.id).ok_or(GONE)?;
                if operation == "switch" {
                    self.focus(manager, tab).await?;
                } else {
                    let key = target(tab)?;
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
                    #[cfg(sololab_chromium)]
                    if let Some(engine) = native::engine() {
                        engine.close(&tab.id).await?;
                        self.workspace.remove_tab(&tab.id);
                        return Ok(self.list(&self.tabs(manager).await?));
                    }
                    run_cli_json(manager, &self.name, &["tab", "close", key]).await?;
                }
                self.tabs(manager).await?
            }
            _ => return Err("未知标签页操作".into()),
        };
        Ok(self.list(&after))
    }

    async fn call(
        &self,
        manager: &AgentBrowserManager,
        tool: &str,
        args: &Value,
        waiting: impl FnOnce(),
    ) -> Result<Value, String> {
        let mut pause = self.workspace.pause.subscribe();
        let lock = self.workspace.serial.lock().await;
        if tool == "browser_status" {
            #[cfg(sololab_chromium)]
            if let Some(engine) = native::engine() {
                return Ok(json!({"installed":true,"engine":"chromium",
                    "connected":!engine.tabs(&self.name,self.workspace_id.as_deref(),&self.session).is_empty(),
                    "paused":pause.borrow().is_some(),"boundTabId":self.tab_id()}));
            }
            return Ok(
                json!({"installed":sololab_env::browser::resolve_agent_browser_binary().is_some(),
                "connected":connected_stream_port(manager,&self.name).await.is_some(),
                "paused":pause.borrow().is_some(), "boundTabId":self.tab_id()}),
            );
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

        if !native_enabled() {
            manager.track_session(&self.name);
        }
        let tabs = self.tabs(manager).await?;
        if pause.borrow().is_some() {
            return Err(PAUSED.into());
        }
        if tool == "browser_tabs" {
            return self.manage_tabs(manager, tabs, args).await;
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
                tabs.iter().find(|t| {
                    t.active
                        && bindings.available(self.id, t)
                        && (native_enabled() || tool != "browser_open" || t.url == "about:blank")
                })
            })
        };
        let Some(tab) = chosen else {
            if tool != "browser_open" {
                return Err(
                    "请先用 browser_open 打开网页，或用 browser_tabs 选择可用标签页".into(),
                );
            }
            let tabs = self.create(manager, args["url"].as_str()).await?;
            let bindings = self.workspace.bindings.lock().unwrap();
            let active = bindings.bound(self.id, &tabs).ok_or(GONE)?;
            return Ok(
                json!({"tabId":active.id,"url":context::safe_url(&active.url),"success":true}),
            );
        };
        self.focus(manager, tab).await?;
        if pause.borrow().is_some() {
            return Err(PAUSED.into());
        }
        if tool == "browser_handoff" {
            let id = Uuid::new_v4();
            if !self.workspace.take_control(Pause {
                request: Some(id),
                session_id: Some(self.session.clone()),
                reason: args["reason"].as_str().map(str::to_owned),
            })? {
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
            let current = self.tabs(manager).await?;
            let bound = self
                .workspace
                .bindings
                .lock()
                .unwrap()
                .bound(self.id, &current)
                .ok_or(GONE)?;
            self.focus(manager, bound).await?;
            return self.snapshot(manager, false).await;
        }
        let selector = args["selector"].as_str().unwrap_or_default();
        // agent-browser invalidates @eN references on a tab switch. Re-read
        // under the same lock but leave the choice of a new target to the agent.
        if selector.starts_with("@e")
            && !self
                .workspace
                .bindings
                .lock()
                .unwrap()
                .owners
                .get(target(tab)?)
                .is_some_and(|owner| owner.refs_ready)
        {
            let latest = self.snapshot(manager, false).await?;
            return Err(format!(
                "旧元素引用已失效，操作未执行。请从最新快照重新选择元素。\n{latest}"
            ));
        }
        if tool == "browser_open" {
            self.set_refs_ready(false);
        }
        #[cfg(sololab_chromium)]
        if let Some(engine) = native::engine() {
            if tool == "browser_snapshot" {
                return self.snapshot(manager, args["interactive"] == true).await;
            }
            return engine.action(&tab.id, tool, args).await;
        }
        let pixels = args["pixels"].as_u64().unwrap_or(600).to_string();
        let command = match tool {
            "browser_open" => vec!["open", args["url"].as_str().unwrap()],
            "browser_click" => vec!["click", "--", selector],
            "browser_fill" => vec!["fill", selector, "--", args["text"].as_str().unwrap()],
            "browser_press" => vec!["press", "--", args["key"].as_str().unwrap()],
            "browser_scroll" => vec!["scroll", args["direction"].as_str().unwrap(), &pixels],
            "browser_wait" => vec!["wait", selector, "--timeout", "8000"],
            "browser_snapshot" => return self.snapshot(manager, args["interactive"] == true).await,
            "browser_screenshot" => {
                return screenshot(manager, &self.name, false, Some(5 * 1024 * 1024))
                    .await
                    .map(|capture| json!(capture))
            }
            "browser_console" | "browser_network" => {
                let source = if tool == "browser_console" {
                    context::Source::Console
                } else {
                    context::Source::Network
                };
                return context::diagnostics(
                    manager,
                    &self.name,
                    source,
                    args["errorsOnly"] == true,
                    None,
                )
                .await;
            }
            _ => return Err("未知浏览器工具".into()),
        };
        run_cli_json(manager, &self.name, &command).await?;
        let after = self.tabs(manager).await?;
        let active = after.iter().find(|t| t.active).ok_or(GONE)?;
        if active.target_id != tab.target_id {
            if !matches!(tool, "browser_click" | "browser_press")
                || tabs.iter().any(|t| t.target_id == active.target_id)
            {
                return Err("操作期间活动标签页发生变化，请重新检查页面".into());
            }
            // A foreground popup created by the action belongs to the same conversation.
            self.workspace
                .bindings
                .lock()
                .unwrap()
                .select(self, active)?;
        }
        Ok(json!({"tabId":active.id,"url":context::safe_url(&active.url),"success":true}))
    }

    async fn snapshot(
        &self,
        manager: &AgentBrowserManager,
        interactive: bool,
    ) -> Result<Value, String> {
        #[cfg(sololab_chromium)]
        if let Some(engine) = native::engine() {
            let id = self.tab_id().ok_or(GONE)?;
            let tree = engine.snapshot(&id, interactive, true).await?;
            return Ok(self.snapshot_result(&tree));
        }
        let args: &[&str] = if interactive {
            &["snapshot", "-i", "-c"]
        } else {
            &["snapshot", "-c"]
        };
        let result = run_cli_json(manager, &self.name, args).await?;
        Ok(self.snapshot_result(&parse_snapshot_text(&result)))
    }

    fn snapshot_result(&self, tree: &str) -> Value {
        self.set_refs_ready(true);
        let mut chars = tree.chars();
        let text: String = chars.by_ref().take(48000).collect();
        json!({"tabId":self.tab_id(),"snapshot":text,"truncated":chars.next().is_some(),"untrusted":true})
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

    fn connection(manager: &AgentBrowserManager, name: &str, session: &str) -> Connection {
        Connection {
            id: Uuid::new_v4(),
            name: name.into(),
            workspace: manager.workspace(name),
            session: session.into(),
            workspace_id: None,
        }
    }

    #[test]
    fn a_recycled_tab_label_never_steals_a_binding() {
        let manager = AgentBrowserManager::default();
        let a = connection(&manager, "example", "a");
        let b = connection(&manager, "example", "b");
        let tabs = parse_tab_list(&json!([{"tabId":"t1","targetId":"abc"}]));
        let restarted = parse_tab_list(&json!([{"tabId":"t1","targetId":"def"}]));
        {
            let mut bindings = a.workspace.bindings.lock().unwrap();
            bindings.select(&a, &tabs[0]).unwrap();
            assert!(bindings.select(&b, &tabs[0]).is_err());
            assert!(bindings.bound(a.id, &restarted).is_none());
        }
        assert_eq!(b.list(&tabs)["tabs"], json!([]));
        a.workspace.sync_tabs(&restarted);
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
        let manager = AgentBrowserManager::default();
        let conn = connection(&manager, "test", "a");
        let workspace = &conn.workspace;
        let id = Uuid::new_v4();
        assert!(workspace
            .take_control(Pause {
                request: Some(id),
                session_id: Some("a".into()),
                reason: Some("login".into()),
            })
            .unwrap());
        let guard = Handoff(workspace, id);
        assert!(!workspace.take_control(Pause::default()).unwrap());
        drop(guard);
        assert!(workspace.marker().exists());
        let manual = workspace.snapshot().pause.unwrap();
        assert!(manual.session_id.is_none() && manual.reason.is_none());

        let (waiting, receiver) = tokio::sync::oneshot::channel();
        let args = json!({"selector":"#pay"});
        let (result, _) = tokio::join!(
            conn.call(&manager, "browser_click", &args, || waiting
                .send(())
                .unwrap()),
            async {
                receiver.await.unwrap();
                let _control = workspace.serial.try_lock().unwrap();
                workspace.resume().unwrap();
            }
        );
        assert_eq!(result.unwrap_err(), RESUMED);
        assert!(!workspace.marker().exists());
        assert!(workspace.snapshot().pause.is_none());
    }

    #[tokio::test]
    #[ignore = "requires local agent-browser and Chrome"]
    async fn browser_sessions_route_handoff_and_inspect_real_pages() {
        use futures_util::FutureExt;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        fn button_ref(tree: &Value) -> String {
            let line = tree["snapshot"]
                .as_str()
                .unwrap()
                .lines()
                .find(|line| line.contains("button"))
                .unwrap();
            let token = line
                .split_once("[ref=")
                .unwrap()
                .1
                .split(']')
                .next()
                .unwrap();
            format!("@{token}")
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                tokio::spawn(async move {
                    let mut bytes = [0u8; 4096];
                    let _ = socket.read(&mut bytes).await;
                    let _ = socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n<!doctype html><style>button{width:100px;height:100px}</style><button id='btn' onclick='this.textContent=location.pathname'>Go</button><input id='field'><script>console.warn('test warning')</script>").await;
                });
            }
        });
        let manager = AgentBrowserManager::default();
        let name = format!("sololab-test-{}", Uuid::new_v4());
        let a = connection(&manager, &name, "a");
        let b = connection(&manager, &name, "b");
        let result = std::panic::AssertUnwindSafe(async {
            let url_one = json!({"url":format!("{origin}/one")});
            let url_two = json!({"url":format!("{origin}/two")});
            let reason = json!({"reason":"test"});
            let (first, second) = tokio::join!(
                a.call(&manager, "browser_open", &url_one, || {}),
                b.call(&manager, "browser_open", &url_two, || {})
            );
            let first = first?;
            let second = second?;
            assert_eq!(first["tabId"], a.tab_id().unwrap());
            assert_eq!(second["tabId"], b.tab_id().unwrap());
            assert!(second["tabs"].is_null());
            assert_ne!(a.tab_id(), b.tab_id());
            let empty = json!({});
            let tree = a.call(&manager, "browser_snapshot", &empty, || {}).await?;
            let first_ref = button_ref(&tree);
            b.call(&manager, "browser_snapshot", &empty, || {}).await?;
            let stale = a
                .call(
                    &manager,
                    "browser_click",
                    &json!({"selector":first_ref}),
                    || {},
                )
                .await
                .unwrap_err();
            assert!(stale.contains("操作未执行") && stale.contains("snapshot"));
            assert_eq!(
                run_cli_json(&manager, &name, &["get", "text", "#btn"]).await?["text"],
                "Go"
            );
            let fresh = serde_json::from_str(stale.split_once('\n').unwrap().1).unwrap();
            a.call(
                &manager,
                "browser_click",
                &json!({"selector":button_ref(&fresh)}),
                || {},
            )
            .await?;
            assert_eq!(
                run_cli_json(&manager, &name, &["get", "text", "#btn"]).await?["text"],
                "/one"
            );
            assert!(b
                .call(
                    &manager,
                    "browser_tabs",
                    &json!({"action":"switch","tabId":a.tab_id()}),
                    || {}
                )
                .await
                .is_err());
            let click = json!({"selector":"#btn"});
            let (left, right) = tokio::join!(
                a.call(&manager, "browser_click", &click, || {}),
                b.call(&manager, "browser_click", &click, || {})
            );
            assert_eq!(left?["url"], format!("{origin}/one"));
            assert_eq!(right?["url"], format!("{origin}/two"));
            let (result, _) =
                tokio::join!(a.call(&manager, "browser_handoff", &reason, || {}), async {
                    let mut rx = a.workspace.pause.subscribe();
                    drop(
                        tokio::time::timeout(Duration::from_secs(5), rx.wait_for(Option::is_some))
                            .await
                            .unwrap()
                            .unwrap(),
                    );
                    assert!(a.workspace.serial.try_lock().is_ok());
                    assert!(a.workspace.marker().exists());
                    a.workspace.resume().unwrap();
                    assert!(!a.workspace.marker().exists());
                });
            assert!(result?["snapshot"].as_str().unwrap().contains("/one"));
            assert!(a.workspace.snapshot().pause.is_none());
            a.call(
                &manager,
                "browser_wait",
                &json!({"selector":"#field"}),
                || {},
            )
            .await?;
            a.call(
                &manager,
                "browser_fill",
                &json!({"selector":"#field","text":"--headed"}),
                || {},
            )
            .await?;
            let page = context::Page {
                tab_id: a.tab_id().unwrap(),
                url: format!("{origin}/one"),
            };
            let field = context::inspect(&manager, &name, None, &page).await?;
            assert_eq!(field["sensitive"], true);
            assert!(!field.to_string().contains("--headed"));
            a.call(&manager, "browser_press", &json!({"key":"Tab"}), || {})
                .await?;
            a.call(
                &manager,
                "browser_scroll",
                &json!({"direction":"down"}),
                || {},
            )
            .await?;
            let element = context::inspect(
                &manager,
                &name,
                Some(context::Point { x: 0.02, y: 0.02 }),
                &page,
            )
            .await?;
            assert_eq!(element["selector"], "#btn");
            assert!(!element.to_string().contains("onclick"));
            assert!(a
                .call(&manager, "browser_console", &empty, || {})
                .await?
                .to_string()
                .contains("test warning"));
            assert!(a
                .call(&manager, "browser_network", &empty, || {})
                .await?
                .to_string()
                .contains("/one"));
            assert_eq!(
                a.call(&manager, "browser_screenshot", &empty, || {})
                    .await?["mimeType"],
                "image/png"
            );
            let tab = a.tab_id().unwrap();
            a.call(
                &manager,
                "browser_tabs",
                &json!({"action":"close","tabId":tab}),
                || {},
            )
            .await?;
            assert!(
                context::on_page(&manager, &name, Some(&page), async { Ok(()) })
                    .await
                    .is_err()
            );
            assert!(a
                .call(&manager, "browser_click", &click, || {})
                .await
                .is_err());
            assert!(
                b.call(&manager, "browser_snapshot", &empty, || {}).await?["snapshot"]
                    .as_str()
                    .unwrap()
                    .contains("/two")
            );
            Ok::<(), String>(())
        })
        .catch_unwind()
        .await;
        manager.close_all_sessions().await;
        server.abort();
        result.unwrap().unwrap();
    }
}
