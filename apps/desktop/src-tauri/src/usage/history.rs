use chrono::{DateTime, Days, Local};
use serde::{Deserialize, Serialize};
use sololab_protocol::AgentProviderId;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
};

#[derive(Default, Clone, Serialize, Deserialize, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Counts {
    #[serde(alias = "input_tokens", alias = "inputTokens")]
    pub input: u64,
    #[serde(alias = "output_tokens", alias = "outputTokens")]
    pub output: u64,
    #[serde(alias = "total_tokens", alias = "totalTokens")]
    pub total: u64,
    #[serde(
        alias = "cached_input_tokens",
        alias = "cache_read_tokens",
        alias = "cachedReadTokens"
    )]
    pub cache_read: Option<u64>,
    #[serde(alias = "cache_write_input_tokens", alias = "cacheCreationTokens")]
    pub cache_write: Option<u64>,
    #[serde(
        alias = "reasoning_output_tokens",
        alias = "thinking_tokens",
        alias = "reasoningTokens"
    )]
    pub reasoning: Option<u64>,
    #[serde(alias = "modelCalls")]
    pub calls: u64,
}
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Row {
    pub day: String,
    pub model: String,
    pub session: usize,
    #[serde(flatten)]
    pub counts: Counts,
    pub turns: u64,
    pub users: u64,
    pub assistants: u64,
    pub tools: u64,
    pub results: u64,
    pub seconds: Option<u64>,
    pub cost: Option<f64>,
    pub effort: Option<String>,
    pub speed: Option<String>,
    pub last: i64,
    pub context: Option<u64>,
    pub window: Option<u64>,
    #[serde(skip)]
    pub pi_provider: Option<String>,
}

#[derive(Default)]
pub(super) struct Ledger(BTreeMap<(String, String, usize), Row>);
fn add<T: std::ops::Add<Output = T> + Copy>(to: &mut Option<T>, value: Option<T>) {
    if let Some(v) = value {
        *to = Some(match *to {
            Some(t) => t + v,
            None => v,
        })
    }
}
impl Ledger {
    pub fn push(&mut self, mut r: Row) {
        let Some(date) = DateTime::from_timestamp(r.last, 0) else {
            return;
        };
        let day = date.with_timezone(&Local).date_naive();
        if day < Local::now().date_naive() - Days::new(280) {
            return;
        }
        r.day = day.to_string();
        if r.model.is_empty() {
            r.model = "未知模型".into()
        }
        let key = (r.day.clone(), r.model.clone(), r.session);
        let Some(old) = self.0.get_mut(&key) else {
            self.0.insert(key, r);
            return;
        };
        let (a, b) = (&mut old.counts, r.counts);
        a.input += b.input;
        a.output += b.output;
        a.total += b.total;
        a.calls += b.calls;
        add(&mut a.cache_read, b.cache_read);
        add(&mut a.cache_write, b.cache_write);
        add(&mut a.reasoning, b.reasoning);
        old.turns += r.turns;
        old.users += r.users;
        old.assistants += r.assistants;
        old.tools += r.tools;
        old.results += r.results;
        add(&mut old.seconds, r.seconds);
        add(&mut old.cost, r.cost);
        if r.last >= old.last {
            old.last = r.last;
            old.effort = r.effort;
            old.speed = r.speed;
            old.context = r.context;
            old.window = r.window;
        }
    }
    pub fn rows(self) -> Vec<Row> {
        self.0.into_values().collect()
    }
}

pub fn timestamp(s: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp())
}

// Decode only accounting fields. In particular, skip message bodies, tool arguments and paths.
#[derive(Deserialize)]
struct CodexLine {
    timestamp: String,
    payload: CodexPayload,
}
#[derive(Deserialize)]
struct CodexPayload {
    #[serde(rename = "type")]
    kind: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    service_tier: Option<String>,
    info: Option<Info>,
    duration_ms: Option<u64>,
}
#[derive(Deserialize)]
struct Info {
    total_token_usage: Option<Counts>,
    last_token_usage: Option<Counts>,
    model_context_window: Option<u64>,
}
#[derive(Deserialize)]
struct AgyLine {
    #[serde(rename = "type")]
    kind: String,
    created_at: String,
    model: Option<String>,
    #[serde(flatten)]
    counts: Counts,
}
#[derive(Deserialize)]
struct PiLine {
    message: PiMessage,
}
#[derive(Deserialize)]
struct PiMessage {
    role: String,
    provider: Option<String>,
    #[serde(rename = "stopReason")]
    stop_reason: Option<String>,
    model: Option<String>,
    timestamp: i64,
    usage: Option<PiUsage>,
    #[serde(default, deserialize_with = "blocks")]
    content: Vec<Block>,
}
// Users can send plain strings, while assistant messages use typed blocks.
fn blocks<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<Block>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Content {
        Blocks(Vec<Block>),
        Other(serde::de::IgnoredAny),
    }
    Ok(match Content::deserialize(d)? {
        Content::Blocks(v) => v,
        Content::Other(_) => vec![],
    })
}
#[derive(Deserialize)]
struct Block {
    #[serde(rename = "type")]
    kind: String,
}
#[derive(Deserialize)]
struct PiUsage {
    #[serde(flatten)]
    counts: Counts,
    cost: Option<PiCost>,
}
#[derive(Deserialize)]
struct PiCost {
    total: f64,
}

