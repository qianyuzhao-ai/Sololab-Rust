//! Undo data stays in the host, outside the transcript, MCP responses and database.
use super::*;

pub struct MemoryChange {
    pub title: String,
    pub action: &'static str,
    id: String,
    revision: i64,
    pending: Option<String>,
    deleted: Option<Deleted>,
}

pub(super) struct Deleted {
    history: Vec<Value>,
    suggestions: Vec<(String, String, String, bool)>,
}

pub(super) fn snapshot(tx: &Connection, entry: &Entry, forget: bool) -> Result<Option<Deleted>> {
    if !forget {
        return Ok(None);
    }
    let history = list(
        tx,
        "SELECT body FROM revisions WHERE id=? ORDER BY revision",
        &[&entry.id],
    )?;
    let mut stmt = tx.prepare(
        "SELECT id,body,author,forget FROM suggestions WHERE json_extract(body,'$.id')=?",
    )?;
    let suggestions = stmt
        .query_map([&entry.id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Some(Deleted {
        history,
        suggestions,
    }))
}

impl MemoryChange {
    pub(super) fn new(entry: &Entry, result: &Value, deleted: Option<Deleted>) -> Self {
        let pending = result["suggestionId"].as_str().map(str::to_owned);
        let action = if pending.is_some() {
            "suggest"
        } else if deleted.is_some() {
            "forget"
        } else if entry.revision == 0 {
            "create"
        } else {
            "update"
        };
        Self {
            title: entry.title.clone(),
            action,
            id: entry.id.clone(),
            revision: entry.revision + 1,
            pending,
            deleted,
        }
    }
}

impl Memory {
    pub fn take_changes(&mut self) -> Vec<MemoryChange> {
        std::mem::take(&mut self.changes)
    }

    pub fn undo(&mut self, change: MemoryChange) -> Result<()> {
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(suggestion) = change.pending {
            ensure!(
                tx.execute("DELETE FROM suggestions WHERE id=?", [suggestion])? == 1,
                "建议已处理"
            );
        } else if let Some(deleted) = change.deleted {
            let body = deleted.history.last().context("记忆版本不可用")?;
            tx.execute(
                "INSERT INTO memories VALUES(?,?)",
                params![change.id, body.to_string()],
            )?;
            search::update(&tx, &change.id, body)?;
            for item in &deleted.history {
                tx.execute(
                    "INSERT INTO revisions VALUES(?,?,?)",
                    params![change.id, item["revision"].as_i64(), item.to_string()],
                )?;
            }
            for row in deleted.suggestions {
                tx.execute("INSERT INTO suggestions VALUES(?,?,?,?)", row)?;
            }
        } else {
            let current = read(&tx, &change.id)?;
            ensure!(
                current.revision == change.revision,
                "记忆已有后续修改，请在设置中查看历史版本"
            );
            if current.revision == 1 {
                submit(&tx, &current, "user", MemoryMode::Auto, true)?;
            } else {
                let previous: String = tx.query_row(
                    "SELECT body FROM revisions WHERE id=? AND revision=?",
                    params![change.id, current.revision - 1],
                    |r| r.get(0),
                )?;
                let mut entry: Entry = serde_json::from_str(&previous)?;
                entry.revision = current.revision;
                submit(&tx, &entry, "user", MemoryMode::Auto, false)?;
            }
        }
        tx.commit()?;
        Ok(())
    }
}
