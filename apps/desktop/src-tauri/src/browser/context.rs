//! Small, reviewable browser excerpts shared by the sidebar and the MCP tools.
use super::allowed;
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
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
        assert_eq!(
            safe_url("https://demo.test/api?token=secret#private"),
            "https://demo.test/api"
        );
        assert_eq!(safe_url("https://u:p@demo.test/"), "[hidden]");
        assert_eq!(
            safe_title("https://demo.test/path?code=private#fragment"),
            "https://demo.test/path"
        );
        for input in [
            "Authorization: Bearer secret",
            "GET /users?code=secret",
            "https://demo.test/?secret",
        ] {
            assert!(!log_line(input).contains("secret"));
        }
    }
}
