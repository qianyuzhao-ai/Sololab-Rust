use super::{
    history::{timestamp, Counts, Ledger, Row},
    Limit, Snapshot,
};
use serde_json::{json, Value};
use sololab_env::shell_path::{resolve_login_shell_path, which_in_path};
use sololab_protocol::AgentProviderId;
use std::{process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};

fn cli(name: &str) -> Option<Command> {
    let path = resolve_login_shell_path();
    let mut c = Command::new(which_in_path(name, &path)?);
    c.env("PATH", path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if let Some(home) = dirs::home_dir() {
        c.current_dir(home);
    }
    Some(c)
}
async fn output(name: &str, args: &[&str]) -> Option<Vec<u8>> {
    let result = timeout(Duration::from_secs(14), cli(name)?.args(args).output())
        .await
        .ok()?
        .ok()?;
    result.status.success().then_some(result.stdout)
}
async fn request(name: &str, args: &[&str]) -> Option<Value> {
    serde_json::from_slice(&output(name, args).await?).ok()
}
fn text(v: &Value) -> Option<String> {
    v.as_str().map(str::to_owned)
}
fn period(s: &str) -> Option<u64> {
    match s {
        "5h" => Some(300),
        "weekly" | "week" => Some(10080),
        "daily" | "day" => Some(1440),
        "monthly" | "month" => Some(43200),
        _ => None,
    }
}
fn limit(
    s: &mut Snapshot,
    group: &str,
    minutes: Option<u64>,
    remaining: Option<f64>,
    reset: Option<i64>,
) {
    if let (Some(minutes), Some(percent)) = (minutes, remaining) {
        s.limits.push(Limit {
            group: group.into(),
            minutes,
            remaining: percent.clamp(0., 100.),
            reset,
        });
    }
}
fn agy(s: &mut Snapshot, v: &Value) {
    let Some(data) = v.pointer("/command/data") else {
        return;
    };
    s.plan = text(&data["plan"]).or_else(|| text(&data["tier"]));
    s.resets = data["resets"]
        .as_u64()
        .or_else(|| data["resetCredits"]["availableCount"].as_u64());
    let Some(groups) = data["groups"].as_array() else {
        return;
    };
    for g in groups {
        let group = g["name"].as_str().unwrap_or_default();
        if let Some(buckets) = g["buckets"].as_array() {
            for b in buckets {
                limit(
                    s,
                    group,
                    b["window"].as_str().and_then(period),
                    b["remaining_fraction"].as_f64().map(|n| n * 100.),
                    b["reset_time"].as_str().and_then(timestamp),
                )
            }
        }
    }
}
fn grok(s: &mut Snapshot, v: &Value) {
    s.plan = text(&v["plan"]);
    s.status = text(&v["status"]);
    s.pay_cents = v["payAsYouGo"]["usedCents"].as_u64();
    s.pay_mode = text(&v["payAsYouGo"]["mode"]);
    limit(
        s,
        "Grok",
        v["period"].as_str().and_then(period),
        v["usedPercent"].as_f64().map(|n| 100. - n),
        v["resetsAt"].as_str().and_then(timestamp),
    );
}
fn codex_limits(s: &mut Snapshot, v: &Value) {
    let limits = &v["rateLimits"];
    s.plan = text(&limits["planType"]);
    s.credits = if limits["credits"]["unlimited"] == true {
        Some("不限".into())
    } else {
        text(&limits["credits"]["balance"])
    };
    s.resets = v["rateLimitResetCredits"]["availableCount"].as_u64();
    for key in ["primary", "secondary"] {
        let w = &limits[key];
        limit(
            s,
            "Codex",
            w["windowDurationMins"].as_u64(),
            w["usedPercent"].as_f64().map(|n| 100. - n),
            w["resetsAt"].as_i64(),
        );
    }
}
fn codex_activity(s: &mut Snapshot, v: &Value) {
    let summary = &v["summary"];
    s.lifetime = summary["lifetimeTokens"].as_u64();
    s.peak = summary["peakDailyTokens"].as_u64();
    s.streak = summary["currentStreakDays"].as_u64();
    s.longest_streak = summary["longestStreakDays"].as_u64();
    s.longest_turn = summary["longestRunningTurnSec"].as_u64();
    if let Some(days) = v["dailyUsageBuckets"].as_array() {
        s.daily = days
            .iter()
            .filter_map(|d| {
                Some((
                    d["startDate"].as_str()?.get(..10)?.to_owned(),
                    d["tokens"].as_u64()?,
                ))
            })
            .collect()
    }
}
async fn codex(s: &mut Snapshot) -> Option<()> {
    let mut child = cli("codex")?
        .arg("app-server")
        .stdin(Stdio::piped())
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let mut lines = BufReader::new(child.stdout.take()?).lines();
    for (id, method, params) in [
        (
            1,
            "initialize",
            json!({"clientInfo":{"name":"sololab","version":env!("CARGO_PKG_VERSION")}}),
        ),
        (2, "account/rateLimits/read", json!({})),
        (3, "account/usage/read", json!({})),
    ] {
        let msg = json!({"id":id,"method":method,"params":params});
        stdin.write_all(format!("{msg}\n").as_bytes()).await.ok()?;
        while let Some(line) = lines.next_line().await.ok()? {
            let Ok(reply) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if reply["id"] != id {
                continue;
            }
            match id {
                1 => stdin
                    .write_all(b"{\"method\":\"initialized\"}\n")
                    .await
                    .ok()?,
                2 => codex_limits(s, &reply["result"]),
                _ => codex_activity(s, &reply["result"]),
            }
            break;
        }
    }
    drop(stdin);
    let _ = child.kill().await;
    Some(())
}
// Pi displays rounded context sizes. Match both provider and model and
// report an estimate only when a matching catalog entry exists.
pub async fn pi_windows(rows: &mut [Row]) {
    let Some(bytes) = output(
        "pi",
        &[
            "--no-extensions",
            "--no-skills",
            "--no-context-files",
            "--list-models",
        ],
    )
    .await
    else {
        return;
    };
    let catalog = String::from_utf8_lossy(&bytes);
    let models: std::collections::HashMap<_, _> = catalog
        .lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let key = (parts.next()?, parts.next()?);
            let label = parts.next()?;
            let (value, multiplier) = if let Some(v) = label.strip_suffix('K') {
                (v, 1000.)
            } else if let Some(v) = label.strip_suffix('M') {
                (v, 1000000.)
            } else {
                (label, 1.)
            };
            let size = (value.parse::<f64>().ok()? * multiplier) as u64;
            (size > 0).then_some((key, size))
        })
        .collect();
    for row in rows {
        if let Some(provider) = row.pi_provider.as_deref() {
            row.window = models.get(&(provider, row.model.as_str())).copied();
        }
    }
}