fn scan(
    mut reader: impl BufRead,
    provider: &AgentProviderId,
    session: usize,
    ledger: &mut Ledger,
) -> std::io::Result<()> {
    use AgentProviderId::*;
    let mut model = String::new();
    let mut effort = None;
    let mut speed = None;
    let mut previous = None;
    let mut users = 0;
    let mut results = 0;
    let mut start = None;
    let mut buf = String::new();
    loop {
        buf.clear();
        if reader.read_line(&mut buf)? == 0 {
            break;
        }
        let mut row = Row {
            session,
            ..Default::default()
        };
        match provider {
            Codex => {
                if !buf.contains("\"turn_context\"")
                    && !buf.contains("\"token_count\"")
                    && !buf.contains("\"task_complete\"")
                {
                    continue;
                }
                let Ok(line) = serde_json::from_str::<CodexLine>(&buf) else {
                    continue;
                };
                let Some(at) = timestamp(&line.timestamp) else {
                    continue;
                };
                row.last = at;
                let p = line.payload;
                if let Some(m) = p.model {
                    model = m;
                    effort = p.effort;
                    speed = p.service_tier;
                    continue;
                }
                row.model = model.clone();
                row.effort = effort.clone();
                row.speed = speed.clone();
                match p.kind.as_deref() {
                    Some("task_complete") => {
                        row.turns = 1;
                        row.seconds = p.duration_ms.map(|d| d / 1000);
                    }
                    Some("token_count") => {
                        let Some(info) = p.info else { continue };
                        // Rate-limit-only events repeat the previous cumulative counter.
                        let Some(total) = info.total_token_usage else {
                            continue;
                        };
                        if previous == Some(total.total) {
                            continue;
                        }
                        previous = Some(total.total);
                        let Some(c) = info.last_token_usage else {
                            continue;
                        };
                        row.window = info.model_context_window;
                        row.context = Some(c.total);
                        row.counts = c;
                        row.counts.calls = 1;
                    }
                    _ => continue,
                }
            }
            Agy => {
                if !buf.contains("\"USER_INPUT\"") && !buf.contains("\"PLANNER_RESPONSE\"") {
                    continue;
                }
                let Ok(line) = serde_json::from_str::<AgyLine>(&buf) else {
                    continue;
                };
                let Some(at) = timestamp(&line.created_at) else {
                    continue;
                };
                if line.kind == "USER_INPUT" {
                    start = Some(at);
                    continue;
                }
                if line.kind != "PLANNER_RESPONSE" {
                    continue;
                }
                row.model = line.model.unwrap_or_default();
                row.last = at;
                row.counts = line.counts;
                // Antigravity reports new input and cache reads separately.
                row.counts.input += row.counts.cache_read.unwrap_or(0);
                if row.counts.total == 0 {
                    row.counts.total = row.counts.input + row.counts.output
                }
                row.counts.calls = 1;
                if let Some(begin) = start.take() {
                    row.turns = 1;
                    row.seconds = u64::try_from(at - begin).ok()
                }
            }
            Pi => {
                let Ok(line) = serde_json::from_str::<PiLine>(&buf) else {
                    continue;
                };
                let m = line.message;
                match m.role.as_str() {
                    "user" => {
                        users += 1;
                        continue;
                    }
                    "toolResult" => {
                        results += 1;
                        continue;
                    }
                    "assistant" => (),
                    _ => continue,
                }
                let Some(usage) = m.usage else { continue };
                if matches!(m.stop_reason.as_deref(), Some("aborted" | "error"))
                    && usage.counts.total == 0
                    && usage.counts.input == 0
                    && usage.counts.output == 0
                {
                    users = 0;
                    results = 0;
                    continue;
                }
                row.pi_provider = m.provider;
                row.model = m.model.unwrap_or_default();
                row.last = m.timestamp / 1000;
                row.users = users;
                row.turns = users;
                row.assistants = 1;
                row.results = results;
                users = 0;
                results = 0;
                row.tools = m.content.iter().filter(|b| b.kind == "toolCall").count() as u64;
                row.counts = usage.counts;
                row.counts.calls = 1;
                row.counts.input +=
                    row.counts.cache_read.unwrap_or(0) + row.counts.cache_write.unwrap_or(0);
                if row.counts.total == 0 {
                    row.counts.total = row.counts.input + row.counts.output;
                }
                row.context = Some(row.counts.total);
                row.cost = usage.cost.map(|c| c.total)
            }
            _ => break,
        }
        ledger.push(row)
    }
    Ok(())
}

