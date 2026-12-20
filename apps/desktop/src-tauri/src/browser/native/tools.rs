//! Typed, user-initiated developer tools. The frontend never supplies a script,
//! arbitrary CDP method, output path or executable.
use super::*;
use crate::browser::{
    default_har_path, pick_pdf_path, BrowserCommand, BrowserCommandResult, BrowserNetworkRoute,
    BrowserRecordingState,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};

impl Engine {
    pub(super) async fn evaluate_isolated(
        &'static self,
        id: i32,
        script: &str,
    ) -> Result<Value, String> {
        let tree = self.cdp(id, "Page.getFrameTree", json!({})).await?;
        let frame = tree["frameTree"]["frame"]["id"].as_str().ok_or(GONE)?;
        let world = self
            .cdp(
                id,
                "Page.createIsolatedWorld",
                json!({
                    "frameId":frame, "worldName":"sololab-page-tools"
                }),
            )
            .await?;
        let context = world["executionContextId"].as_i64().ok_or(GONE)?;
        let mut reply = self.cdp(id, "Runtime.evaluate", json!({
            "contextId":context, "expression":script, "awaitPromise":true, "returnByValue":true,
        })).await?;
        if !reply["exceptionDetails"].is_null() {
            return Err("未能读取当前页面，请等待页面加载完成后重试".into());
        }
        Ok(reply["result"]["value"].take())
    }