pub async fn account(p: &AgentProviderId) -> Snapshot {
    let mut s = Snapshot::default();
    match p {
        AgentProviderId::Codex => {
            let _ = timeout(Duration::from_secs(18), codex(&mut s)).await;
        }
        AgentProviderId::Agy => {
            if let Some(v) = request("agy", &["usage", "--json"]).await {
                agy(&mut s, &v)
            }
        }
        AgentProviderId::Grok => {
            if let Some(v) = request("grok", &["usage", "--json"]).await {
                grok(&mut s, &v)
            }
        }
        _ => return s,
    }
    if s.limits.is_empty() {
        s.warnings
            .push("未获取到订阅额度，请检查 CLI 版本和登录状态".into())
    }
    s
}
fn grok_turns(ledger: &mut Ledger, session: usize, data: &Value) {
    let Some(turns) = data["turns"].as_array() else {
        return;
    };
    for t in turns {
        let Some(at) = t["endedAt"].as_str().and_then(timestamp) else {
            continue;
        };
        let Some(models) = t["modelUsage"].as_object() else {
            continue;
        };
        for (model, v) in models {
            let Ok(counts) = serde_json::from_value::<Counts>(v.clone()) else {
                continue;
            };
            ledger.push(Row {
                session,
                last: at,
                model: model.clone(),
                counts,
                turns: u64::from(t["primaryModelId"] == *model),
                cost: v["costUsd"].as_f64(),
                ..Default::default()
            })
        }
    }
}
pub async fn grok_history() -> (Vec<Row>, bool) {
    let Some(list) = output("grok", &["sessions", "list", "--all", "--limit", "1000"]).await else {
        return (vec![], true);
    };
    let ids: Vec<_> = String::from_utf8_lossy(&list)
        .lines()
        .filter_map(|l| uuid::Uuid::parse_str(l.split_whitespace().next()?).ok())
        .collect();
    let mut ledger = Ledger::default();
    let mut incomplete = ids.len() >= 1000;
    // Limit concurrent CLI processes, keep completed turns on a slow or offline daemon.
    let work = async {
        let mut tasks = tokio::task::JoinSet::new();
        for (i, id) in ids.into_iter().enumerate() {
            tasks.spawn(async move { (i, request("grok", &["usage", &id.to_string()]).await) });
            if tasks.len() >= 4 {
                match tasks.join_next().await {
                    Some(Ok((idx, Some(v)))) => grok_turns(&mut ledger, idx, &v),
                    _ => incomplete = true,
                }
            }
        }
        while let Some(result) = tasks.join_next().await {
            if let Ok((idx, Some(v))) = result {
                grok_turns(&mut ledger, idx, &v)
            } else {
                incomplete = true
            }
        }
    };
    if timeout(Duration::from_secs(14), work).await.is_err() {
        incomplete = true
    }
    (ledger.rows(), incomplete)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_independent_antigravity_windows_and_unknown_reset() {
        let mut s = Snapshot::default();
        agy(
            &mut s,
            &json!({"command":{"data":{"groups":[
             {"name":"Gemini Models","buckets":[{"window":"weekly","remaining_fraction":0.5},{"window":"5h","remaining_fraction":0.12,"reset_time":"2026-12-18T03:00:00Z"}]},
             {"name":"Claude and GPT models","buckets":[{"window":"weekly","remaining_fraction":1.0},{"window":"5h","remaining_fraction":0.2}]}
            ]}}}),
        );
        assert_eq!(s.limits.len(), 4);
        assert_eq!(s.limits[1].minutes, 300);
        assert!(s.limits[1].reset.is_some());
        assert_ne!(s.limits[0].group, s.limits[2].group);
        assert_eq!(s.limits[2].reset, None);
        assert_eq!(s.limits[3].remaining, 20.);
    }
    #[test]
    fn primary_can_be_weekly_and_missing_counters_are_not_zero() {
        let mut s = Snapshot::default();
        codex_limits(
            &mut s,
            &json!({"rateLimits":{"primary":{"windowDurationMins":10080,"usedPercent":1},"secondary":null}}),
        );
        assert_eq!(s.limits.len(), 1);
        assert_eq!(s.limits[0].remaining, 99.);
        assert_eq!(s.limits[0].minutes, 10080);
        assert_eq!(s.resets, None);
    }
    #[test]
    fn grok_keeps_billed_amount_separate_from_turn_cost() {
        let mut s = Snapshot::default();
        grok(
            &mut s,
            &json!({"period":"weekly","usedPercent":80.5,"payAsYouGo":{"usedCents":200}}),
        );
        assert_eq!(s.pay_cents, Some(200));
        assert_eq!(s.limits[0].remaining, 19.5);
        let mut ledger = Ledger::default();
        grok_turns(
            &mut ledger,
            1,
            &json!({"session":{"totalTokens":90},"turns":[{"endedAt":chrono::Local::now().to_rfc3339(),"primaryModelId":"x","modelUsage":{"x":{"totalTokens":80,"modelCalls":2},"y":{"totalTokens":10,"modelCalls":1}}}]}),
        );
        let rows = ledger.rows();
        assert_eq!(rows.iter().map(|r| r.counts.total).sum::<u64>(), 90);
        assert_eq!(rows.iter().map(|r| r.turns).sum::<u64>(), 1);
        assert!(rows.iter().all(|r| r.cost.is_none()));
    }
}
