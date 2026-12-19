//! Dev-only stdin bridge for Vite and browser tests. Never use the desktop data directory.
use serde_json::{json, Value};
use sololab_storage::{memory::Memory, notes::Notes};
use std::io::{self, BufRead, Write};

fn main() -> anyhow::Result<()> {
    let root = std::env::temp_dir().join(format!("sololab-notes-preview-{}", uuid::Uuid::new_v4()));
    if std::env::args().nth(1).as_deref() == Some("memory") {
        let mut memory = Memory::open(&root)?;
        serve(|request| memory.execute(serde_json::from_value(request)?))?;
    } else {
        let mut notes = Notes::open(&root)?;
        serve(|request| notes.execute(serde_json::from_value(request)?))?;
    }
    std::fs::remove_dir_all(root)?;
    Ok(())
}

fn serve(mut execute: impl FnMut(Value) -> anyhow::Result<Value>) -> anyhow::Result<()> {
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let result = serde_json::from_str(&line?)
            .map_err(anyhow::Error::from)
            .and_then(&mut execute);
        let reply: Value = match result {
            Ok(data) => json!({ "data": data }),
            Err(error) => json!({ "error": error.to_string() }),
        };
        writeln!(out, "{reply}")?;
        out.flush()?;
    }
    Ok(())
}
