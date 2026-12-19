//! Application-wide memory. Only the settings command can approve proposals or change policy.
mod turn;
use crate::local_db::*;
use anyhow::{bail, ensure, Context, Result};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sololab_protocol::memory::{MemoryMode, MemoryRequest};
use std::{path::Path, time::Duration};
pub use turn::{MemoryCapture, TurnMemory};

pub struct Memory {
    pub(crate) db: Connection,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Entry {
    pub id: String,
    pub revision: i64,
    pub title: String,
    pub text: String,
    pub pinned: bool,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub author: String,
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

impl Entry {
    fn new(title: String, text: String) -> Self {
        Self {
            id: new_id(),
            revision: 0,
            title,
            text,
            pinned: false,
            tags: vec![],
            updated_at: String::new(),
            author: String::new(),
        }
    }
}

fn memory_mode(tx: &Connection) -> Result<MemoryMode> {
    preference(tx, "memoryMode", MemoryMode::Review)
}

fn read(tx: &Connection, id: &str) -> Result<Entry> {
    let body: String = tx
        .query_row("SELECT body FROM memories WHERE id=?", [id], |r| r.get(0))
        .context("找不到这条记忆")?;
    Ok(serde_json::from_str(&body)?)
}

fn list(tx: &Connection, sql: &str, ids: &[&str]) -> Result<Vec<Value>> {
    let mut stmt = tx.prepare(sql)?;
    let mut rows = stmt.query(rusqlite::params_from_iter(ids))?;
    let mut result = vec![];
    while let Some(row) = rows.next()? {
        result.push(serde_json::from_str(row.get_ref(0)?.as_str()?)?);
    }
    Ok(result)
}

fn index(tx: &Connection) -> Result<Value> {
    let suggestions = list(
        tx,
        "SELECT json_object(
            'id',id, 'title',json_extract(body,'$.title'), 'text',json_extract(body,'$.text'),
            'action',CASE WHEN forget THEN 'forget' WHEN json_extract(body,'$.revision')=0
                          THEN 'create' ELSE 'update' END
         ) FROM suggestions ORDER BY rowid",
        &[],
    )?;
    let items = list(
        tx,
        "SELECT body FROM memories ORDER BY json_extract(body,'$.updatedAt') DESC",
        &[],
    )?;
    Ok(json!({
        "memoryMode": memory_mode(tx)?,
        "recallMemory": preference(tx,"recallMemory",true)?,
        "extractMemory": preference(tx,"extractMemory",true)?,
        "items": items,
        "suggestions": suggestions,
    }))
}

fn submit(
    tx: &Connection,
    entry: &Entry,
    author: &str,
    mode: MemoryMode,
    forget: bool,
) -> Result<Value> {
    ensure!(mode != MemoryMode::Manual, "手动模式下只有用户可以修改记忆");
    let current: Option<i64> = tx
        .query_row(
            "SELECT json_extract(body,'$.revision') FROM memories WHERE id=?",
            [&entry.id],
            |r| r.get(0),
        )
        .optional()?;
    ensure!(
        current.unwrap_or(0) == entry.revision && (!forget || current.is_some()),
        "记忆已更改或删除，请刷新后重试"
    );
    if mode == MemoryMode::Review {
        let id = new_id();
        tx.execute(
            "INSERT INTO suggestions VALUES(?,?,?,?)",
            params![id, serde_json::to_string(entry)?, author, forget],
        )?;
        return Ok(json!({"pending":true,"suggestionId":id}));
    }
    if forget {
        tx.execute("DELETE FROM memories WHERE id=?", [&entry.id])?;
        tx.execute("DELETE FROM revisions WHERE id=?", [&entry.id])?;
        tx.execute(
            "DELETE FROM suggestions WHERE json_extract(body,'$.id')=?",
            [&entry.id],
        )?;
        return Ok(json!({"forgotten":true}));
    }
    let mut body = serde_json::to_value(entry)?;
    body["author"] = json!(author);
    body["updatedAt"] = json!(Utc::now().to_rfc3339());
    let rev = entry.revision + 1;
    body["revision"] = json!(rev);
    tx.execute(
        "INSERT INTO revisions VALUES(?,?,?)",
        params![entry.id, rev, body.to_string()],
    )?;
    tx.execute(
        "INSERT OR REPLACE INTO memories VALUES(?,?)",
        params![entry.id, body.to_string()],
    )?;
    Ok(json!({"id":entry.id,"revision":rev}))
}

impl Memory {
    // Opening a bare connection lets the importer create the schema and load the
    // legacy data in the same transaction. Never expose a partial v1 database.
    pub(crate) fn connect(root: &Path) -> Result<Self> {
        ensure!(root.is_absolute(), "需要本机应用数据目录");
        let dir = root.join("memory");
        std::fs::create_dir_all(&dir)?;
        let db = Connection::open(dir.join("memory.sqlite3"))?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")?;
        Ok(Self { db })
    }

