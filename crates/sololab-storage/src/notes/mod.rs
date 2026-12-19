//! Global, single-user notebook. All persisted state and projections share one SQLite transaction.
//! No caller passes a filesystem path, project ID or active editor to a note operation.
mod agent;
mod document;
mod images;
mod memory;

pub use memory::{MemoryCapture, TurnMemory};

use self::document::*;
use anyhow::{bail, ensure, Context, Result};
use chrono::{NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior, MAIN_DB};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sololab_protocol::notes::{
    MemoryMode, NoteBlock, NoteDocument, NotePage, NotePreference, NoteReference, NoteRequest,
    NoteStartPage,
};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::Duration,
};

pub struct Notes {
    db: Connection,
    directory: PathBuf,
}

const MEMORY: &str = "memory";
const JOURNAL: &str = "journal";
const CONFLICT: &str = "笔记已在其他位置更新，当前草稿已保留。请先查看最新版本。";

impl Notes {
    pub fn open(root: &Path) -> Result<Self> {
        let directory = root.join("notes");
        std::fs::create_dir_all(&directory)?;
        let mut db = Connection::open(directory.join("notes.sqlite3"))?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
        )?;
        let version =
            |c: &Connection| c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0));
        if version(&db)? == 0 {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            if version(&tx)? == 0 {
                tx.execute_batch(include_str!("schema.sql"))?;
                write(
                    &tx,
                    new_page(MEMORY.into(), "Agent 记忆".into(), None),
                    "system",
                )?;
            }
            tx.commit()?;
        }
        ensure!(
            version(&db)? == 1,
            "笔记库版本较新，请使用更新的 SoloLab 打开"
        );
        Ok(Self { db, directory })
    }

    fn backup(&self) -> Result<String> {
        let dir = self.directory.join("backups");
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(format!(
            "notes-{}-{}.sqlite3",
            Utc::now().format("%Y%m%d-%H%M%S"),
            new_id()
        ));
        let temp = path.with_extension("partial");
        let result = (|| -> Result<()> {
            self.db.backup(MAIN_DB, &temp, None)?;
            let check = Connection::open(&temp)?;
            ensure!(
                check.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0))? == "ok",
                "笔记备份校验失败"
            );
            check.close().map_err(|(_, e)| e)?;
            std::fs::rename(&temp, &path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        result?;
        Ok(path.to_string_lossy().into_owned())
    }

    pub fn execute(&mut self, request: NoteRequest) -> Result<Value> {
        use NoteRequest::*;
        let behavior = match &request {
            Index
            | Read { .. }
            | ReadImage { .. }
            | Search { .. }
            | History { .. }
            | Version { .. } => TransactionBehavior::Deferred,
            Backup => return Ok(json!(self.backup()?)),
            _ => TransactionBehavior::Immediate,
        };
        let tx = self.db.transaction_with_behavior(behavior)?;
        let key = match &request {
            Create { request_id, .. }
            | Save { request_id, .. }
            | SaveCopy { request_id, .. }
            | Daily { request_id, .. }
            | ToggleTask { request_id, .. }
            | Trash { request_id, .. }
            | Restore { request_id, .. }
            | Revert { request_id, .. } => Some(receipt("user", request_id, &request)?),
            _ => None,
        };
        if let Some(key) = &key {
            if let Some(result) = replay(&tx, key)? {
                if result.is_null() {
                    return Ok(result);
                }
                let id = result["id"].as_str().context("无效的笔记写入记录")?;
                let rev = result["revision"].as_i64().context("无效的笔记修订号")?;
                return Ok(json!(version(&tx, id, rev)?));
            }
        }
        let value = match request {
            Backup => unreachable!("handled before starting a transaction"),
            Index => index(&tx)?,
            Read { id } => json!(read(&tx, &id)?),
            ReadImage { id } => json!(images::read(&tx, &id)?),
            StoreImage { data } => json!(images::store(&tx, &data)?),
            Search { query } => json!(search(&tx, &query)?),
            Create {
                title, parent_id, ..
            } => json!(write(&tx, new_page(new_id(), title, parent_id), "user")?),
            Save { document, .. } => {
                ensure!(document.page.revision > 0, "笔记版本无效");
                json!(write(&tx, document, "user")?)
            }
            SaveCopy { document, .. } => {
                let title = format!("{}（草稿）", name(&document.page));
                let mut copy = new_page(new_id(), title, None);
                copy.page.tags = document.page.tags;
                copy.blocks = document.blocks;
                fn rekey(blocks: &mut [NoteBlock]) {
                    for block in blocks {
                        block.id = new_id();
                        rekey(&mut block.children);
                    }
                }
                rekey(&mut copy.blocks);
                json!(write(&tx, copy, "user")?)
            }
            Daily { day, capture, .. } => json!(daily(&tx, &day, capture)?),
            ToggleTask {
                id,
                revision,
                block_id,
                checked,
                ..
            } => {
                let mut doc = checked_page(&tx, &id, revision)?;
                let block = visit_mut(&mut doc.blocks, &block_id)
                    .filter(|b| b.kind == "checkListItem")
                    .context("待办事项已移除")?;
                block.props["checked"] = json!(checked);
                json!(write(&tx, doc, "user")?)
            }
            Trash { id, revision, .. } => {
                let doc = checked_page(&tx, &id, revision)?;
                ensure!(
                    id != MEMORY && id != JOURNAL && doc.page.day.is_none(),
                    "保留的页面不能移入回收站"
                );
                tx.execute(
                    "WITH RECURSIVE branch(id) AS (
                    SELECT ?1 UNION ALL SELECT p.id FROM pages p JOIN branch b ON p.parent_id=b.id
                    WHERE p.trashed_by IS NULL)
                    UPDATE pages SET trashed_by=?1 WHERE id IN branch",
                    [&id],
                )?;
                for child in trashed_branch(&tx, &id)? {
                    refresh_links_to(&tx, &child)?;
                }
                Value::Null
            }
            Restore { id, .. } => {
                let branch = trashed_branch(&tx, &id)?;
                ensure!(
                    tx.execute(
                        "UPDATE pages SET trashed_by=NULL WHERE trashed_by=? AND id=trashed_by",
                        [&id]
                    )? == 1,
                    "该页面已不在回收站"
                );
                tx.execute("UPDATE pages SET trashed_by=NULL WHERE trashed_by=?", [&id])?;
                let mut restored = read(&tx, &id)?;
                if let Some(parent) = &restored.page.parent_id {
                    if !exists(&tx, parent)? {
                        restored.page.parent_id = None;
                    }
                }
                let root = write(&tx, restored, "restore")?;
                for child in branch {
                    if child != id {
                        // A pre-trash edit must not silently overwrite a restored descendant.
                        write(&tx, read(&tx, &child)?, "restore")?;
                    }
                    refresh_links_to(&tx, &child)?;
                }
                json!(root)
            }
            History { id } => {
                let mut stmt=tx.prepare("SELECT revision,title,author,updated_at FROM versions WHERE page_id=? ORDER BY revision DESC LIMIT 100")?;
                let rows = stmt.query_map([id], |r| {
                    Ok(
                        json!({"revision":r.get::<_,i64>(0)?,"title":r.get::<_,String>(1)?,
                    "author":r.get::<_,String>(2)?,"updatedAt":r.get::<_,String>(3)?}),
                    )
                })?;
                Value::Array(rows.collect::<rusqlite::Result<_>>()?)
            }
            Version { id, revision } => json!(version(&tx, &id, revision)?),
            Revert {
                id,
                revision,
                target_revision,
                ..
            } => {
                let mut doc = checked_page(&tx, &id, revision)?;
                let source = version(&tx, &id, target_revision)?;
                doc.page.title = source.page.title;
                doc.page.tags = source.page.tags;
                doc.blocks = source.blocks;
                json!(write(&tx, doc, "restore")?)
            }
            SetMemoryMode { mode } => set_preference(&tx, "memoryMode", mode)?,
            SetPreference { preference } => match preference {
                NotePreference::StartPage(page) => set_preference(&tx, "startPage", page)?,
                NotePreference::ShowBacklinks(show) => set_preference(&tx, "showBacklinks", show)?,
                NotePreference::RecallMemory(enabled) => {
                    set_preference(&tx, "recallMemory", enabled)?
                }
                NotePreference::ExtractMemory(enabled) => {
                    set_preference(&tx, "extractMemory", enabled)?
                }
            },
            ReviewMemory { id, accept } => {
                if accept {
                    let (raw, author): (String, String) = tx.query_row(
                        "SELECT document,author FROM memory_suggestions WHERE id=?",
                        [&id],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )?;
                    let doc: NoteDocument = serde_json::from_str(&raw)?;
                    ensure!(
                        is_memory(&tx, &doc.page)?,
                        "目标已移出 Agent 记忆，请重新确认"
                    );
                    write(&tx, doc, &author)?;
                }
                tx.execute("DELETE FROM memory_suggestions WHERE id=?", [id])?;
                Value::Null
            }
        };
        if let Some(key) = key {
            // Only store the version pointer, never a second copy of the whole page.
            let result = if value.is_null() {
                Value::Null
            } else {
                json!({"id":value["id"],"revision":value["revision"]})
            };
            record(&tx, key, &result)?;
        }
        tx.commit()?;
        Ok(value)
    }

    /// The submitted references form one consistent read snapshot, even if another Agent writes concurrently.
    pub fn context(&mut self, refs: &[NoteReference]) -> Result<Vec<Value>> {
        let tx = self.db.transaction()?;
        let pages = pages(&tx, false)?;
        let titles = titles(&pages);
        let mut seen = std::collections::HashSet::new();
        let mut result = vec![];
        for item in refs {
            let doc = checked_page(&tx, &item.page_id, item.revision)?;
            if !seen.insert(&item.page_id) {
                continue;
            }
            let meta = &doc.page;
            result.push(
                json!({"pageId":meta.id,"title":name(meta),"path":path(&tx,meta)?,
                "tags":meta.tags,"revision":meta.revision,"text":readable(&doc.blocks,&titles,0)}),
            );
        }
        Ok(result)
    }
}

