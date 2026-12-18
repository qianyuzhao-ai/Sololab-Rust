use crate::LocalStore;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub favorite: bool,
    pub blocks: Vec<serde_json::Value>,
}

impl LocalStore {
    pub fn list_notes(&self) -> Result<Vec<Note>> {
        let dir = self.root_dir().join("notes");
        fs::create_dir_all(&dir)?;
        let mut notes = Vec::new();
        for entry in fs::read_dir(dir)? {
            let path = entry?.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            let note: Note = serde_json::from_slice(&fs::read(&path)?)
                .with_context(|| format!("无法读取笔记 {}", path.display()))?;
            ensure!(
                path == path.with_file_name(format!("{}.json", note.id)),
                "笔记文件名与 ID 不匹配"
            );
            notes.push(note);
        }
        notes.sort_by_key(|n| n.created_at);
        Ok(notes)
    }

    pub fn save_note(&self, note: &Note) -> Result<()> {
        let dir = self.root_dir().join("notes");
        fs::create_dir_all(&dir)?;
        let mut parent = note.parent_id;
        let mut seen = std::collections::HashSet::from([note.id]);
        while let Some(id) = parent {
            ensure!(seen.insert(id), "笔记不能移动到自身或子页面");
            let ancestor: Note =
                serde_json::from_slice(&fs::read(dir.join(format!("{id}.json")))?)?;
            parent = ancestor.parent_id;
        }
        let tmp = dir.join(format!("{}.tmp", note.id));
        fs::write(&tmp, serde_json::to_vec_pretty(note)?)?;
        fs::rename(tmp, dir.join(format!("{}.json", note.id)))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_blocks_and_rejects_cycles_without_overwriting() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let store = LocalStore::load_or_default(dir.clone());
        let mut note = Note {
            id: Uuid::new_v4(),
            parent_id: None,
            title: "设计".into(),
            created_at: 1,
            updated_at: 2,
            deleted_at: None,
            favorite: false,
            blocks: vec![serde_json::json!({"type":"paragraph","content":[{"text":"正文"}]})],
        };
        store.save_note(&note).unwrap();
        let root = note.id;
        note.id = Uuid::new_v4();
        note.parent_id = Some(root);
        note.created_at = 3;
        store.save_note(&note).unwrap();
        note.deleted_at = Some(4);
        store.save_note(&note).unwrap();
        let mut loaded = store.list_notes().unwrap();
        assert_eq!(loaded[1], note);
        loaded[0].parent_id = Some(note.id);
        assert!(store.save_note(&loaded[0]).is_err());
        assert_eq!(store.list_notes().unwrap()[0].parent_id, None);
        fs::remove_dir_all(dir).unwrap();
    }
}
