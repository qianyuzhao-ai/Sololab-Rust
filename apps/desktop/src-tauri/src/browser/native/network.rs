//! A bounded, redacted network log and user-created per-tab response rules.
use super::*;
use crate::browser::{context, BrowserNetworkRequest as Request, BrowserNetworkRoute as Route};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use regex::Regex;

#[derive(Clone)]
struct Row {
    request: Request,
    start: f64,
    wall: String,
}

impl Row {
    fn update(&mut self, method: &str, event: &Value) {
        let response = if method == "Network.requestWillBeSent" {
            &event["redirectResponse"]
        } else {
            &event["response"]
        };
        if let Some(status) = response["status"].as_f64() {
            self.request.status = Some(status as u16);
        }
        if method == "Network.loadingFailed" {
            self.request.error = Some(context::log_line(
                event["errorText"].as_str().unwrap_or("Failed"),
            ));
        }
        if let Some(end) = event["timestamp"].as_f64() {
            self.request.duration_ms = Some(((end - self.start) * 1000.0).round() as u64);
        }
    }

    fn har(&self) -> Value {
        let r = &self.request;
        let duration = r.duration_ms.unwrap_or_default();
        json!({
            "startedDateTime": self.wall, "time": duration,
            "request": {"url":r.url,"method":r.method,"httpVersion":"",
                "headers":[],"cookies":[],"queryString":[],"headersSize":-1,"bodySize":-1},
            "response": {"status":r.status.unwrap_or(0),"statusText":r.error.as_deref().unwrap_or(""),
                "httpVersion":"","headers":[],"cookies":[],"content":{"size":0,"mimeType":""},
                "redirectURL":"","headersSize":-1,"bodySize":-1},
            "cache":{},"timings":{"send":0,"wait":duration,"receive":0},"_resourceType":r.resource_type
        })
    }
}

#[derive(Default)]
pub(super) struct Network {
    rows: VecDeque<Row>,
    har: Option<VecDeque<Row>>,
    rules: Vec<Rule>,
}

impl Network {
    pub(super) fn record(&mut self, method: &str, event: &Value) {
        let Some(id) = event["requestId"].as_str() else {
            return;
        };
        if method != "Network.requestWillBeSent" || !event["redirectResponse"].is_null() {
            for buffer in std::iter::once(&mut self.rows).chain(self.har.iter_mut()) {
                if let Some(row) = buffer.iter_mut().rev().find(|r| r.request.id == id) {
                    row.update(method, event);
                }
            }
        }
        if method != "Network.requestWillBeSent" {
            return;
        }
        let request = &event["request"];
        let Some(url) = request["url"].as_str().filter(|url| allowed(url)) else {
            return;
        };
        let row = Row {
            start: event["timestamp"].as_f64().unwrap_or_default(),
            wall: chrono::Utc::now().to_rfc3339(),
            request: Request {
                id: id.to_owned(),
                url: context::safe_url(url),
                method: request["method"]
                    .as_str()
                    .unwrap_or_default()
                    .chars()
                    .take(16)
                    .collect(),
                resource_type: event["type"]
                    .as_str()
                    .unwrap_or_default()
                    .chars()
                    .take(32)
                    .collect(),
                status: None,
                error: None,
                duration_ms: None,
            },
        };
        if let Some(har) = &mut self.har {
            if har.len() == 2000 {
                har.pop_front();
            }
            har.push_back(row.clone());
        }
        if self.rows.len() == 240 {
            self.rows.pop_front();
        }
        self.rows.push_back(row);
    }

    pub(super) fn requests(
        &self,
        filter: Option<&str>,
        resource: Option<&str>,
        errors_only: bool,
        limit: usize,
    ) -> Vec<Request> {
        self.rows
            .iter()
            .rev()
            .map(|row| &row.request)
            .filter(|r| filter.is_none_or(|s| r.url.contains(s)))
            .filter(|r| resource.is_none_or(|s| r.resource_type.eq_ignore_ascii_case(s)))
            .filter(|r| {
                !errors_only || r.error.is_some() || r.status.is_some_and(|s| s == 0 || s >= 400)
            })
            .take(limit)
            .cloned()
            .collect()
    }