struct Receipt {
    key: String,
    fingerprint: Vec<u8>,
}

fn receipt(author: &str, key: &str, data: &impl serde::Serialize) -> Result<Receipt> {
    ensure!(!key.trim().is_empty() && key.len() <= 128, "无效的请求 ID");
    Ok(Receipt {
        key: format!("{author}:{key}"),
        fingerprint: Sha256::digest(serde_json::to_vec(data)?).to_vec(),
    })
}

fn replay(tx: &Connection, key: &Receipt) -> Result<Option<Value>> {
    let row = tx
        .query_row(
            "SELECT fingerprint,result FROM requests WHERE id=?",
            [&key.key],
            |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?;
    let Some((fingerprint, value)) = row else {
        return Ok(None);
    };
    ensure!(
        key.fingerprint == fingerprint,
        "请求 ID 已用于不同的笔记操作"
    );
    Ok(Some(serde_json::from_str(&value)?))
}

fn record(tx: &Connection, key: Receipt, result: &Value) -> Result<()> {
    tx.execute(
        "INSERT INTO requests(id,fingerprint,result) VALUES (?,?,?)",
        params![key.key, key.fingerprint, result.to_string()],
    )?;
    Ok(())
}

fn exists(tx: &Connection, id: &str) -> Result<bool> {
    Ok(tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pages WHERE id=? AND trashed_by IS NULL)",
        [id],
        |r| r.get(0),
    )?)
}