    async fn highlight(&'static self, id: i32, selector: &str) -> Result<(), String> {
        let node = self
            .with_tab(id, |t| t.ui_refs.get(selector).copied())?
            .ok_or("引用已失效，请刷新快照")?;
        self.cdp(id, "DOM.enable", json!({})).await?;
        self.cdp(id, "Overlay.enable", json!({})).await?;
        self.cdp(
            id,
            "DOM.scrollIntoViewIfNeeded",
            json!({"backendNodeId":node}),
        )
        .await?;
        self.cdp(
            id,
            "Overlay.highlightNode",
            json!({
                "backendNodeId":node, "highlightConfig":{
                    "contentColor":{"r":47,"g":133,"b":255,"a":0.22},
                    "borderColor":{"r":47,"g":133,"b":255,"a":0.9}
                }
            }),
        )
        .await?;
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            let _ = self.cdp(id, "Overlay.hideHighlight", json!({})).await;
        });
        Ok(())
    }

    async fn export_pdf(
        &'static self,
        window: &tauri::Window,
        id: i32,
        document: u64,
    ) -> Result<Option<String>, String> {
        let Some(path) = pick_pdf_path(window).await? else {
            return Ok(None);
        };
        let page = self.page(id)?;
        if page.document_id != document {
            return Err("页面已切换，请重新导出".into());
        }
        self.authorize("download", Some(&page.url))?;
        self.authorize("screenshot", Some(&page.url))?;
        let pdf = self
            .cdp(
                id,
                "Page.printToPDF",
                json!({"printBackground":true,"preferCSSPageSize":true}),
            )
            .await?;
        let data = STANDARD
            .decode(pdf["data"].as_str().ok_or("未能生成 PDF")?)
            .map_err(|_| "PDF 格式错误")?;
        if !data.starts_with(b"%PDF-") || self.page(id)?.document_id != document {
            return Err("页面已变化或无法生成 PDF".into());
        }
        tokio::fs::write(&path, data)
            .await
            .map_err(|e| format!("无法保存 PDF，{e}"))?;
        Ok(Some(format!("PDF 已保存到 {}", path.display())))
    }

    pub(super) async fn tool(
        &'static self,
        window: &tauri::Window,
        id: i32,
        url: &str,
        document: u64,
        command: BrowserCommand,
        result: &mut BrowserCommandResult,
    ) -> Result<(), String> {
        use BrowserCommand::*;
        let tab = format!("t{id}");
        let check = |category| self.authorize(category, Some(url));
        match command {
            ToolStatus => {
                self.with_tab(id, |t| {
                    result.recording = Some(BrowserRecordingState {
                        active: t.recording.is_some(),
                        path: None,
                    });
                    result.har_recording = Some(t.network.recording());
                    result.diff_baseline_ready = Some(t.baseline.is_some());
                })?;
            }
            ExportPdf => {
                check("download")?;
                check("screenshot")?;
                result.notice = self.export_pdf(window, id, document).await?;
            }
            Highlight { selector } => {
                check("snapshot")?;
                self.highlight(id, &selector).await?;
            }
            GetErrors { clear } => {
                check("console")?;
                self.with_tab(id, |t| {
                    let (exceptions, logs): (Vec<_>, Vec<_>) = t
                        .logs
                        .iter()
                        .cloned()
                        .partition(|row| row["level"] == "uncaught");
                    result.console_logs = Some(logs);
                    result.errors = Some(
                        exceptions
                            .into_iter()
                            .filter_map(|row| row["text"].as_str().map(str::to_owned))
                            .collect(),
                    );
                    if clear {
                        t.logs.retain(|row| row["level"] != "uncaught");
                    }
                })?;
            }
            ClearConsole => {
                self.with_tab(id, |t| t.logs.clear())?;
                result.console_logs = Some(vec![]);
                result.errors = Some(vec![]);
            }
            RecordStart => {
                check("screenshot")?;
                result.recording = Some(self.record(id).await?);
            }
            RecordStop => {
                let recording = self
                    .with_tab(id, |t| t.recording.take())?
                    .ok_or("此标签页没有正在进行的录屏")?;
                let saved = recording.finish().await?;
                result.notice = saved.path.as_ref().map(|p| format!("录屏已保存到 {p}"));
                result.recording = Some(saved);
            }
            AuditA11y => {
                check("audit")?;
                const AXE: &str = include_str!(concat!(env!("OUT_DIR"), "/axe.min.js"));
                if AXE.is_empty() {
                    return Err("构建缺少 axe-core，请安装前端依赖后重新构建".into());
                }
                let script = format!(
                    "if (!globalThis.axe) {{\n{AXE}\n}}\n{}",
                    include_str!("audit.js")
                );
                let data = self.evaluate_isolated(id, &script).await?;
                result.a11y = Some(serde_json::from_value(data).map_err(|_| "无障碍报告格式错误")?);
            }
            InspectVitals => {
                check("audit")?;
                let data = self
                    .evaluate_isolated(id, include_str!("vitals.js"))
                    .await?;
                result.vitals = Some(serde_json::from_value(data).map_err(|_| "性能报告格式错误")?);
            }
            NetworkRequests {
                filter,
                resource_type,
                clear,
            } => {
                check("diagnostics")?;
                self.with_tab(id, |t| {
                    if clear {
                        t.network.clear();
                    }
                    result.network_requests = Some(t.network.requests(
                        filter.as_deref(),
                        resource_type.as_deref(),
                        false,
                        240,
                    ));
                    result.network_routes = Some(t.network.routes());
                    result.har_recording = Some(t.network.recording());
                })?;
            }
            NetworkRouteAdd {
                url_pattern,
                abort,
                body,
                resource_type,
                allow_origin,
            } => {
                check("network")?;
                let mut routes = self.with_tab(id, |t| t.network.routes())?;
                routes.retain(|route| route.url_pattern != url_pattern);
                routes.push(BrowserNetworkRoute {
                    url_pattern,
                    abort,
                    body,
                    resource_type,
                    allow_origin,
                });
                self.set_routes(id, routes.clone()).await?;
                result.network_routes = Some(routes);
            }
            NetworkRouteRemove { url_pattern } => {
                let mut routes = self.with_tab(id, |t| t.network.routes())?;
                routes.retain(|r| url_pattern.as_ref().is_some_and(|s| s != &r.url_pattern));
                self.set_routes(id, routes.clone()).await?;
                result.network_routes = Some(routes);
            }
            NetworkHarStart => {
                check("diagnostics")?;
                check("download")?;
                self.with_tab(id, |t| t.network.start())?;
                result.har_recording = Some(true);
            }
            NetworkHarStop => {
                check("diagnostics")?;
                check("download")?;
                let path = default_har_path();
                let export = self.with_tab(id, |t| t.network.archive())??;
                let path = tokio::task::spawn_blocking(move || -> Result<_, String> {
                    let parent = path.parent().ok_or("无法定位下载目录")?;
                    let mut file =
                        tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
                    serde_json::to_writer(file.as_file_mut(), &export())
                        .map_err(|e| e.to_string())?;
                    file.persist_noclobber(&path).map_err(|e| e.to_string())?;
                    Ok(path)
                })
                .await
                .map_err(|e| e.to_string())??;
                self.with_tab(id, |t| t.network.cancel_archive())?;
                result.har_recording = Some(false);
                result.notice = Some(format!("HAR 已保存到 {}", path.display()));
            }
            DiffCaptureBaseline => {
                let text = self.snapshot(&tab, false, SnapshotFor::Text).await?;
                let png = self.screenshot(&tab, false).await?.data;
                self.with_tab(id, |t| {
                    if t.page.document_id != document {
                        return Err("页面已切换，请重新采集基线".to_string());
                    }
                    t.baseline = Some(diff::Baseline { text, png });
                    Ok(())
                })??;
                result.diff_baseline_ready = Some(true);
            }
            DiffSnapshot => {
                let before = self
                    .with_tab(id, |t| t.baseline.as_ref().map(|b| b.text.clone()))?
                    .ok_or("请先设置基线")?;
                let now = self.snapshot(&tab, false, SnapshotFor::Text).await?;
                let mut diff = tokio::task::spawn_blocking(move || diff::text(&before, &now))
                    .await
                    .map_err(|e| e.to_string())?;
                diff.diff = self.excerpt(&diff.diff, 48_000)?.0;
                result.diff_snapshot = Some(diff);
            }
            DiffScreenshot { threshold } => {
                let before = self
                    .with_tab(id, |t| t.baseline.as_ref().map(|b| b.png.clone()))?
                    .ok_or("请先设置基线")?;
                let now = self.screenshot(&tab, false).await?.data;
                result.diff_screenshot = Some(
                    tokio::task::spawn_blocking(move || {
                        diff::pixels(&before, &now, threshold.unwrap_or(0.1))
                    })
                    .await
                    .map_err(|e| e.to_string())??,
                );
            }
            Snapshot {
                interactive,
                references,
            } => {
                let scope = if references {
                    SnapshotFor::Drawer
                } else {
                    SnapshotFor::Text
                };
                let snapshot = self.snapshot(&tab, interactive, scope).await?;
                result.snapshot = Some(self.excerpt(&snapshot, 48_000)?.0);
            }
            Screenshot { full_page } => {
                result.screenshot = Some(self.screenshot(&tab, full_page).await?)
            }
            InspectElement { point } => result.element = Some(self.inspect(id, point, url).await?),
            Diagnostics {
                source,
                errors_only,
                filter,
            } => {
                result.diagnostics =
                    Some(self.diagnostics(&tab, source, errors_only, filter.as_deref())?);
            }
        }
        Ok(())
    }
}