fn files(root: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for file in entries.flatten() {
        let Ok(kind) = file.file_type() else { continue };
        let path = file.path();
        if kind.is_dir() && depth > 0 {
            files(&path, depth - 1, out)
        } else if kind.is_file() && path.extension().is_some_and(|s| s == "jsonl") {
            out.push(path)
        }
    }
}
pub fn read(provider: AgentProviderId) -> (Vec<Row>, bool) {
    let Some(home) = dirs::home_dir() else {
        return (vec![], true);
    };
    let mut paths = vec![];
    match provider {
        AgentProviderId::Agy => {
            if let Ok(entries) = fs::read_dir(home.join(".gemini/antigravity-cli/brain")) {
                for dir in entries.flatten() {
                    if !dir.file_type().is_ok_and(|t| t.is_dir()) {
                        continue;
                    }
                    let path = dir.path().join(".system_generated/logs/transcript.jsonl");
                    if path.is_file() && !path.is_symlink() {
                        paths.push(path)
                    }
                }
            }
        }
        AgentProviderId::Pi => files(
            &std::env::var_os("PI_CODING_AGENT_SESSION_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|| {
                    std::env::var_os("PI_CODING_AGENT_DIR")
                        .map(PathBuf::from)
                        .unwrap_or_else(|| home.join(".pi/agent"))
                        .join("sessions")
                }),
            1,
            &mut paths,
        ),
        AgentProviderId::Codex => {
            let base = std::env::var_os("CODEX_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(".codex"));
            for dir in ["sessions", "archived_sessions"] {
                files(&base.join(dir), 3, &mut paths)
            }
        }
        _ => (),
    }
    let mut ledger = Ledger::default();
    let mut incomplete = false;
    for (i, path) in paths.into_iter().enumerate() {
        if path
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|t| t.elapsed().is_ok_and(|d| d.as_secs() > 282 * 86400))
        {
            continue;
        }
        if File::open(path)
            .and_then(|f| scan(BufReader::new(f), &provider, i, &mut ledger))
            .is_err()
        {
            incomplete = true
        }
    }
    (ledger.rows(), incomplete)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    fn fixture(provider: AgentProviderId, events: Vec<Value>) -> Vec<Row> {
        let mut ledger = Ledger::default();
        let lines = events
            .into_iter()
            .map(|v| v.to_string())
            .collect::<Vec<_>>()
            .join("\n");
        scan(lines.as_bytes(), &provider, 1, &mut ledger).unwrap();
        ledger.rows()
    }
    #[test]
    fn codex_repeated_quota_notifications_do_not_duplicate_usage() {
        let now = Local::now().to_rfc3339();
        let context = json!({"type":"turn_context","timestamp":now,"payload":{"model":"one","effort":"high"}});
        let event = json!({"timestamp":now,"payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":120},"last_token_usage":{"input_tokens":90,"cached_input_tokens":80,"output_tokens":30,"reasoning_output_tokens":10,"total_tokens":120}}}});
        let rows = fixture(AgentProviderId::Codex, vec![context, event.clone(), event]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].counts.calls, 1);
        assert_eq!(rows[0].counts.total, 120);
        assert_eq!(rows[0].counts.input, 90);
        assert_eq!(rows[0].effort.as_deref(), Some("high"));
    }
    #[test]
    fn agy_separates_models_includes_cache_once_and_skips_content() {
        let now = Local::now().to_rfc3339();
        let mut events =
            vec![json!({"type":"USER_INPUT","created_at":now,"content":"not exported"})];
        for model in ["alpha", "alpha", "beta"] {
            events.push(json!({"type":"PLANNER_RESPONSE","model":model,"created_at":now,"cache_read_tokens":45,"input_tokens":10,"output_tokens":5,"content":"not exported"}))
        }
        let rows = fixture(AgentProviderId::Agy, events);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].counts.input, 110);
        assert_eq!(rows[0].counts.total, 120);
        assert_eq!(rows[0].turns, 1);
        assert!(!serde_json::to_string(&rows)
            .unwrap()
            .contains("not exported"));
    }
    #[test]
    fn pi_counts_cache_tools_and_excludes_empty_aborts() {
        let t = Local::now().timestamp_millis();
        let rows = fixture(
            AgentProviderId::Pi,
            vec![
                json!({"message":{"timestamp":t,"role":"assistant","stopReason":"aborted","usage":{"input":0,"output":0}}}),
                json!({"message":{"timestamp":t,"role":"user","content":"text"}}),
                json!({"message":{"timestamp":t,"role":"assistant","model":"one","content":[{"type":"toolCall"}],"usage":{"input":3,"output":2,"cacheRead":10,"cacheWrite":4,"totalTokens":19,"cost":{"total":0.01}}}}),
            ],
        );
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].users, 1);
        assert_eq!(rows[0].tools, 1);
        assert_eq!(rows[0].counts.input, 17);
        assert_eq!(rows[0].counts.total, 19);
        assert_eq!(rows[0].cost, Some(0.01));
    }
}
