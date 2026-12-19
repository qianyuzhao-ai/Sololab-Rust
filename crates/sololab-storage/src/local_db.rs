use anyhow::{ensure, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use sha2::{Digest, Sha256};
pub(crate) struct Receipt {
    key: String,
    fingerprint: Vec<u8>,
}

pub(crate) fn receipt(author: &str, key: &str, data: &impl serde::Serialize) -> Result<Receipt> {
    ensure!(!key.trim().is_empty() && key.len() <= 128, "无效的请求 ID");
    Ok(Receipt {
        key: format!("{author}:{key}"),
        fingerprint: Sha256::digest(serde_json::to_vec(data)?).to_vec(),
    })
}

pub(crate) fn replay(tx: &Connection, key: &Receipt) -> Result<Option<Value>> {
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
    ensure!(key.fingerprint == fingerprint, "请求 ID 已用于不同的操作");
    Ok(Some(serde_json::from_str(&value)?))
}

pub(crate) fn record(tx: &Connection, key: Receipt, result: &Value) -> Result<()> {
    tx.execute(
        "INSERT INTO requests(id,fingerprint,result) VALUES (?,?,?)",
        params![key.key, key.fingerprint, result.to_string()],
    )?;
    Ok(())
}

pub(crate) fn set_preference(
    tx: &Connection,
    key: &str,
    value: impl serde::Serialize,
) -> Result<Value> {
    tx.execute(
        "INSERT OR REPLACE INTO preferences(key,value) VALUES (?,?)",
        params![key, serde_json::to_string(&value)?],
    )?;
    Ok(Value::Null)
}

pub(crate) fn preference<T: serde::de::DeserializeOwned>(
    tx: &Connection,
    key: &str,
    default: T,
) -> Result<T> {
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
