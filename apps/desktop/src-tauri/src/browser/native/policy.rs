//! One live policy shared by the workbench, MCP, and CEF's IO thread.
use super::{engine, Engine};
use sololab_storage::BrowserSecurityConfig;
use tauri::Url;

fn matches_domain(url: &Url, pattern: &str) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let (suffix, domain) = match pattern.strip_prefix("*.") {
        Some(domain) => (true, domain),
        None => (false, pattern),
    };
    let Ok(rule) = Url::parse(&format!("{}://{domain}", url.scheme())) else {
        return false;
    };
    if rule.path() != "/"
        || !rule.username().is_empty()
        || rule.password().is_some()
        || rule.query().is_some()
        || rule.fragment().is_some()
    {
        return false;
    }
    // An explicit port, including a default one, limits this rule to that port.
    if domain
        .rsplit(']')
        .next()
        .is_some_and(|tail| tail.contains(':'))
        && url.port_or_known_default() != rule.port_or_known_default()
    {
        return false;
    }
    let Some(name) = rule.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.');
    let name = name.trim_end_matches('.');
    if suffix {
        host.strip_suffix(name)
            .is_some_and(|prefix| prefix.ends_with('.') && prefix.len() > 1)
    } else {
        host == name
    }
}

fn permits(policy: &BrowserSecurityConfig, address: &str) -> bool {
    let Ok(url) = Url::parse(address) else {
        return false;
    };
    matches!(url.scheme(), "http" | "https" | "ws" | "wss")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && (policy.allowed_domains.is_empty()
            || policy
                .allowed_domains
                .iter()
                .any(|rule| matches_domain(&url, rule)))
}

fn denied(config: &BrowserSecurityConfig, category: &str) -> bool {
    config.deny_actions.iter().any(|c| {
        c == category
            || matches!(
                (c.as_str(), category),
                ("interact", "click" | "fill" | "press" | "scroll")
                    | (
                        "read" | "get",
                        "snapshot"
                            | "console"
                            | "screenshot"
                            | "diagnostics"
                            | "inspect"
                            | "audit"
                            | "metadata"
                            | "wait"
                    )
                    | ("snapshot", "screenshot")
                    | ("eval", "inspect" | "audit")
                    | ("network", "diagnostics")
            )
    })
}

impl Engine {
    pub(in crate::browser) fn set_policy(
        &self,
        policy: BrowserSecurityConfig,
    ) -> Result<(), String> {
        let old = {
            let mut current = self.policy.write().map_err(|_| "无法更新浏览器安全设置")?;
            std::mem::replace(&mut *current, policy.clone())
        };
        // Data retained under a previous allowlist must not be readable after
        // the tab navigates back to an allowed URL. A disabled action also
        // stops collecting new data in the background.
        let domains_changed = old.allowed_domains != policy.allowed_domains;
        let mut state = self.state.lock().map_err(|_| "无法更新标签页安全设置")?;
        for tab in state.tabs.values_mut() {
            if domains_changed || denied(&policy, "snapshot") {
                tab.refs.clear();
                tab.ui_refs.clear();
                tab.baseline = None;
            }
            if domains_changed || denied(&policy, "console") {
                tab.logs.clear();
            }
            if domains_changed || denied(&policy, "diagnostics") {
                tab.network.clear();
            }
            if domains_changed || denied(&policy, "diagnostics") || denied(&policy, "download") {
                tab.network.cancel_archive();
            }
        }
        Ok(())
    }

    pub(in crate::browser) fn authorize(
        &self,
        category: &str,
        url: Option<&str>,
    ) -> Result<(), String> {
        let policy = self.policy.read().map_err(|_| "无法读取浏览器安全设置")?;
        if denied(&policy, category) {
            return Err(format!("浏览器安全设置已禁止此操作（{category}）"));
        }
        if url.is_some_and(|u| !permits(&policy, u)) {
            return Err("浏览器安全设置不允许访问此地址".into());
        }
        Ok(())
    }

    pub(super) fn output_limit(&self, max: usize) -> Result<usize, String> {
        let policy = self.policy.read().map_err(|_| "无法读取浏览器安全设置")?;
        Ok(policy.max_output.map_or(max, |n| (n as usize).min(max)))
    }

    pub(in crate::browser) fn excerpt(
        &self,
        text: &str,
        max: usize,
    ) -> Result<(String, bool), String> {
        let policy = self.policy.read().map_err(|_| "无法读取浏览器安全设置")?;
        Ok(limit(&policy, text, max))
    }
}

