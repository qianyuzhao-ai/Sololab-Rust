//! Read-only snapshots. CLI responses and transcripts never cross the IPC boundary.
mod history;
mod providers;

use chrono::Local;
use serde::Serialize;
use sololab_protocol::AgentProviderId;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
use tokio::sync::Mutex as AsyncMutex;

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Limit {
    group: String,
    minutes: u64,
    remaining: f64,
    reset: Option<i64>,
}

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    updated: i64,
    limits: Vec<Limit>,
    plan: Option<String>,
    credits: Option<String>,
    resets: Option<u64>,
    pay_cents: Option<u64>,
    pay_mode: Option<String>,
    status: Option<String>,
    lifetime: Option<u64>,
    peak: Option<u64>,
    streak: Option<u64>,
    longest_streak: Option<u64>,
    longest_turn: Option<u64>,
    daily: Vec<(String, u64)>,
    rows: Vec<history::Row>,
    warnings: Vec<String>,
}
type Entry = Arc<AsyncMutex<Option<(Instant, Snapshot)>>>;
#[derive(Default)]
pub struct Cache(Mutex<HashMap<AgentProviderId, Entry>>);

#[tauri::command]
pub async fn read_usage(
    provider: AgentProviderId,
    refresh: bool,
    cache: tauri::State<'_, Cache>,
) -> Result<Snapshot, String> {
    if matches!(provider, AgentProviderId::Custom(_)) {
        return Err("不支持该 CLI".into());
    }
    let entry = cache
        .0
        .lock()
        .map_err(|_| "缓存不可用")?
        .entry(provider.clone())
        .or_default()
        .clone();
    let mut guard = entry.lock().await;
    if let Some((at, data)) = &*guard {
        if at.elapsed() < Duration::from_secs(if refresh { 2 } else { 90 }) {
            return Ok(data.clone());
        }
    }
    let snapshot = collect(provider).await;
    *guard = Some((Instant::now(), snapshot.clone()));
    Ok(snapshot)
}

async fn collect(provider: AgentProviderId) -> Snapshot {
    let source = provider.clone();
    let history = async move {
        if source == AgentProviderId::Grok {
            providers::grok_history().await
        } else {
            tokio::task::spawn_blocking(move || history::read(source))
                .await
                .unwrap_or((vec![], true))
        }
    };
    let (mut snapshot, (rows, incomplete)) = tokio::join!(providers::account(&provider), history);
    snapshot.rows = rows;
    if provider == AgentProviderId::Pi && !snapshot.rows.is_empty() {
        providers::pi_windows(&mut snapshot.rows).await;
    }
    if incomplete {
        snapshot
            .warnings
            .push("部分本地记录无法读取或已超时".into())
    }
    snapshot.updated = Local::now().timestamp();
    snapshot
}

#[cfg(target_os = "macos")]
pub fn prefetch(app: &tauri::AppHandle) {
    for provider in [
        AgentProviderId::Codex,
        AgentProviderId::Agy,
        AgentProviderId::Grok,
    ] {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = read_usage(provider, false, handle.state::<Cache>()).await;
        });
    }
}

#[tauri::command]
pub fn hide_usage_panel() {
    #[cfg(target_os = "macos")]
    crate::usage_tray::hide();
}

#[tauri::command]
pub fn open_usage_settings(app: tauri::AppHandle) -> Result<(), String> {
    hide_usage_panel();
    let main = app.get_webview_window("main").ok_or("主窗口不可用")?;
    main.unminimize()
        .and_then(|_| main.show())
        .and_then(|_| main.set_focus())
        .and_then(|_| main.emit("usage-settings", ()))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "reads installed CLI usage metadata"]
    async fn live_usage() {
        use AgentProviderId::*;
        let (a, b, c, d) = tokio::join!(collect(Codex), collect(Agy), collect(Grok), collect(Pi));
        for (name, s) in [("codex", a), ("agy", b), ("grok", c), ("pi", d)] {
            eprintln!(
                "{name}: {} limits, {} days, {} rows, {:?}",
                s.limits.len(),
                s.daily.len(),
                s.rows.len(),
                s.warnings
            );
            if name != "pi" {
                assert!(!s.limits.is_empty());
                assert!(!s.rows.is_empty());
            }
        }
    }
}