    pub(super) fn clear(&mut self) {
        self.rows.clear();
    }

    pub(super) fn routes(&self) -> Vec<Route> {
        self.rules.iter().map(|rule| rule.route.clone()).collect()
    }

    pub(super) fn cancel_archive(&mut self) {
        self.har = None;
    }

    pub(super) fn recording(&self) -> bool {
        self.har.is_some()
    }

    pub(super) fn start(&mut self) {
        self.har.get_or_insert_with(VecDeque::new);
    }

    // Keep collecting until the file has been committed, so a failed
    // export can be retried. Serialize the snapshot off the CDP event thread.
    pub(super) fn archive(&self) -> Result<impl FnOnce() -> Value + Send + 'static, String> {
        let rows = self.har.clone().ok_or("当前标签页没有录制 HAR")?;
        Ok(move || {
            json!({"log":{"version":"1.2",
            "creator":{"name":"Sololab","version":env!("CARGO_PKG_VERSION")},
            "comment":"最近 2000 条请求摘要，省略查询参数、请求头、Cookie 和正文。耗时为总时长。",
            "entries":rows.iter().map(Row::har).collect::<Vec<_>>()}})
        })
    }
}

#[derive(Clone)]
struct Rule {
    route: Route,
    matches: Regex,
}

impl Rule {
    fn new(route: Route) -> Result<Self, String> {
        if route.url_pattern.trim().is_empty()
            || route.url_pattern.len() > 512
            || route.url_pattern.contains('\\')
            || route.url_pattern.chars().any(char::is_control)
        {
            return Err("请输入有效的网址匹配规则，最多 512 字节".into());
        }
        if route.body.as_ref().is_some_and(|s| s.len() > 256 * 1024)
            || route.resource_type.as_ref().is_some_and(|s| s.len() > 32)
        {
            return Err("模拟响应或资源类型过长".into());
        }
        if let Some(origin) = &route.allow_origin {
            if origin != "*"
                && (!allowed(origin)
                    || tauri::Url::parse(origin)
                        .map(|u| u.origin().ascii_serialization())
                        .ok()
                        .as_ref()
                        != Some(origin))
            {
                return Err("请输入完整来源，例如 https://example.com".into());
            }
        }
        let pattern = regex::escape(&route.url_pattern)
            .replace(r"\*", ".*")
            .replace(r"\?", ".");
        let matches = Regex::new(&format!("^{pattern}$")).map_err(|_| "网址匹配规则无效")?;
        Ok(Self { route, matches })
    }

    fn applies(&self, url: &str, resource: &str) -> bool {
        self.matches.is_match(url)
            && self
                .route
                .resource_type
                .as_deref()
                .is_none_or(|r| r.eq_ignore_ascii_case(resource))
    }

    fn response(&self, id: &str) -> (&'static str, Value) {
        if self.route.abort {
            return (
                "Fetch.failRequest",
                json!({"requestId":id,"errorReason":"BlockedByClient"}),
            );
        }
        let mut headers =
            vec![json!({"name":"Content-Type","value":"application/json; charset=utf-8"})];
        if let Some(origin) = &self.route.allow_origin {
            headers.push(json!({"name":"Access-Control-Allow-Origin","value":origin}));
        }
        let data = STANDARD.encode(self.route.body.as_deref().unwrap_or(""));
        (
            "Fetch.fulfillRequest",
            json!({"requestId":id,"responseCode":200,"responseHeaders":headers,"body":data}),
        )
    }
}

