//! One-time transfer from v1. Lock notes first, then memory. Commit the destination
//! before removing anything. A retry after a crash skips the committed import.
use super::*;
use crate::memory::{Entry, Memory};

impl Notes {
    pub(super) fn migrate_legacy(&mut self, root: &Path) -> Result<()> {
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if tx.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? != 1 {
            return Ok(());
        }
        // Backup API reads through a second WAL connection while the writer prevents changes.
        let snapshot = Self {
            db: Connection::open(self.directory.join("notes.sqlite3"))?,
            directory: self.directory.clone(),
        };
        snapshot.backup()?;
        tx.execute_batch(
            "CREATE TEMP TABLE legacy_ids AS WITH RECURSIVE tree(id) AS (
                SELECT id FROM pages WHERE id='memory'
                UNION SELECT p.id FROM pages p JOIN tree t ON t.id=p.parent_id
             ) SELECT id FROM tree;",
        )?;
        let mut memory = Memory::connect(root)?;
        let dest = memory
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        match dest.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? {
            0 => dest.execute_batch(include_str!("../memory/schema.sql"))?,
            1 | 2 => {}
            _ => bail!("请升级 SoloLab 后迁移记忆"),
        }
        if !preference(&dest, "importedNotesV1", false)? {
            import(&tx, &dest)?;
            crate::memory::search::rebuild(&dest)?;
            set_preference(&dest, "importedNotesV1", true)?;
        }
        dest.commit()?;
        tx.execute_batch(
            "DELETE FROM requests WHERE id LIKE 'extracted:%'
                 OR json_extract(result,'$.pageId') IN legacy_ids
                 OR json_extract(result,'$.id') IN legacy_ids
                 OR json_extract(result,'$.pending')=1;
             DELETE FROM preferences WHERE key IN ('memoryMode','recallMemory','extractMemory');
             DROP TABLE memory_suggestions;
             DELETE FROM versions WHERE page_id IN legacy_ids;
             DELETE FROM links WHERE page_id IN legacy_ids;
             DELETE FROM blocks WHERE page_id IN legacy_ids;
             DELETE FROM pages WHERE id IN legacy_ids;",
        )?;
        {
            let mut ids =
                tx.prepare("SELECT DISTINCT target FROM links WHERE target IN legacy_ids")?;
            for id in ids.query_map([], |r| r.get::<_, String>(0))? {
                refresh_links_to(&tx, &id?)?;
            }
        }
        tx.execute_batch("DROP TABLE legacy_ids; PRAGMA user_version=2;")?;
        tx.commit()?;
        Ok(())
    }
}

fn import(src: &Connection, dest: &Connection) -> Result<()> {
    let names = titles(&pages(src, false)?);
    let convert = |raw: String, author: String| -> Result<Entry> {
        let doc: NoteDocument = serde_json::from_str(&raw)?;
        let p = doc.page;
        Ok(Entry {
            project_id: None,
            source: None,
            title: name(&p).into(),
            text: readable(&doc.blocks, &names, 0),
            pinned: p.id == "memory" || p.tags.iter().any(|t| t == "常驻"),
            tags: p.tags,
            id: p.id,
            revision: p.revision,
            updated_at: p.updated_at,
            author,
        })
    };
    let mut versions = src.prepare(
        "SELECT v.document,v.author,p.revision,v.revision,v.page_id
         FROM versions v JOIN pages p ON v.page_id=p.id
         WHERE p.id IN legacy_ids AND p.trashed_by IS NULL",
    )?;
    let mut rows = versions.query([])?;
    let mut count = 0;
    while let Some(row) = rows.next()? {
        let e = convert(row.get(0)?, row.get(1)?)?;
        ensure!(
            e.revision == row.get::<_, i64>(3)? && e.id == row.get::<_, String>(4)?,
            "旧记忆版本不一致"
        );
        let body = serde_json::to_string(&e)?;
        dest.execute(
            "INSERT INTO revisions VALUES(?,?,?)",
            params![e.id, e.revision, body],
        )?;
        if e.revision == row.get::<_, i64>(2)? {
            count += 1;
            // The empty system root was a folder, not a user preference.
            if e.id == "memory" && e.text.trim().is_empty() && e.revision == 1 {
                let pending:bool=src.query_row("SELECT EXISTS(SELECT 1 FROM memory_suggestions WHERE json_extract(document,'$.id')='memory')",[],|r|r.get(0))?;
                if !pending {
                    continue;
                }
            }
            dest.execute("INSERT INTO memories VALUES(?,?)", params![e.id, body])?;
            let saved: String =
                dest.query_row("SELECT body FROM memories WHERE id=?", [&e.id], |r| {
                    r.get(0)
                })?;
            ensure!(saved == body, "记忆内容校验失败");
        }
    }
    ensure!(
        count
            == src.query_row(
                "SELECT count(*) FROM pages WHERE id IN legacy_ids AND trashed_by IS NULL",
                [],
                |r| r.get::<_, i64>(0)
            )?,
        "记忆条数校验失败"
    );
    let mut pending =
        src.prepare("SELECT id,document,author FROM memory_suggestions ORDER BY rowid")?;
    let mut rows = pending.query([])?;
    while let Some(row) = rows.next()? {
        let e = convert(row.get(1)?, row.get(2)?)?;
        dest.execute(
            "INSERT INTO suggestions VALUES(?,?,?,0)",
            params![
                row.get::<_, String>(0)?,
                serde_json::to_string(&e)?,
                e.author
            ],
        )?;
    }
    let mut settings = src.prepare(
        "SELECT key,value FROM preferences WHERE key IN ('memoryMode','recallMemory','extractMemory')",
    )?;
    let mut rows = settings.query([])?;
    while let Some(row) = rows.next()? {
        dest.execute(
            "INSERT INTO preferences VALUES(?,?)",
            params![row.get::<_, String>(0)?, row.get::<_, String>(1)?],
        )?;
    }
    let mut receipts =
        src.prepare("SELECT id,fingerprint,result FROM requests WHERE id LIKE 'extracted:%'")?;
    let mut rows = receipts.query([])?;
    while let Some(row) = rows.next()? {
        dest.execute(
            "INSERT INTO requests VALUES(?,?,?)",
            params![
                row.get::<_, String>(0)?,
                row.get::<_, Vec<u8>>(1)?,
                row.get::<_, String>(2)?
            ],
        )?;
    }
    Ok(())
}
