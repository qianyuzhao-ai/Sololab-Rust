//! DevTools messages never leave the application. Resolve a reply by both
//! browser and request ID. Cancellation removes the waiter even on a timeout.
use super::*;
use crate::browser::{context, BrowserScreenshotPayload};

struct Pending(&'static Engine, i32, i32);

impl Drop for Pending {
    fn drop(&mut self) {
        self.0
            .state
            .lock()
            .unwrap()
            .pending
            .remove(&(self.1, self.2));
    }
}

// The CEF result buffer expires when this callback returns. Only copy
// solicited results, and cap them before allocating on the UI thread.
pub(super) extern "C" fn reply(id: i32, seq: i32, ok: bool, bytes: *const u8, len: usize) {
    let Some(e) = engine() else { return };
    let channel = e.state.lock().unwrap().pending.remove(&(id, seq));
    let Some(channel) = channel else { return };
    let result = if len > 16 * 1024 * 1024 {
        Err("Chromium 响应过大，请缩小页面范围后重试".to_owned())
    } else if bytes.is_null() || len == 0 {
        if ok {
            Ok(b"{}".to_vec())
        } else {
            Err("Chromium 操作失败".to_owned())
        }
    } else {
        // SAFETY: the non-null buffer is owned by the current CEF callback.
        let payload = unsafe { std::slice::from_raw_parts(bytes, len) };
        if ok {
            Ok(payload.to_vec())
        } else {
            let error: Value = serde_json::from_slice(payload).unwrap_or_default();
            Err(context::log_line(
                error["message"].as_str().unwrap_or("Chromium 操作失败"),
            ))
        }
    };
    let _ = channel.send(result);
}

impl Engine {
    pub(super) async fn cdp(
        &'static self,
        id: i32,
        method: &'static str,
        params: Value,
    ) -> Result<Value, String> {
        let (send, recv) = oneshot::channel();
        let seq = {
            let mut state = self.state.lock().unwrap();
            if !state.tabs.get(&id).is_some_and(|t| t.ready && !t.closing) {
                return Err(GONE.into());
            }
            state.next_call = state.next_call.checked_add(1).ok_or("请重新启动浏览器")?;
            let seq = state.next_call;
            state.pending.insert((id, seq), send);
            seq
        };
        let _pending = Pending(self, id, seq);
        let message = json!({"id":seq,"method":method,"params":params}).to_string();
        self.send(id, "cdp", message).await?;
        let payload = tokio::time::timeout(Duration::from_secs(10), recv)
            .await
            .map_err(|_| format!("{method} 等待响应超时"))?
            .map_err(|_| GONE.to_owned())??;
        serde_json::from_slice(&payload).map_err(|_| format!("{method} 返回格式错误"))
    }

    pub(super) fn diagnostic_event(&'static self, id: i32, method: &[u8], bytes: &[u8]) {
        let Ok(name) = std::str::from_utf8(method) else {
            return;
        };
        if name == "Fetch.requestPaused" {
            self.intercept(id, bytes);
            return;
        }
        if !matches!(
            name,
            "Runtime.consoleAPICalled"
                | "Runtime.exceptionThrown"
                | "Network.requestWillBeSent"
                | "Network.responseReceived"
                | "Network.loadingFinished"
                | "Network.loadingFailed"
        ) {
            return;
        }
        let category = if name.starts_with("Network.") {
            "diagnostics"
        } else {
            "console"
        };
        if self.authorize(category, None).is_err() {
            return;
        }
        let Ok(params) = serde_json::from_slice::<Value>(bytes) else {
            return;
        };
        let mut state = self.state.lock().unwrap();
        if let Some(tab) = state.tabs.get_mut(&id).filter(|t| !t.closing) {
            tab.record(name, &params);
        }
    }

    pub(in crate::browser) fn diagnostics(
        &self,
        tab: &str,
        source: context::Source,
        errors_only: bool,
        filter: Option<&str>,
    ) -> Result<Value, String> {
        self.authorize(
            match source {
                context::Source::Console => "console",
                context::Source::Network => "diagnostics",
            },
            Some(&self.page(key(tab)?)?.url),
        )?;
        let state = self.state.lock().unwrap();
        let t = state
            .tabs
            .get(&key(tab)?)
            .filter(|t| !t.closing)
            .ok_or(GONE)?;
        let entries: Vec<_> = match source {
            context::Source::Console => t
                .logs
                .iter()
                .rev()
                .filter(|e| {
                    !errors_only
                        || matches!(e["level"].as_str(), Some("error" | "uncaught" | "warning"))
                })
                .take(40)
                .map(|e| json!({"level":e["level"], "text":e["text"]}))
                .collect(),
            context::Source::Network => t
                .network
                .requests(filter, None, errors_only, 40)
                .into_iter()
                .map(|row| {
                    let mut entry = json!(row);
                    entry.as_object_mut().unwrap().remove("id");
                    entry
                })
                .collect(),
        };
        drop(state);
        let limit = self.output_limit(48_000)?;
        let mut remaining = limit;
        let mut trimmed = Vec::new();
        for entry in entries {
            let size = entry.to_string().chars().count();
            if size > remaining {
                break;
            }
            remaining -= size;
            trimmed.push(entry);
        }
        Ok(json!({"scope":"current tab","untrusted":true,"entries":trimmed}))
    }

    pub(in crate::browser) async fn snapshot(
        &'static self,
        tab: &str,
        interactive: bool,
        scope: SnapshotFor,
    ) -> Result<String, String> {
        let id = key(tab)?;
        let page = self.page(id)?;
        self.authorize(
            "snapshot",
            (page.url != "about:blank").then_some(page.url.as_str()),
        )?;
        self.wait_ready(id, false).await?;
        let (document, counter) = {
            let state = self.state.lock().unwrap();
            let t = state.tabs.get(&id).ok_or(GONE)?;
            (t.page.document_id, t.next_ref)
        };
        let tree = self
            .cdp(id, "Accessibility.getFullAXTree", json!({}))
            .await?;
        let (text, refs, counter) = render(
            &tree,
            interactive,
            !matches!(scope, SnapshotFor::Text),
            counter,
        )?;
        let mut state = self.state.lock().unwrap();
        let t = state.tabs.get_mut(&id).filter(|t| !t.closing).ok_or(GONE)?;
        if t.page.document_id != document {
            return Err("页面正在切换，请重新获取快照".into());
        }
        // The developer drawer must not invalidate the Agent's @e references.
        match scope {
            SnapshotFor::Agent => t.refs = refs,
            SnapshotFor::Drawer => t.ui_refs = refs,
            SnapshotFor::Text => (),
        }
        t.next_ref = counter;
        Ok(text)
    }

    pub(in crate::browser) async fn screenshot(
        &'static self,
        tab: &str,
        full: bool,
    ) -> Result<BrowserScreenshotPayload, String> {
        let id = key(tab)?;
        self.authorize("screenshot", Some(&self.page(id)?.url))?;
        let mut options = json!({"format":"png","fromSurface":true,"captureBeyondViewport":full});
        if full {
            let metrics = self.cdp(id, "Page.getLayoutMetrics", json!({})).await?;
            let size = &metrics["cssContentSize"];
            let width = size["width"].as_f64().unwrap_or_default().ceil();
            let height = size["height"].as_f64().unwrap_or_default().ceil();
            if !(1.0..=16384.0).contains(&width)
                || !(1.0..=16384.0).contains(&height)
                || width * height > 16_000_000.0
            {
                return Err("网页过大，请截取可见区域".into());
            }
            options["clip"] = json!({"x":0,"y":0,"width":width,"height":height,"scale":1});
        }
        let result = self.cdp(id, "Page.captureScreenshot", options).await?;
        let data = result["data"]
            .as_str()
            .filter(|v| !v.is_empty())
            .ok_or("未能截取页面")?;
        let size =
            (data.len() / 4 * 3).saturating_sub(data.len() - data.trim_end_matches('=').len());
        if size > 5 * 1024 * 1024 {
            return Err("截图超过 5 MB，请缩小浏览器区域后重试".into());
        }
        Ok(BrowserScreenshotPayload {
            data: data.into(),
            size,
            mime_type: "image/png".into(),
            file_name: "browser.png".into(),
        })
    }

    pub(super) async fn inspect(
        &'static self,
        id: i32,
        point: Option<context::Point>,
        url: &str,
    ) -> Result<Value, String> {
        self.authorize("inspect", Some(url))?;
        let expression = context::inspect_script(point)?;
        let result = self.evaluate_isolated(id, &expression).await?;
        context::element_result(result, url)
    }
}

fn push(rows: &mut VecDeque<Value>, mut item: Value) {
    item["id"] = json!(uuid::Uuid::new_v4());
    item["timestamp"] = json!(chrono::Utc::now().timestamp_millis());
    if rows.len() >= 80 {
        rows.pop_front();
    }
    rows.push_back(item);
}

impl Tab {
    // Retain a bounded summary only. Drop request headers, post data, values
    // of objects logged to the console, and the URL query/fragment immediately.
    fn record(&mut self, method: &str, p: &Value) {
        match method {
            "Runtime.consoleAPICalled" => {
                let level = match p["type"].as_str() {
                    Some("error" | "assert") => "error",
                    Some("warning" | "warn") => "warning",
                    Some("info") => "info",
                    _ => "log",
                };
                let text = p["args"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .take(16)
                    .filter_map(|arg| match &arg["value"] {
                        Value::String(v) => Some(context::log_line(v)),
                        v @ (Value::Number(_) | Value::Bool(_)) => Some(v.to_string()),
                        _ => None,
                    })
                    .collect::<Vec<_>>()
                    .join(" ");
                if !text.is_empty() {
                    push(
                        &mut self.logs,
                        json!({"level":level,"text":context::log_line(&text)}),
                    );
                }
            }
            "Runtime.exceptionThrown" => {
                let details = &p["exceptionDetails"];
                let text = details["exception"]["description"]
                    .as_str()
                    .or(details["text"].as_str())
                    .unwrap_or("Uncaught exception");
                push(
                    &mut self.logs,
                    json!({"level":"uncaught","text":context::log_line(text)}),
                );
            }
            _ => self.network.record(method, p),
        }
    }
}

type Refs = HashMap<String, i64>;

fn render(
    tree: &Value,
    interactive: bool,
    assign: bool,
    mut counter: u64,
) -> Result<(String, Refs, u64), String> {
    use std::fmt::Write;
    let nodes = tree["nodes"].as_array().ok_or("页面快照格式错误")?;
    let mut text = String::new();
    let mut refs = Refs::new();
    let mut chars = 0;
    for node in nodes {
        if node["ignored"] == true {
            continue;
        }
        let role = node["role"]["value"].as_str().unwrap_or_default();
        let name = node["name"]["value"].as_str().unwrap_or_default().trim();
        let control = matches!(
            role,
            "button"
                | "link"
                | "textbox"
                | "searchbox"
                | "combobox"
                | "checkbox"
                | "radio"
                | "switch"
                | "tab"
                | "option"
                | "slider"
                | "spinbutton"
                | "menuitem"
                | "menuitemcheckbox"
                | "menuitemradio"
                | "treeitem"
                | "listbox"
                | "DisclosureTriangle"
        ) || (role != "RootWebArea"
            && node["properties"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|prop| prop["name"] == "focusable" && prop["value"]["value"] == true));
        if !control
            && (interactive
                || name.is_empty()
                || matches!(role, "InlineTextBox" | "generic" | "none" | ""))
        {
            continue;
        }
        // Do not emit AX value, description, placeholder or DOM attributes.
        let offset = text.len();
        let label: String = name.chars().take(500).collect();
        let _ = write!(text, "- {role} {}", json!(label));
        if let (true, Some(backend)) = (control && assign, node["backendDOMNodeId"].as_i64()) {
            counter += 1;
            let _ = write!(text, " [ref=e{counter}]");
            refs.insert(format!("@e{counter}"), backend);
        }
        for prop in node["properties"].as_array().into_iter().flatten() {
            if let Some(name @ ("disabled" | "checked" | "expanded" | "selected" | "required")) =
                prop["name"].as_str()
            {
                if prop["value"]["value"] == true || prop["value"]["value"] == "true" {
                    let _ = write!(text, " [{name}]");
                }
            }
        }
        text.push('\n');
        chars += text[offset..].chars().count();
        if chars > 48_000 {
            break;
        }
    }
    Ok((text, refs, counter))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshots_omit_field_values_and_never_recycle_old_refs() {
        let tree = json!({"nodes":[
            {"role":{"value":"textbox"},"name":{"value":"姓名\n必填"},"value":{"value":"private"},"backendDOMNodeId":21},
            {"role":{"value":"StaticText"},"name":{"value":"正文"}},
            {"ignored":true,"role":{"value":"button"},"name":{"value":"隐藏"}}
        ]});
        let (text, refs, last) = render(&tree, true, true, 3).unwrap();
        assert_eq!(text, "- textbox \"姓名\\n必填\" [ref=e4]\n");
        assert_eq!(refs["@e4"], 21);
        let (text, refs, _) = render(&tree, false, true, last).unwrap();
        assert!(text.contains("正文") && !text.contains("private") && !refs.contains_key("@e4"));
        assert!(render(&tree, false, false, 0).unwrap().1.is_empty());
    }
}