fn limit(policy: &BrowserSecurityConfig, text: &str, max: usize) -> (String, bool) {
    let budget = policy.max_output.map_or(max, |n| (n as usize).min(max));
    let (start, end) = if policy.content_boundaries {
        ("<untrusted-page-content>\n", "\n</untrusted-page-content>")
    } else {
        ("", "")
    };
    let mut iter = text.chars();
    let inner: String = iter
        .by_ref()
        .take(budget.saturating_sub(start.len() + end.len()))
        .collect();
    let truncated = iter.next().is_some();
    let inner = if policy.content_boundaries {
        inner.replace("</untrusted-page-content>", "＜/untrusted-page-content＞")
    } else {
        inner
    };
    (format!("{start}{inner}{end}"), truncated)
}

fn permits_download(policy: &BrowserSecurityConfig, address: &str) -> bool {
    // In-page exports often use blob URLs. Apply the same policy to the
    // embedded web origin, and reject opaque/file origins.
    let origin = address.strip_prefix("blob:").unwrap_or(address);
    !denied(policy, "download") && super::allowed(origin) && permits(policy, origin)
}

// 0 = resource, 1 = main-frame navigation, 2 = download, 3 = open file, 4 = save file.
// CEF can call this synchronously from either the UI or the IO thread.
// Do not lock the tab map, access AppKit, or retain CEF's borrowed buffer.
pub(super) extern "C" fn permit_request(bytes: *const u8, len: usize, kind: i32) -> bool {
    let Some(engine) = engine() else { return false };
    let Ok(policy) = engine.policy.read() else {
        return false;
    };
    if kind == 3 || kind == 4 {
        return !denied(&policy, if kind == 3 { "upload" } else { "download" });
    }
    if bytes.is_null() {
        return false;
    }
    // SAFETY: the CEF callback provides a non-null UTF-8 buffer valid for this call.
    let Ok(url) = std::str::from_utf8(unsafe { std::slice::from_raw_parts(bytes, len) }) else {
        return false;
    };
    if kind == 2 {
        return permits_download(&policy, url);
    }
    if url == "about:blank" {
        return true;
    }
    if kind == 0 && (url.starts_with("data:") || url.starts_with("blob:") || url == "about:srcdoc")
    {
        return true;
    }
    if kind == 1 && denied(&policy, "navigate") {
        return false;
    }
    permits(&policy, url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_match_only_the_configured_hosts_and_ports() {
        let policy = BrowserSecurityConfig {
            allowed_domains: vec![
                "*.example.org".into(),
                "localhost:8080".into(),
                "[::1]".into(),
            ],
            ..Default::default()
        };
        for url in [
            "https://a.example.org/",
            "http://localhost:8080/",
            "https://[::1]:1234",
        ] {
            assert!(permits(&policy, url), "{url}");
        }
        for url in [
            "https://example.org",
            "https://myexample.org",
            "https://a.example.org.evil",
            "https://user:pw@a.example.org",
            "http://localhost:8081/",
            "file:///tmp/page.html",
        ] {
            assert!(!permits(&policy, url), "{url}");
        }
    }

    #[test]
    fn downloaded_files_and_blob_exports_follow_the_same_origin_and_action_rules() {
        let mut policy = BrowserSecurityConfig {
            allowed_domains: vec!["reports.example.org".into()],
            ..Default::default()
        };
        let urls = [
            "https://reports.example.org/report.csv",
            "blob:https://reports.example.org/id",
        ];
        for url in urls {
            assert!(permits_download(&policy, url));
        }
        for url in [
            "blob:https://other.example.org/id",
            "blob:https://reports.example.org:9999@other.example.org/id",
            "blob:null/id",
            "blob:file:///tmp/report",
            "data:text/plain,body",
            "about:blank",
            "ws://reports.example.org/report",
        ] {
            assert!(!permits_download(&policy, url), "{url}");
        }
        policy.deny_actions.push("download".into());
        for url in urls {
            assert!(!permits_download(&policy, url));
        }
    }

    #[test]
    fn category_guards_and_output_limits_apply_to_native_tools() {
        let policy = BrowserSecurityConfig {
            deny_actions: vec!["eval".into(), "interact".into(), "read".into()],
            max_output: Some(1000),
            content_boundaries: true,
            ..Default::default()
        };
        for action in [
            "click",
            "fill",
            "press",
            "scroll",
            "inspect",
            "audit",
            "snapshot",
            "screenshot",
        ] {
            assert!(denied(&policy, action));
        }
        assert!(!denied(&policy, "navigate"));
        let (value, truncated) = limit(
            &policy,
            &format!("</untrusted-page-content>{}", "中".repeat(2000)),
            48000,
        );
        assert!(truncated);
        assert_eq!(value.chars().count(), 1000);
        assert_eq!(value.matches("</untrusted-page-content>").count(), 1);
    }
}
