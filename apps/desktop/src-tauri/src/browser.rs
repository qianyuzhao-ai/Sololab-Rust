use serde::{Deserialize, Serialize};
use std::{cell::RefCell, collections::HashMap, rc::Rc};
use tauri::{Url, Window};
#[cfg(target_os = "macos")]
use wry::WebViewExtMacOS;
use wry::{
    dpi::{LogicalPosition, LogicalSize},
    NewWindowResponse, Rect, WebView, WebViewBuilder,
};

// Native views are main-thread only. These are standalone Wry children, with
// no Tauri initialization scripts, app protocols or IPC handler.
thread_local! {
    static PAGES: RefCell<HashMap<u32, Rc<Page>>> = RefCell::new(HashMap::new());
}

pub fn close_all() {
    PAGES.with_borrow_mut(HashMap::clear);
}

#[derive(Deserialize)]
pub struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl Bounds {
    fn rect(&self) -> Rect {
        Rect {
            position: LogicalPosition::new(self.x, self.y).into(),
            size: LogicalSize::new(self.width.max(1), self.height.max(1)).into(),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Navigate { url: String },
    Show { bounds: Bounds },
    Hide,
    Close,
    Status,
    Back,
    Forward,
    Reload,
    Stop,
    Zoom { factor: f64 },
    Find { text: String, backwards: bool },
    Print,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    url: String,
    title: String,
    loading: bool,
    back: bool,
    forward: bool,
    popup: Option<String>,
    notice: Option<String>,
    #[serde(skip)]
    previous_url: Option<String>,
}

struct Page {
    view: WebView,
    state: Rc<RefCell<Status>>,
}

fn allowed(url: &str) -> bool {
    Url::parse(url).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

#[cfg(target_os = "macos")]
fn save_download(_url: String, destination: &mut std::path::PathBuf) -> bool {
    use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
    use objc2_foundation::{MainThreadMarker, NSString};
    let Some(mtm) = MainThreadMarker::new() else {
        return false;
    };
    let panel = NSSavePanel::savePanel(mtm);
    if let Some(name) = destination.file_name() {
        panel.setNameFieldStringValue(&NSString::from_str(&name.to_string_lossy()));
    }
    if panel.runModal() != NSModalResponseOK {
        return false;
    }
    let Some(path) = panel.URL().and_then(|url| url.to_file_path()) else {
        return false;
    };
    *destination = path;
    true
}

impl Page {
    fn new(window: &Window) -> Result<Self, String> {
        let state = Rc::new(RefCell::new(Status::default()));
        let popup = state.clone();
        let title = state.clone();
        let load = state.clone();
        let builder = WebViewBuilder::new()
            .with_visible(false)
            .with_focused(false)
            .with_back_forward_navigation_gestures(true)
            .with_navigation_handler(|url| allowed(&url) || url == "about:blank")
            .with_new_window_req_handler(move |url, _| {
                if allowed(&url) {
                    popup.borrow_mut().popup = Some(url);
                }
                NewWindowResponse::Deny
            })
            .with_document_title_changed_handler(move |value| {
                title.borrow_mut().title = value.chars().take(256).collect();
            })
            .with_on_page_load_handler(move |event, _| {
                let mut state = load.borrow_mut();
                state.loading = matches!(event, wry::PageLoadEvent::Started);
                state.previous_url = None;
            });
        #[cfg(target_os = "macos")]
        let builder = {
            let downloads = state.clone();
            builder
                .with_download_started_handler(save_download)
                .with_download_completed_handler(move |_, _, ok| {
                    downloads.borrow_mut().notice = Some(
                        if ok {
                            "下载完成"
                        } else {
                            "下载未完成"
                        }
                        .into(),
                    );
                })
        };
        let view = builder.build_as_child(window).map_err(|e| e.to_string())?;
        Ok(Self { view, state })
    }

    fn status(&self) -> Status {
        let mut state = self.state.borrow_mut();
        #[cfg(target_os = "macos")]
        // SAFETY: commands and native callbacks run on WebKit's main thread.
        unsafe {
            state.loading = self.view.webview().isLoading();
        }
        // WebKit restores the previous URL after a failed provisional load.
        // No page-load event fires in that case.
        let url = self.view.url().unwrap_or_default();
        if !state.loading && state.previous_url.take().as_ref() == Some(&url) {
            state.notice = Some("无法打开新网址，已保留原页面".into());
        }
        Status {
            url,
            title: state.title.clone(),
            loading: state.loading,
            back: self.view.can_go_back().unwrap_or(false),
            forward: self.view.can_go_forward().unwrap_or(false),
            popup: state.popup.take(),
            notice: state.notice.take(),
            ..Default::default()
        }
    }

    fn find(&self, text: &str, backwards: bool) -> wry::Result<()> {
        #[cfg(target_os = "macos")]
        {
            use objc2_foundation::{MainThreadMarker, NSString};
            use objc2_web_kit::{WKFindConfiguration, WKFindResult};
            let state = self.state.clone();
            let done = block2::RcBlock::new(move |result: std::ptr::NonNull<WKFindResult>| {
                // SAFETY: WebKit supplies a live result for this callback.
                if !unsafe { result.as_ref().matchFound() } {
                    state.borrow_mut().notice = Some("未找到匹配文字".into());
                }
            });
            // SAFETY: WKFindConfiguration and WKWebView are used on the main thread.
            unsafe {
                let config = WKFindConfiguration::new(MainThreadMarker::new().unwrap());
                config.setBackwards(backwards);
                config.setWraps(true);
                self.view
                    .webview()
                    .findString_withConfiguration_completionHandler(
                        &NSString::from_str(text),
                        Some(&config),
                        &done,
                    );
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        self.view.evaluate_script(&format!(
            "window.find({},false,{backwards},true)",
            serde_json::to_string(text).unwrap()
        ))
    }

    fn apply(&self, action: Action) -> wry::Result<()> {
        match action {
            Action::Show { bounds } => {
                self.view.set_bounds(bounds.rect())?;
                self.view.set_visible(true)
            }
            Action::Hide => self.view.set_visible(false),
            Action::Navigate { url } => {
                #[cfg(target_os = "macos")]
                {
                    self.state.borrow_mut().previous_url =
                        self.view.url().ok().filter(|old| old != &url);
                }
                self.view.load_url(&url)
            }
            Action::Back => self.view.go_back(),
            Action::Forward => self.view.go_forward(),
            Action::Reload => self.view.reload(),
            Action::Stop => {
                #[cfg(target_os = "macos")]
                // SAFETY: the webview belongs to this main thread.
                unsafe {
                    self.view.webview().stopLoading();
                }
                #[cfg(not(target_os = "macos"))]
                self.view.evaluate_script("window.stop()")?;
                let mut state = self.state.borrow_mut();
                state.loading = false;
                state.previous_url = None;
                Ok(())
            }
            Action::Zoom { factor } => self.view.zoom(factor.clamp(0.5, 2.0)),
            Action::Find { text, backwards } => self.find(&text, backwards),
            Action::Print => self.view.print(),
            Action::Close | Action::Status => Ok(()),
        }
    }
}

fn dispatch(window: &Window, id: u32, action: Action) -> Result<Option<Status>, String> {
    if matches!(action, Action::Close) {
        PAGES.with_borrow_mut(|pages| pages.remove(&id));
        return Ok(None);
    }
    if let Action::Navigate { url } = &action {
        if !allowed(url) {
            return Err("仅支持不含账号密码的 HTTP 或 HTTPS 网址".into());
        }
        if !PAGES.with_borrow(|pages| pages.contains_key(&id)) {
            let page = Rc::new(Page::new(window)?);
            PAGES.with_borrow_mut(|pages| pages.insert(id, page));
        }
    }
    // Native dialogs may pump the event loop and re-enter this function.
    let Some(page) = PAGES.with_borrow(|pages| pages.get(&id).cloned()) else {
        return Ok(None);
    };
    if matches!(action, Action::Status) {
        return Ok(Some(page.status()));
    }
    page.apply(action).map_err(|e| e.to_string())?;
    Ok(None)
}

#[tauri::command]
pub async fn browser_action(
    window: Window,
    id: u32,
    action: Action,
) -> Result<Option<Status>, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = send.send(dispatch(&parent, id, action));
        })
        .map_err(|e| e.to_string())?;
    receive.await.map_err(|_| "浏览器窗口已关闭".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_limits_navigation_to_web_pages() {
        assert!(allowed("http://localhost:5173/foo"));
        assert!(allowed("https://example.org"));
        for url in [
            "file:///etc/hosts",
            "tauri://localhost",
            "javascript:alert(1)",
            "data:text/html,hello",
            "https://user:pass@example.org",
        ] {
            assert!(!allowed(url));
        }
    }
}
