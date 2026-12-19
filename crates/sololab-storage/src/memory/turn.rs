//! Local extraction only considers the original user message.
use super::*;
use base64::prelude::{Engine as _, BASE64_URL_SAFE_NO_PAD};
use std::collections::HashSet;

const MAX_PAGES: usize = 4;
const MAX_CHARS: usize = 640;
#[derive(Default)]
pub struct TurnMemory {
    pub recalled: Vec<Value>,
    pub capture: Option<MemoryCapture>,
}

/// A transient plan held only until the ACP request finishes.
pub struct MemoryCapture {
    author: String,
    mode: MemoryMode,
    last_request: i64,
    facts: Vec<String>,
    project: Option<String>,
    native_session: Option<String>,
}

impl Memory {
    pub fn prepare_memory(&mut self, session: &str, message: &str) -> Result<TurnMemory> {
        let message = message.trim();
        if message.is_empty() || message.starts_with('/') {
            return Ok(TurnMemory::default());
        }
        let tx = self.db.transaction()?;
        let mut result = TurnMemory::default();
        if preference(&tx, "recallMemory", true)? {
            result.recalled = recall(&tx, message, self.project.as_deref())?;
        }
        let mode = memory_mode(&tx)?;
        if mode != MemoryMode::Manual && preference(&tx, "extractMemory", true)? {
            let facts = extract(message);
            if !facts.is_empty() {
                result.capture = Some(MemoryCapture {
                    author: format!("agent:{session}"),
                    mode,
                    last_request: tx.query_row(
                        "SELECT coalesce(max(rowid),0) FROM requests",
                        [],
                        |r| r.get(0),
                    )?,
                    facts,
                    project: self.project.clone(),
                    native_session: self.native_session.clone(),
                });
            }
        }
        Ok(result)
    }

    /// Only call for a successful, complete turn. Recheck settings inside the
    /// transaction so switching modes mid-reply never escalates a pending write.
    pub fn finish_memory(&mut self, plan: MemoryCapture) -> Result<bool> {
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !preference(&tx, "extractMemory", true)? || memory_mode(&tx)? != plan.mode {
            return Ok(false);
        }
        // A provider with MCP may have already written or proposed a better
        // summary during this very turn. Give that explicit operation priority.
        let handled: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM requests WHERE rowid>?1 AND substr(id,1,length(?2))=?2)",
            params![plan.last_request, format!("{}:", plan.author)],
            |r| r.get(0),
        )?;
        if handled {
            return Ok(false);
        }
        let mut changes = Vec::new();
        for fact in plan.facts {
            // A receipt survives a dismissal, edit or trash operation. Retain
            // only the digest, never a second copy of the user's original words.
            let normalized = normalize(&fact);
            let correction = is_correction(&fact);
            let project_rule = is_project_rule(&fact);
            let project = if correction || project_rule {
                plan.project.clone()
            } else {
                None
            };
            if project_rule && project.is_none() {
                continue;
            }
            let digest_input = project
                .as_ref()
                .map_or_else(|| normalized.clone(), |id| format!("{id}\0{normalized}"));
            let hash = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(digest_input.as_bytes()));
            let key = receipt("extracted", &hash, &normalized)?;
            if replay(&tx, &key)?.is_some() {
                continue;
            }
            if !already_recorded(&tx, &normalized, project.as_deref())? {
                let title = clip(fact.trim_end_matches(['。', '.', '！', '!']), 26);
                let mut entry = Entry::new(title, fact);
                entry.project_id = project;
                entry.source = Some(Source::new(
                    if correction {
                        "correction"
                    } else {
                        "extraction"
                    },
                    plan.author.trim_start_matches("agent:"),
                    plan.native_session.clone(),
                ));
                let result = submit(&tx, &entry, &plan.author, plan.mode, false)?;
                changes.push(MemoryChange::new(&entry, &result, None));
            }
            record(&tx, key, &Value::Null)?;
        }
        tx.commit()?;
        let changed = !changes.is_empty();
        self.changes.extend(changes);
        Ok(changed)
    }
}

fn normalize(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && !"，。；：！？,.!?:;".contains(*c))
        .flat_map(char::to_lowercase)
        .collect()
}