fn trashed_branch(tx: &Connection, id: &str) -> Result<Vec<String>> {
    let mut stmt = tx.prepare("SELECT id FROM pages WHERE trashed_by=?")?;
    let rows = stmt.query_map([id], |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn page(tx: &Connection, id: &str) -> Result<NotePage> {
    let raw = tx
        .query_row(
            "SELECT meta FROM pages WHERE id=? AND trashed_by IS NULL",
            [id],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .context("找不到该笔记，页面可能已移入回收站")?;
    Ok(serde_json::from_str(&raw)?)
}

fn read(tx: &Connection, id: &str) -> Result<NoteDocument> {
    Ok(NoteDocument {
        page: page(tx, id)?,
        blocks: read_blocks(tx, id)?,
    })
}

fn checked_page(tx: &Connection, id: &str, revision: i64) -> Result<NoteDocument> {
    let doc = read(tx, id)?;
    ensure!(doc.page.revision == revision, CONFLICT);
    Ok(doc)
}

fn version(tx: &Connection, id: &str, revision: i64) -> Result<NoteDocument> {
    let raw = tx
        .query_row(
            "SELECT document FROM versions WHERE page_id=? AND revision=?",
            params![id, revision],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .context("找不到该历史版本")?;
    Ok(serde_json::from_str(&raw)?)
}

fn name(p: &NotePage) -> &str {
    if p.title.trim().is_empty() {
        "未命名笔记"
    } else {
        p.title.trim()
    }
}

fn ancestors(tx: &Connection, p: &NotePage) -> Result<Vec<NotePage>> {
    let mut chain = vec![];
    let mut cursor = p.parent_id.clone();
    while let Some(id) = cursor {
        ensure!(
            id != p.id && chain.len() < 100,
            "不能将笔记移入自身或子页面，页面最多嵌套 100 层"
        );
        let parent = page(tx, &id)?;
        cursor = parent.parent_id.clone();
        chain.push(parent);
    }
    chain.reverse();
    Ok(chain)
}

fn path(tx: &Connection, p: &NotePage) -> Result<Vec<String>> {
    Ok(ancestors(tx, p)?
        .iter()
        .map(|p| name(p).to_owned())
        .collect())
}

fn is_memory(tx: &Connection, p: &NotePage) -> Result<bool> {
    Ok(p.id == MEMORY || ancestors(tx, p)?.iter().any(|a| a.id == MEMORY))
}

fn pages(tx: &Connection, trash: bool) -> Result<Vec<NotePage>> {
    let query = if trash {
        "SELECT meta FROM pages WHERE trashed_by=id ORDER BY rowid DESC"
    } else {
        "SELECT meta FROM pages WHERE trashed_by IS NULL ORDER BY rowid"
    };
    let mut stmt = tx.prepare(query)?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
}

fn titles(pages: &[NotePage]) -> HashMap<String, String> {
    pages
        .iter()
        .map(|p| (p.id.clone(), name(p).to_owned()))
        .collect()
}

fn set_preference(tx: &Connection, key: &str, value: impl serde::Serialize) -> Result<Value> {
    tx.execute(
        "INSERT OR REPLACE INTO preferences(key,value) VALUES (?,?)",
        params![key, serde_json::to_string(&value)?],
    )?;
    Ok(Value::Null)
}

fn preference<T: serde::de::DeserializeOwned>(tx: &Connection, key: &str, default: T) -> Result<T> {
    let value = tx
        .query_row("SELECT value FROM preferences WHERE key=?", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()?;
    Ok(match value {
        Some(raw) => serde_json::from_str(&raw)?,
        None => default,
    })
}

fn memory_mode(tx: &Connection) -> Result<MemoryMode> {
    preference(tx, "memoryMode", MemoryMode::Review)
}

fn index(tx: &Connection) -> Result<Value> {
    let links=tx.prepare("SELECT l.page_id,l.target FROM links l JOIN pages p ON l.page_id=p.id WHERE p.trashed_by IS NULL")?
        .query_map([],|r|Ok(json!({"pageId":r.get::<_,String>(0)?,"targetId":r.get::<_,String>(1)?})))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let tasks=tx.prepare("SELECT b.page_id,b.id,b.plain,b.checked,b.completed_at FROM blocks b JOIN pages p ON b.page_id=p.id
          WHERE b.checked IS NOT NULL AND p.trashed_by IS NULL ORDER BY p.rowid,b.position")?
        .query_map([],|r|Ok(json!({"pageId":r.get::<_,String>(0)?,"blockId":r.get::<_,String>(1)?,
          "text":r.get::<_,String>(2)?,"checked":r.get::<_,bool>(3)?,"completedAt":r.get::<_,Option<String>>(4)?})))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let suggestions=tx.prepare("SELECT id,title,preview FROM memory_suggestions ORDER BY rowid")?
        .query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,"text":r.get::<_,String>(2)?})))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(
        json!({"pages":pages(tx,false)?,"trash":pages(tx,true)?,"links":links,"tasks":tasks,
        "startPage":preference(tx, "startPage", NoteStartPage::Last)?,
        "showBacklinks":preference(tx, "showBacklinks", true)?,
        "recallMemory":preference(tx, "recallMemory", true)?,
        "extractMemory":preference(tx, "extractMemory", true)?,
        "memoryMode":memory_mode(tx)?,"suggestions":suggestions}),
    )
}

fn search(tx: &Connection, query: &str) -> Result<Vec<Value>> {
    search_slice(tx, query, 0, 200)
}

fn search_slice(tx: &Connection, query: &str, offset: i64, limit: i64) -> Result<Vec<Value>> {
    let mut stmt = tx.prepare(
        "SELECT p.id,CASE WHEN instr(p.search,?1)>0 THEN NULL ELSE (
            SELECT b.id FROM blocks b WHERE b.page_id=p.id AND instr(lower(b.plain),?1)>0
            ORDER BY b.position LIMIT 1) END AS hit
         FROM pages p WHERE p.trashed_by IS NULL AND (instr(p.search,?1)>0 OR hit IS NOT NULL)
         ORDER BY hit IS NOT NULL, p.rowid LIMIT ?2 OFFSET ?3",
    )?;
    let rows = stmt.query_map(params![query.trim().to_lowercase(), limit, offset], |r| {
        Ok(json!({"pageId":r.get::<_,String>(0)?,
        "blockId":r.get::<_,Option<String>>(1)?}))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn write(tx: &Connection, mut doc: NoteDocument, author: &str) -> Result<NoteDocument> {
    let p = &mut doc.page;
    ensure!(
        p.title.len() <= 4096 && p.tags.len() <= 128 && p.tags.iter().all(|t| t.len() <= 512),
        "笔记标题或标签过长"
    );
    if p.id == JOURNAL || p.id == MEMORY {
        ensure!(p.parent_id.is_none(), "保留的顶层页面不能移动");
    }
    if p.day.is_some() {
        ensure!(
            p.parent_id.as_deref() == Some(JOURNAL),
            "每日笔记需保留在日记页下"
        );
    }
    let depth = ancestors(tx, p)?.len();
    let mut renamed = false;
    if p.revision != 0 {
        let current = page(tx, &p.id)?;
        renamed = name(&current) != name(p);
        ensure!(p.revision == current.revision, CONFLICT);
        ensure!(current.day == p.day, "不能修改每日笔记的归属日期");
        if current.parent_id != p.parent_id {
            let subtree:usize=tx.query_row("WITH RECURSIVE branch(id,d) AS (
                SELECT ?1,0 UNION ALL SELECT p.id,b.d+1 FROM pages p JOIN branch b ON b.id=p.parent_id)
                SELECT max(d) FROM branch",[&p.id],|r|r.get(0))?;
            ensure!(depth + subtree <= 100, "移动后页面嵌套过深");
        }
    } else {
        ensure!(!exists(tx, &p.id)?, "该笔记已存在");
    }
    p.revision += 1;
    p.updated_at = Utc::now().to_rfc3339();
    let search = format!(
        "{}\n{}",
        name(p),
        p.tags
            .iter()
            .map(|s| format!("#{s}"))
            .collect::<Vec<_>>()
            .join("\n")
    )
    .to_lowercase();
    let meta = serde_json::to_string(p)?;
    let n=tx.execute("INSERT INTO pages(id,parent_id,day,revision,meta,search) VALUES (?1,?2,?3,?4,?5,?6)
        ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,revision=excluded.revision,meta=excluded.meta,search=excluded.search
        WHERE pages.revision=excluded.revision-1 AND pages.trashed_by IS NULL",params![p.id,p.parent_id,p.day,p.revision,meta,search])?;
    ensure!(n == 1, CONFLICT);
    let snapshot = serde_json::to_string(&doc)?;
    ensure!(
        snapshot.len() <= 8 * 1024 * 1024,
        "单篇笔记超过 8 MB，未写入，请拆分页面"
    );
    write_blocks(tx, &doc)?;
    let p = &doc.page;
    if renamed {
        refresh_links_to(tx, &p.id)?;
    }
    tx.execute("INSERT INTO versions(page_id,revision,title,author,updated_at,document) VALUES (?,?,?,?,?,?)",
        params![p.id,p.revision,p.title,author,p.updated_at,snapshot])?;
    // Keep a bounded undo window for frequent autosaves and longer-lived checkpoints for Agent changes.
    tx.execute(
        "DELETE FROM versions WHERE page_id=?1 AND revision<=?2-100 AND author='user'
        AND revision NOT IN (SELECT revision-1 FROM versions WHERE page_id=?1 AND author!='user')",
        params![p.id, p.revision],
    )?;
    Ok(doc)
}

fn daily(tx: &Connection, day: &str, capture: Option<String>) -> Result<NoteDocument> {
    let date = NaiveDate::parse_from_str(day, "%Y-%m-%d").context("日记日期无效")?;
    ensure!(day == date.to_string(), "请使用 YYYY-MM-DD 日期");
    if !exists(tx, JOURNAL)? {
        write(
            tx,
            new_page(JOURNAL.into(), "每日笔记".into(), None),
            "system",
        )?;
    }
    let id = format!("day-{day}");
    let mut doc = if exists(tx, &id)? {
        read(tx, &id)?
    } else {
        let mut daily = new_page(
            id,
            date.format("%Y 年 %m 月 %d 日").to_string(),
            Some(JOURNAL.into()),
        );
        daily.page.day = Some(day.into());
        daily
    };
    if let Some(text) = capture {
        ensure!(!text.trim().is_empty(), "随手记录不能为空");
        if doc.page.revision == 0 {
            doc.blocks.clear();
        }
        doc.blocks.push(paragraph(&text));
    } else if doc.page.revision != 0 {
        return Ok(doc);
    }
    write(tx, doc, "user")
}

#[cfg(test)]
mod tests;
