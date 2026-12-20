use super::*;
use crate::browser::{browser_resolve_session, BrowserCommand, BrowserCommandResult};
use serde::Deserialize;
use tauri::{State as TauriState, Window};

fn check(window: &Window) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请在主窗口操作浏览器".into());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Operation {
    Open {
        inspector_id: u32,
        #[serde(default)]
        isolated: bool,
        session_id: Option<String>,
        url: Option<String>,
    },
    Close {
        id: String,
    },
    Bind {
        id: String,
        session_id: String,
    },
    Navigate {
        id: String,
        url: String,
    },
    Back {
        id: String,
    },
    Forward {
        id: String,
    },
    Reload {
        id: String,
    },
    Stop {
        id: String,
    },
    Focus {
        id: String,
    },
    Zoom {
        id: String,
        direction: Zoom,
    },
    Find {
        id: String,
        text: String,
        step: Option<Step>,
    },
    Downloads {
        id: String,
        action: downloads::Action,
    },
    Reopen,
    Library {
        id: String,
        action: library::Action,
    },
    Reference {
        id: String,
        url: String,
        document_id: u64,
        command: BrowserCommand,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Zoom {
    In,
    Out,
    Reset,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Step {
    Next,
    Previous,
}

#[tauri::command]
pub(crate) async fn native_browser(
    window: Window,
    state: TauriState<'_, DesktopHostState>,
    workspace_id: Option<String>,
    operation: Operation,
) -> Result<Value, String> {
    check(&window)?;
    let e = engine().ok_or("浏览器尚未完成初始化")?;
    let owned = |id: &str| -> Result<i32, String> {
        let k = key(id)?;
        if e.page(k)?.workspace_id != workspace_id {
            return Err(GONE.into());
        }
        Ok(k)
    };
    // Closing is also cancellation. Do not queue it behind a slow navigation
    // or require the original project to still be in the sidebar.
    if let Operation::Close { id } = &operation {
        owned(id)?;
        e.close(id).await?;
        return Ok(Value::Null);
    }
    let workspace_name = browser_resolve_session(state, workspace_id.clone())?;
    let workspace = e.workspace(&workspace_name);
    // Only operations that drive the document need the Agent's navigation
    // queue. Find, zoom and local library controls must stay responsive.
    let _lock = match &operation {
        Operation::Focus { .. }
        | Operation::Zoom { .. }
        | Operation::Find { .. }
        | Operation::Downloads { .. }
        | Operation::Reopen
        | Operation::Library { .. } => None,
        _ => Some(workspace.serial.lock().await),
    };
    match operation {
        Operation::Focus { id } => e.send(owned(&id)?, "focus", String::new()).await?,
        Operation::Zoom { id, direction } => {
            let command = match direction {
                Zoom::In => "zoomIn",
                Zoom::Out => "zoomOut",
                Zoom::Reset => "zoomReset",
            };
            e.send(owned(&id)?, command, String::new()).await?;
        }
        Operation::Find { id, text, step } => {
            if text.len() > 4096 {
                return Err("查找文字过长".into());
            }
            let command = match step {
                None => "find",
                Some(Step::Next) => "findNext",
                Some(Step::Previous) => "findPrevious",
            };
            e.send(owned(&id)?, command, text).await?;
        }
        Operation::Reopen => {
            let project = profiles::project_key(&workspace_name, workspace_id.as_deref());
            return Ok(json!(e.reopen(&project)));
        }
        Operation::Downloads { id, action } => return e.downloads(owned(&id)?, action).await,
        Operation::Library { id, action } => {
            let id = owned(&id)?;
            if !e.with_tab(id, |t| t.workspace == workspace_name)? {
                return Err(GONE.into());
            }
            return e.library(id, action);
        }
        Operation::Open {
            inspector_id,
            isolated,
            session_id,
            url,
        } => {
            let id = e
                .open(
                    &workspace_name,
                    workspace_id,
                    session_id,
                    Some(inspector_id),
                    if isolated {
                        Profile::Isolated
                    } else {
                        Profile::Workspace
                    },
                    url.as_deref(),
                )
                .await?;
            return Ok(json!(e.page(key(&id)?)?));
        }
        Operation::Close { .. } => unreachable!(),
        Operation::Bind { id, session_id } => {
            let target = owned(&id)?;
            let page = {
                let mut state = e.state.lock().unwrap();
                let tab = state
                    .tabs
                    .get_mut(&target)
                    .filter(|t| !t.closing && t.workspace == workspace_name)
                    .ok_or(GONE)?;
                if session_id.is_empty() || tab.page.session_id.is_some() || tab.page.isolated {
                    return Err("该网页已关联其他聊天".into());
                }
                tab.page.session_id = Some(session_id);
                tab.page.revision += 1;
                tab.page.clone()
            };
            e.emit("bound", &page);
        }
        Operation::Navigate { id, url } => {
            owned(&id)?;
            e.navigate(&id, &url).await?;
        }
        Operation::Back { id } => e.send(owned(&id)?, "back", String::new()).await?,
        Operation::Forward { id } => e.send(owned(&id)?, "forward", String::new()).await?,
        Operation::Reload { id } => e.send(owned(&id)?, "reload", String::new()).await?,
        Operation::Stop { id } => e.send(owned(&id)?, "stop", String::new()).await?,
        Operation::Reference {
            id,
            url,
            document_id,
            command,
        } => {
            let k = owned(&id)?;
            let assert_page = || {
                let current = e.page(k)?;
                if !allowed(&url) || current.url != url || current.document_id != document_id {
                    return Err("页面已切换，请重新选择".to_owned());
                }
                Ok(())
            };
            assert_page()?;
            let mut result = BrowserCommandResult::default();
            e.tool(&window, k, &url, document_id, command, &mut result)
                .await?;
            assert_page()?;
            return Ok(json!(result));
        }
    }
    Ok(Value::Null)
}

#[derive(Default, Deserialize)]
pub(crate) struct Viewport {
    x: f64,
    bottom: f64,
    width: f64,
    height: f64,
}

// Run synchronously on the main thread to order geometry updates with AppKit
// hit testing. Discard stale resize / hide events from inactive React effects.
#[tauri::command]
pub(crate) fn native_browser_layout(
    window: Window,
    id: String,
    sequence: u64,
    bounds: Option<Viewport>,
    dark: bool,
) -> Result<(), String> {
    check(&window)?;
    let e = engine().ok_or("浏览器尚未完成初始化")?;
    let n = key(&id)?;
    let Viewport {
        x,
        bottom,
        width,
        height,
    } = bounds.unwrap_or_default();
    if ![x, bottom, width, height]
        .iter()
        .all(|v| v.is_finite() && *v >= 0.0 && *v <= 65536.0)
    {
        return Err("无效的网页尺寸".into());
    }
    window
        .run_on_main_thread(move || {
            let mut state = e.state.lock().unwrap();
            if !state.tabs.get(&n).is_some_and(|t| !t.closing) || state.last_layout >= sequence {
                return;
            }
            if width == 0.0 || height == 0.0 {
                if state.visible != Some(n) {
                    return;
                }
                state.visible = None;
            } else {
                state.visible = Some(n);
            }
            state.last_layout = sequence;
            drop(state);
            unsafe { chromium_layout(n, x, bottom, width, height, dark) }
        })
        .map_err(|e| e.to_string())
}