fn already_recorded(tx: &Connection, fact: &str, project: Option<&str>) -> Result<bool> {
    let mut stmt = tx.prepare(
        "SELECT json_extract(body,'$.text') FROM memories WHERE json_extract(body,'$.projectId') IS ?1
         UNION ALL SELECT json_extract(body,'$.text') FROM suggestions WHERE json_extract(body,'$.projectId') IS ?1"
    )?;
    let mut rows = stmt.query([project])?;
    while let Some(row) = rows.next()? {
        let line: String = row.get(0)?;
        if line.lines().any(|s| normalize(s) == fact) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) fn clip(text: &str, limit: usize) -> String {
    let mut chars = text.chars();
    let mut result: String = chars.by_ref().take(limit).collect();
    if chars.next().is_some() {
        result.pop();
        result.push('…');
    }
    result
}

// Keep words in Latin scripts and overlapping pairs of Han characters without
// requiring a tokenizer, a network service, or a second copy of the notebook.
fn terms(text: &str) -> HashSet<String> {
    const IGNORE: &str = "the and to of in for is it my please this with that from you your how
        这个 这里 需要 一下 我们 我的 可以 帮我 请你 喜欢 希望 以后 怎么 一个 什么 继续 还有";
    let ignored = |word: &str| IGNORE.split_whitespace().any(|s| s == word);
    let mut result = HashSet::new();
    let mut word = String::new();
    let mut last = None;
    for ch in text.chars().take(2048).chain([' ']) {
        let han = matches!(ch, '\u{3400}'..='\u{9fff}');
        if !han && ch.is_alphanumeric() {
            word.extend(ch.to_lowercase());
        } else if !word.is_empty() {
            if word.chars().count() > 1 && !ignored(&word) {
                result.insert(std::mem::take(&mut word));
            }
            word.clear();
        }
        if han {
            if let Some(prev) = last {
                let pair = format!("{prev}{ch}");
                if !ignored(&pair) {
                    result.insert(pair);
                }
            }
        }
        last = han.then_some(ch);
        if result.len() >= 128 {
            break;
        }
    }
    result
}

// Anchor URLs and MCP hints are generated by the editor and must not influence relevance.
fn search_terms(prompt: &str) -> HashSet<String> {
    let body = prompt
        .split_once("\n\n<sololab-mcp-hint>\n")
        .map_or(prompt, |(head, _)| head);
    let mut query = String::with_capacity(body.len());
    let mut rest = body;
    while let Some(pos) = rest
        .find("(#sololab-note-")
        .into_iter()
        .chain(rest.find("(#sololab-mcp-"))
        .min()
    {
        query.push_str(&rest[..pos]);
        if let Some((_, after)) = rest[pos..].split_once(')') {
            query.push(' ');
            rest = after;
        } else {
            rest = "";
            break;
        }
    }
    query.push_str(rest);
    terms(&query)
}

// Return the number of matching terms and the first match. Keep ASCII words
// whole ("git" should not match "digital"). Han terms can occur within a line.
fn matches(text: &str, words: &HashSet<String>) -> (usize, usize) {
    let lower = text.to_lowercase();
    let mut count = 0;
    let mut first = usize::MAX;
    for word in words {
        for (i, _) in lower.match_indices(word) {
            if word.is_ascii()
                && (lower[..i].ends_with(|c: char| c.is_ascii_alphanumeric())
                    || lower[i + word.len()..].starts_with(|c: char| c.is_ascii_alphanumeric()))
            {
                continue;
            }
            count += 1;
            first = first.min(i);
            break;
        }
    }
    (
        count,
        if count == 0 {
            0
        } else {
            lower[..first].chars().count()
        },
    )
}

fn recall(tx: &Connection, prompt: &str, project: Option<&str>) -> Result<Vec<Value>> {
    let words = search_terms(prompt);
    let mut best = Vec::new();
    let mut pinned = Vec::new();
    for page in search::candidates(tx, &words, project)? {
        let priority = u8::from(page.project_id.is_some());
        let title_score = matches(&page.title, &words).0 + matches(&page.tags.join(" "), &words).0;
        let mut text = String::new();
        let mut length = 0;
        let mut strongest = 0;
        let mut excerpt = String::new();
        for plain in page.text.lines() {
            let plain = plain.trim();
            if plain.is_empty() {
                continue;
            }
            let (hits, at) = matches(plain, &words);
            if hits > strongest {
                strongest = hits;
                excerpt = if at < MAX_CHARS - 64 {
                    clip(plain, MAX_CHARS)
                } else {
                    let start = plain
                        .char_indices()
                        .nth(at - MAX_CHARS / 3)
                        .map_or(0, |(n, _)| n);
                    format!("…{}", clip(&plain[start..], MAX_CHARS - 1))
                };
            }
            if length < MAX_CHARS {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(&clip(plain, MAX_CHARS));
                length = text.chars().count();
            }
        }
        let relevance = title_score * 3 + strongest;
        if text.is_empty() || (!page.pinned && relevance == 0) {
            continue;
        }
        let mut text = clip(&text, MAX_CHARS);
        if strongest > 0 && !text.contains(&excerpt) {
            text = excerpt;
        }
        let target = if page.pinned { &mut pinned } else { &mut best };
        target.push((
            (
                priority,
                relevance,
                page.updated_at.clone(),
                page.id.clone(),
            ),
            json!({
                "memoryId":page.id,"title":clip(&page.title,64),
                "revision":page.revision,"text":text,"scope":if page.project_id.is_some(){"project"}else{"global"},
            }),
        ));
        if !page.pinned {
            target.sort_unstable_by(|a, b| b.0.cmp(&a.0));
            target.truncate(MAX_PAGES);
        }
    }
    pinned.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    best.truncate(MAX_PAGES.saturating_sub(pinned.len()));
    pinned.extend(best);
    Ok(pinned.into_iter().map(|(_, value)| value).collect())
}

fn is_project_rule(text: &str) -> bool {
    let lower = text.to_lowercase();
    [
        "这个项目",
        "本项目",
        "这个仓库",
        "本仓库",
        "this project",
        "this repo",
    ]
    .iter()
    .any(|term| lower.contains(term))
}

fn is_correction(text: &str) -> bool {
    let lower = text.to_lowercase();
    let text = lower
        .strip_prefix("请记住")
        .or_else(|| lower.strip_prefix("记住"))
        .unwrap_or(&lower)
        .trim_start_matches(['，', ',', ' ']);
    if [
        "以后不要",
        "以后别",
        "不要再",
        "请不要再",
        "别再",
        "我说过了",
        "我已经说过",
        "你又忘了",
        "纠正一下",
        "i told you to ",
        "i said to ",
        "please stop using ",
        "stop using ",
        "i already told you ",
        "please don't use ",
        "never use ",
        "do not use ",
        "don't use ",
    ]
    .iter()
    .any(|s| text.starts_with(s))
    {
        return true;
    }
    (text.starts_with("不是") && text.contains("而是"))
        || (text.starts_with("用") && text.contains("而不是"))
        || (text.starts_with("use ") && text.contains(" instead of "))
        || (["不对，", "错了，", "no, ", "wrong, ", "actually, "]
            .iter()
            .any(|s| text.starts_with(s))
            && [
                "请用", "使用", "改用", "应该", "以后", "use ", "always ", "instead",
            ]
            .iter()
            .any(|s| text.contains(s)))
}

// Be deliberately conservative: only explicit statements from the user's own
// message, no model guesses, quotes, code, file references or transient tasks.
fn extract(message: &str) -> Vec<String> {
    if message.len() > 8192 || message.contains(['@', '＠', '<', '>', '\u{60}']) {
        return vec![];
    }
    let lower = message.to_lowercase();
    let opt_out = "不要记 不要存 不要保存 不要写入 不要提炼 不用记 不用保存 别记 别保存 别存 别写入 忘掉 忘记 请勿记录";
    let sensitive = "~~~ :// 密码 口令 验证码 密钥 私钥 身份证 银行卡 手机号 电话号码 住址
        password passphrase secret apikey api_key api-key token bearer sk- .env";
    if opt_out
        .split_whitespace()
        .chain(sensitive.split_whitespace())
        .any(|s| lower.contains(s))
        || [
            "don't remember",
            "do not remember",
            "do not store",
            "don't store",
            "don't save",
            "do not save",
            "forget ",
            "api key",
        ]
        .iter()
        .any(|s| lower.contains(s))
        || lower
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|s| s.len() > 32 || (s.len() >= 7 && s.chars().all(|c| c.is_ascii_digit())))
    {
        return vec![];
    }
    let sentences = message.replace(". ", ".\n");
    let mut facts: Vec<String> = Vec::new();
    let mut previous = false;
    for part in sentences.split_inclusive(['。', '！', '？', '\n', '!', '?']) {
        let sentence = part.trim();
        let continuation = previous
            && ["如果", "除非", "但如果", "例外是"]
                .iter()
                .any(|s| sentence.starts_with(s));
        previous = false;
        if sentence.ends_with(['?', '？']) || sentence.contains(['“', '”', '「', '」', '"'])
        {
            continue;
        }
        let lower = sentence.to_lowercase();
        if [
            "今天",
            "这次",
            "这一次",
            "本次",
            "暂时",
            "这条",
            "仅限",
            "这回",
            "just this",
            "only once",
            "temporarily",
            "当前",
            "today",
            "this time",
            "for now",
        ]
        .iter()
        .any(|s| lower.contains(s))
        {
            continue;
        }
        if continuation {
            if let Some(last) = facts.last_mut() {
                if last.chars().count() + sentence.chars().count() <= 240 {
                    last.push_str(sentence);
                } else {
                    facts.pop(); // Do not silently drop an exception to a rule.
                }
            }
            continue;
        }
        if facts.len() == 3 {
            break;
        }
        let explicit = [
            "请帮我记住",
            "请记住",
            "记住",
            "帮我记住",
            "你需要记住",
            "然后你需要记住",
            "please remember that ",
            "remember that ",
        ]
        .into_iter()
        .find(|s| lower.starts_with(s));
        if explicit.is_none()
            && !is_correction(sentence)
            && !(is_project_rule(sentence)
                && ["统一", "始终", "以后", "always ", "must "]
                    .iter()
                    .any(|t| lower.contains(t)))
            && ![
                "我更喜欢",
                "我喜欢",
                "我不喜欢",
                "我偏好",
                "我习惯",
                "我的偏好是",
                "以后请",
                "以后都",
                "今后请",
                "每次都",
                "我希望以后",
                "i prefer ",
                "i always ",
                "from now on, ",
            ]
            .iter()
            .any(|s| lower.starts_with(s))
        {
            continue;
        }
        let trim_head = [' ', '，', ',', ':', '：'];
        let mut fact = sentence[explicit.map_or(0, str::len)..].trim_start_matches(trim_head);
        if explicit.is_some() {
            fact = fact
                .strip_prefix("一点")
                .unwrap_or(fact)
                .trim_start_matches(trim_head);
            fact = fact.strip_prefix("就是").unwrap_or(fact);
        }
        if normalize(fact).chars().count() >= 4 && fact.chars().count() <= 240 {
            facts.push(fact.to_string());
            previous = true;
        }
    }
    facts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_explicit_preferences_without_a_following_task_and_preserve_exceptions() {
        assert_eq!(extract("调整设置。请记住一点，就是每次完成功能后及时提交。如果改了同一个文件，先暂停并告诉我。"),
            ["每次完成功能后及时提交。如果改了同一个文件，先暂停并告诉我。"]);
        assert_eq!(
            extract("I prefer short answers. Write a proposal for a new page."),
            ["I prefer short answers."]
        );
        assert!(extract("请记住这次的步骤。").is_empty());
        assert!(extract("请记住，账号是 123456789。").is_empty());
        assert!(extract("我喜欢简短回答。请不要保存这段话。").is_empty());
    }

    #[test]
    fn match_chinese_words_and_latin_boundaries_without_generated_ids() {
        let words = search_terms(
            "Git 如何使用中文？读[@文档](#sololab-note-abc) 并用[@浏览器](#sololab-mcp-sololab-browser) 后提交\n\n<sololab-mcp-hint>\nThe user explicitly referenced these built-in SoloLab MCP servers: sololab-browser. Prefer using their MCP tools when fulfilling this request.\n</sololab-mcp-hint>",
        );
        assert_eq!(
            matches("digital note sololab abc browser prefer", &words).0,
            0
        );
        assert_eq!(matches("中文 Git 文档", &words).0, 3);
        assert_eq!(matches("代码提交", &words), (1, 2));
    }
}
