//! Dev-only stdin bridge for Vite and browser tests. Never use the desktop data directory.
use serde_json::{json, Value};
use sololab_storage::notes::Notes;
use std::io::{self, BufRead, Write};

fn main() -> anyhow::Result<()> {
    let root = std::env::temp_dir().join(format!("sololab-notes-preview-{}", uuid::Uuid::new_v4()));
    let mut notes = Notes::open(&root)?;
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let result = serde_json::from_str(&line?)
            .map_err(anyhow::Error::from)
            .and_then(|request| notes.execute(request));
        let reply: Value = match result {
            Ok(data) => json!({ "data": data }),
            Err(error) => json!({ "error": error.to_string() }),
        };
        writeln!(out, "{reply}")?;
        out.flush()?;
    }
    drop(notes);
    std::fs::remove_dir_all(root)?;
    Ok(())
}