impl Engine {
    pub(super) async fn set_routes(
        &'static self,
        id: i32,
        routes: Vec<Route>,
    ) -> Result<(), String> {
        if routes.len() > 24 {
            return Err("每个标签页最多添加 24 条网络规则".into());
        }
        let rules = routes
            .into_iter()
            .map(Rule::new)
            .collect::<Result<Vec<_>, _>>()?;
        let patterns: Vec<_> = rules
            .iter()
            .map(|r| json!({"urlPattern":r.route.url_pattern.replace("**", "*")}))
            .collect();
        let (method, params) = if patterns.is_empty() {
            ("Fetch.disable", json!({}))
        } else {
            ("Fetch.enable", json!({"patterns":patterns}))
        };
        self.cdp(id, method, params).await?;
        self.with_tab(id, |t| t.network.rules = rules)
    }

    // Never queue a paused request behind a navigation waiting for that response.
    pub(super) fn intercept(&'static self, id: i32, bytes: &[u8]) {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Paused {
            request_id: String,
            network_id: Option<String>,
            request: Target,
            resource_type: String,
        }
        #[derive(serde::Deserialize)]
        struct Target {
            url: String,
        }
        let event = serde_json::from_slice::<Paused>(bytes);
        tauri::async_runtime::spawn(async move {
            if let Ok(p) = event {
                let url = &p.request.url;
                let rule = self
                    .with_tab(id, |t| {
                        // Fetch.requestPaused can classify fetch() as XHR. Join
                        // the Network event so rules match the type shown in UI.
                        let kind = t
                            .network
                            .rows
                            .iter()
                            .rev()
                            .find(|r| Some(&r.request.id) == p.network_id.as_ref())
                            .map_or(p.resource_type.as_str(), |row| &row.request.resource_type);
                        t.network
                            .rules
                            .iter()
                            .rev()
                            .find(|r| r.applies(url, kind))
                            .cloned()
                    })
                    .ok()
                    .flatten();
                let (method, params) = if self.authorize("resource", Some(url)).is_err() {
                    (
                        "Fetch.failRequest",
                        json!({"requestId":p.request_id,"errorReason":"BlockedByClient"}),
                    )
                } else if let Some(rule) = rule.filter(|_| self.authorize("network", None).is_ok())
                {
                    rule.response(&p.request_id)
                } else {
                    ("Fetch.continueRequest", json!({"requestId":p.request_id}))
                };
                if self.cdp(id, method, params).await.is_ok() {
                    return;
                }
            }
            // A malformed or oversized event must never leave the tab stalled.
            let _ = self.set_routes(id, Vec::new()).await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn har_and_diagnostics_are_redacted_and_track_failures() {
        let mut network = Network::default();
        network.start();
        network.record(
            "Network.requestWillBeSent",
            &json!({"requestId":"1","timestamp":1.0,
            "request":{"url":"https://example.org/items?token=secret#secret","method":"POST",
                "headers":{"Cookie":"secret"},"postData":"secret"},"type":"Fetch"}),
        );
        network.record(
            "Network.loadingFailed",
            &json!({"requestId":"1","timestamp":1.25,"errorText":"failed"}),
        );
        let rows = network.requests(Some("items"), Some("fetch"), true, 8);
        assert_eq!(rows[0].duration_ms, Some(250));
        assert!(!json!(rows).to_string().contains("secret"));
        network.clear();
        let har = network.archive().unwrap()();
        assert!(network.recording());
        network.cancel_archive();
        assert!(network.archive().is_err());
        assert_eq!(har["log"]["entries"][0]["time"], 250);
        assert!(!har.to_string().contains("secret"));
    }

    #[test]
    fn route_patterns_and_response_headers_are_checked() {
        let mut route = Route {
            url_pattern: "**/api/**".into(),
            abort: false,
            body: Some("ok".into()),
            resource_type: Some("fetch".into()),
            allow_origin: Some("https://example.org".into()),
        };
        let rule = Rule::new(route.clone()).unwrap();
        assert!(rule.applies("https://example.org/api/items", "Fetch"));
        assert!(!rule.applies("https://example.org/not-api/items", "Fetch"));
        assert!(!rule.applies("https://example.org/api/items", "Image"));
        assert_eq!(rule.response("r").1["body"], "b2s=");
        route.allow_origin = Some("https://example.org\r\nUnexpected: 1".into());
        assert!(Rule::new(route).is_err());
    }
}
