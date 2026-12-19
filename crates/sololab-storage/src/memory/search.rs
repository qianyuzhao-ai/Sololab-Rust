//! FTS5 unicode61 treats unspaced Han text as one token. Separate Han characters
//! on both sides and query each run as a phrase, preserving order and adjacency.
use super::*;

fn tokenize(value: &str) -> String {
    let mut out = String::new();
    for c in value.chars() {
        if matches!(c, '\u{3400}'..='\u{9fff}') {
            out.extend([' ', c, ' ']);
        } else if c.is_alphanumeric() {
            out.extend(c.to_lowercase());
        } else {
            out.push(' ');
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn phrase(s: &str) -> Option<String> {
    let term = tokenize(s);
    (!term.is_empty()).then(|| format!("\"{term}\""))
}

pub(super) fn update(tx: &Connection, id: &str, body: &Value) -> Result<()> {
    tx.execute("DELETE FROM memory_fts WHERE memory_id=?", [id])?;
    insert(tx, id, body)
}

// Keep the stable entry ID in the index. VACUUM can reassign implicit rowids.
fn insert(tx: &Connection, id: &str, body: &Value) -> Result<()> {
    let tags = body["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    tx.execute(
        "INSERT INTO memory_fts(title,content,tags,memory_id) VALUES(?,?,?,?)",
        params![
            tokenize(body["title"].as_str().unwrap_or_default()),
            tokenize(body["text"].as_str().unwrap_or_default()),
            tokenize(&tags),
            id,
        ],
    )?;
    Ok(())
}

pub(crate) fn rebuild(tx: &Connection) -> Result<()> {
    tx.execute_batch(
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(title,content,tags,memory_id UNINDEXED);
        DELETE FROM memory_fts;
        PRAGMA user_version=2;",
    )?;
    let mut stmt = tx.prepare("SELECT id,body FROM memories")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        insert(
            tx,
            row.get_ref(0)?.as_str()?,
            &serde_json::from_str(row.get_ref(1)?.as_str()?)?,
        )?;
    }
    Ok(())
}

pub(super) fn find(
    tx: &Connection,
    query: &str,
    project: Option<&str>,
    all: bool,
) -> Result<Vec<Value>> {
    let expression = query
        .split_whitespace()
        .take(32)
        .filter_map(phrase)
        .map(|p| p + "*")
        .collect::<Vec<_>>()
        .join(" AND ");
    if expression.is_empty() && !query.trim().is_empty() {
        return Ok(Vec::new());
    }
    let sql = if expression.is_empty() {
        "SELECT body FROM memories WHERE ?1='' AND (?2 OR json_extract(body,'$.projectId') IS NULL OR json_extract(body,'$.projectId')=?3)
         ORDER BY json_extract(body,'$.updatedAt') DESC"
    } else {
        "SELECT m.body FROM memory_fts JOIN memories m ON m.id=memory_fts.memory_id
         WHERE memory_fts MATCH ?1 AND (?2 OR json_extract(body,'$.projectId') IS NULL OR json_extract(body,'$.projectId')=?3)
         ORDER BY bm25(memory_fts,3,1,2),json_extract(body,'$.updatedAt') DESC"
    };
    let mut stmt = tx.prepare(sql)?;
    let mut rows = stmt.query(params![expression, all, project])?;
    let mut results = Vec::new();
    while let Some(row) = rows.next()? {
        let item: Value = serde_json::from_str(row.get_ref(0)?.as_str()?)?;
        if all {
            results.push(item["id"].clone());
        } else {
            results.push(
                json!({"id":item["id"],"title":item["title"],"revision":item["revision"],
                "scope":if item["projectId"].is_null(){"global"}else{"project"},
                "excerpt":turn::clip(item["text"].as_str().unwrap_or_default(),240)}),
            );
            if results.len() == 50 {
                break;
            }
        }
    }
    Ok(results)
}

pub(super) fn candidates(
    tx: &Connection,
    words: &std::collections::HashSet<String>,
    project: Option<&str>,
) -> Result<Vec<Entry>> {
    let expression = words
        .iter()
        .filter_map(|s| phrase(s))
        .collect::<Vec<_>>()
        .join(" OR ");
    let mut stmt = tx.prepare(
        "SELECT body FROM memories
         WHERE (json_extract(body,'$.projectId') IS NULL OR json_extract(body,'$.projectId')=?1)
         AND (json_extract(body,'$.pinned') OR id IN (
           SELECT memory_id FROM memory_fts WHERE memory_fts MATCH ?2))",
    )?;
    let mut rows = stmt.query(params![
        project,
        if expression.is_empty() {
            "\"\""
        } else {
            &expression
        }
    ])?;
    let mut result = Vec::new();
    while let Some(row) = rows.next()? {
        result.push(serde_json::from_str(row.get_ref(0)?.as_str()?)?);
    }
    Ok(result)
}
