//! Small, reviewable browser excerpts shared by the sidebar and the MCP tools.
use super::{allowed, parse_network_requests, parse_tab_list, run_cli_json, AgentBrowserManager};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::LazyLock;
use tauri::Url;

pub(super) fn safe_url(raw: &str) -> String {
    if raw == "about:blank" {
        return raw.to_owned();
    }
    if !allowed(raw) {
        return "[hidden]".into();
    }
    let mut url = Url::parse(raw).unwrap();
    url.set_query(None);
    url.set_fragment(None);
    url.as_str().chars().take(512).collect()
}

pub(super) fn safe_title(title: &str) -> String {
    if Url::parse(title).is_ok() {
        return safe_url(title);
    }
    log_line(title).chars().take(160).collect()
}

pub(super) fn log_line(raw: &str) -> String {
    static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r#"(?i)\b(?:authorization|cookie|set-cookie|bearer|password|passwd|secret|(?:access[_-]?|refresh[_-]?)?token|api[_-]?key)\b|(?:\bhttps?://|/)[^\s]*[?@#]"#
    ).unwrap()
    });
    if SENSITIVE.is_match(raw) {
        return "[可能包含敏感信息，已隐藏]".into();
    }
    raw.chars().take(600).collect()
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Console,
    Network,
}

fn console_entries(console: &Value, errors: &Value, errors_only: bool) -> Vec<Value> {
    let messages = console["messages"]
        .as_array()
        .or_else(|| console.as_array());
    let messages = messages.into_iter().flatten().filter_map(|item| {
        let level = match item["type"].as_str().or(item["level"].as_str()) {
            Some("error") => "error",
            Some("warning" | "warn") => "warning",
            _ if errors_only => return None,
            Some("info") => "info",
            _ => "log",
        };
        let text = item["text"].as_str().or(item.as_str())?;
        Some(json!({"level":level,"text":log_line(text)}))
    });
    let errors = super::parse_errors_list(errors)
        .into_iter()
        .map(|text| json!({"level":"uncaught","text":log_line(&text)}));
    messages
        .rev()
        .take(30)
        .chain(errors.rev().take(10))
        .collect()
}

fn network_entries(response: &Value, errors_only: bool, filter: Option<&str>) -> Vec<Value> {
    parse_network_requests(response).into_iter().rev()
        .filter(|r| filter.is_none_or(|f| r.url.contains(f)))
        .filter(|r| !errors_only || r.error.is_some() || r.status.is_some_and(|s| s == 0 || s >= 400))
        .take(40)
        .map(|r| json!({"url":safe_url(&r.url),"method":r.method.chars().take(16).collect::<String>(),
            "status":r.status,"error":r.error.as_deref().map(log_line),"resourceType":r.resource_type.chars().take(32).collect::<String>(),
            "durationMs":r.duration_ms}))
        .collect()
}

pub(super) async fn diagnostics(
    manager: &AgentBrowserManager,
    session: &str,
    source: Source,
    errors_only: bool,
    filter: Option<&str>,
) -> Result<Value, String> {
    // agent-browser buffers are session-wide, even after a tab switch.
    let entries = match source {
        Source::Console => {
            let logs = run_cli_json(manager, session, &["console"]).await?;
            let errors = run_cli_json(manager, session, &["errors"]).await?;
            console_entries(&logs, &errors, errors_only)
        }
        Source::Network => {
            let requests = run_cli_json(manager, session, &["network", "requests"]).await?;
            network_entries(&requests, errors_only, filter)
        }
    };
    Ok(json!({"scope":"browser session (all tabs)", "untrusted":true, "entries": entries}))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub tab_id: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// A capture can sit behind a tab change in the workspace queue. Verify the
/// visible page on both sides of the CLI request before returning any content.
pub(super) async fn on_page<T>(
    manager: &AgentBrowserManager,
    session: &str,
    page: Option<&Page>,
    read: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    let Some(page) = page else {
        return read.await;
    };
    if !allowed(&page.url) {
        return Err("请在 HTTP 或 HTTPS 页面添加引用".into());
    }
    let check = || async {
        let tabs = run_cli_json(manager, session, &["tab"]).await?;
        parse_tab_list(&tabs)
            .into_iter()
            .find(|t| t.active && t.id == page.tab_id && t.url == page.url)
            .ok_or_else(|| "页面已切换，请重新选择".to_string())
    };
    let before = check().await?;
    let result = read.await?;
    if check().await?.target_id != before.target_id {
        return Err("标签页已更换，请重新选择".into());
    }
    Ok(result)
}

pub(super) async fn inspect(
    manager: &AgentBrowserManager,
    session: &str,
    point: Option<Point>,
    page: &Page,
) -> Result<Value, String> {
    let script = inspect_script(point)?;
    let response = on_page(
        manager,
        session,
        Some(page),
        run_cli_json(manager, session, &["eval", &script]),
    )
    .await?;
    element_result(response["result"].clone(), &page.url)
}

pub(super) fn inspect_script(point: Option<Point>) -> Result<String, String> {
    if let Some(p) = &point {
        if !(0.0..1.0).contains(&p.x) || !(0.0..1.0).contains(&p.y) {
            return Err("点选位置超出页面范围".into());
        }
    }
    Ok(format!(
        "{}({})",
        include_str!("inspect.js").trim_end(),
        json!(point)
    ))
}

pub(super) fn element_result(mut element: Value, url: &str) -> Result<Value, String> {
    if !element["selector"].is_string() || element.to_string().len() > 16 * 1024 {
        return Err("未能获取元素，请重新点选或先在网页中聚焦控件".into());
    }
    element["url"] = json!(safe_url(url));
    element["untrusted"] = json!(true);
    Ok(element)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnostics_keep_only_bounded_summary_fields() {
        let entries = network_entries(
            &json!({"requests":[
                {"url":"https://demo.test/ok","status":200},
                {"url":"https://demo.test/pending"},
                {"url":"https://demo.test/rejected","error":"net::ERR_CONNECTION_REFUSED"},
                {"url":"https://demo.test/api?token=secret#private","method":"POST","status":403,
                 "headers":{"Cookie":"secret"},"postData":"secret","responseHeaders":{"Set-Cookie":"secret"}}
            ]}),
            true,
            None,
        );
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[1]["error"], "net::ERR_CONNECTION_REFUSED");
        assert_eq!(entries[0]["url"], "https://demo.test/api");
        assert!(!json!(entries).to_string().contains("secret"));
        assert_eq!(safe_url("https://u:p@demo.test/"), "[hidden]");
        assert_eq!(
            safe_title("https://demo.test/path?code=private#fragment"),
            "https://demo.test/path"
        );
        assert!(!log_line("GET /users?code=private").contains("private"));
        let logs = console_entries(
            &json!({"messages":[
                {"type":"log","text":"quiet"},
                {"type":"error","text":"Authorization: Bearer secret"},
                {"type":"warning","text":"https://demo.test/?secret"},
                {"type":"error","text":"request failed","args":[{"value":"secret"}]}
            ]}),
            &json!({"errors":["uncaught exception"]}),
            true,
        );
        assert_eq!(logs.len(), 4);
        assert!(!json!(logs).to_string().contains("secret"));
        assert_eq!(logs[0]["text"], "request failed");
    }
}