    pub fn open(root: &Path) -> Result<Self> {
        let Self { mut db } = Self::connect(root)?;
        let version =
            |c: &Connection| c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0));
        if version(&db)? == 0 {
            if root.join("notes/notes.sqlite3").try_exists()? {
                crate::notes::Notes::open(root)?;
            }
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            if version(&tx)? == 0 {
                tx.execute_batch(include_str!("schema.sql"))?;
            }
            tx.commit()?;
        }
        ensure!(version(&db)? == 1, "请升级 SoloLab 后打开记忆库");
        Ok(Self { db })
    }

    pub fn execute(&mut self, request: MemoryRequest) -> Result<Value> {
        use MemoryRequest::*;
        let behavior = match &request {
            Index | History { .. } => TransactionBehavior::Deferred,
            _ => TransactionBehavior::Immediate,
        };
        let tx = self.db.transaction_with_behavior(behavior)?;
        match request {
            Index => {}
            History { id } => {
                return Ok(json!(list(
                    &tx,
                    "SELECT body FROM revisions WHERE id=? ORDER BY revision DESC",
                    &[&id]
                )?))
            }
            SetMode { mode } => {
                set_preference(&tx, "memoryMode", mode)?;
            }
            SetRecall { enabled } => {
                set_preference(&tx, "recallMemory", enabled)?;
            }
            SetExtract { enabled } => {
                set_preference(&tx, "extractMemory", enabled)?;
            }
            Review { id, accept } => {
                if accept {
                    let (body, author, forget): (String, String, bool) = tx
                        .query_row(
                            "SELECT body,author,forget FROM suggestions WHERE id=?",
                            [&id],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                        )
                        .context("建议已处理")?;
                    submit(
                        &tx,
                        &serde_json::from_str(&body)?,
                        &author,
                        MemoryMode::Auto,
                        forget,
                    )?;
                }
                tx.execute("DELETE FROM suggestions WHERE id=?", [id])?;
            }
            Save {
                id,
                expected_revision,
                title,
                text,
                pinned,
            } => {
                ensure!(
                    !title.trim().is_empty() && !text.trim().is_empty(),
                    "请填写标题和内容"
                );
                let mut entry = if let Some(id) = id {
                    read(&tx, &id)?
                } else {
                    Entry::new(String::new(), String::new())
                };
                ensure!(
                    entry.revision == expected_revision,
                    "记忆已更新，请重新打开"
                );
                entry.title = title;
                entry.text = text;
                entry.pinned = pinned;
                submit(&tx, &entry, "user", MemoryMode::Auto, false)?;
            }
            Forget {
                id,
                expected_revision,
            } => {
                let entry = read(&tx, &id)?;
                ensure!(
                    entry.revision == expected_revision,
                    "记忆已更新，请重新打开"
                );
                submit(&tx, &entry, "user", MemoryMode::Auto, true)?;
            }
        }
        let state = index(&tx)?;
        tx.commit()?;
        Ok(state)
    }

    pub fn agent(&mut self, session: &str, tool: &str, args: &Value) -> Result<Value> {
        let behavior = match tool {
            "memory_search" | "memory_read" => TransactionBehavior::Deferred,
            _ => TransactionBehavior::Immediate,
        };
        let tx = self.db.transaction_with_behavior(behavior)?;
        let field = |key: &str| {
            args[key]
                .as_str()
                .filter(|v| !v.trim().is_empty())
                .with_context(|| format!("请提供 {key}"))
        };
        match tool {
            "memory_read" | "memory_search" => {
                ensure!(preference(&tx, "recallMemory", true)?, "用户已关闭记忆召回");
                if tool == "memory_read" {
                    return Ok(json!(read(&tx, field("id")?)?));
                }
                let q = args["query"].as_str().unwrap_or_default().to_lowercase();
                let mut hits = Vec::new();
                for item in list(
                    &tx,
                    "SELECT body FROM memories ORDER BY json_extract(body,'$.updatedAt') DESC",
                    &[],
                )? {
                    let e: Entry = serde_json::from_value(item)?;
                    if e.title.to_lowercase().contains(&q) || e.text.to_lowercase().contains(&q) {
                        hits.push(json!({"id":e.id,"title":e.title,"revision":e.revision,"excerpt":turn::clip(&e.text,240)}));
                        if hits.len() == 50 {
                            break;
                        }
                    }
                }
                Ok(json!({"items":hits}))
            }
            "memory_create" | "memory_update" | "memory_forget" => {
                let author = format!("agent:{session}");
                let key = receipt(&author, field("requestId")?, &(tool, args))?;
                if let Some(v) = replay(&tx, &key)? {
                    return Ok(v);
                }
                let mut entry = if tool == "memory_create" {
                    Entry::new(String::new(), String::new())
                } else {
                    ensure!(preference(&tx, "recallMemory", true)?, "用户已关闭记忆召回");
                    let entry = read(&tx, field("id")?)?;
                    ensure!(
                        args["expectedRevision"].as_i64() == Some(entry.revision),
                        "请先读取最新版本"
                    );
                    entry
                };
                if tool != "memory_forget" {
                    entry.title = field("title")?.to_owned();
                    entry.text = field("text")?.to_owned();
                    ensure!(
                        entry.title.chars().count() <= 512 && entry.text.chars().count() <= 131072,
                        "记忆过长"
                    );
                }
                let result = submit(
                    &tx,
                    &entry,
                    &author,
                    memory_mode(&tx)?,
                    tool == "memory_forget",
                )?;
                record(&tx, key, &result)?;
                tx.commit()?;
                Ok(result)
            }
            _ => bail!("未知记忆工具"),
        }
    }
}

#[cfg(test)]
mod tests;
