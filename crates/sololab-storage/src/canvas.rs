//! One personal whiteboard library per SoloLab data directory. A drawing
//! gesture writes only its board. Changing the list and its documents is atomic.
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
    time::Duration,
};
use uuid::Uuid;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Board {
    pub id: String,
    pub name: String,
    pub tokens: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Library {
    pub version: u32,
    pub active: String,
    pub boards: Vec<Board>,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
pub struct Collection {
    pub library: Library,
    // Keep opaque records from earlier versions intact, including embedded
    // assets. A board is the boundary for frame IDs, links and drawing IDs.
    pub boards: BTreeMap<String, Value>,
}

#[derive(Debug, Serialize)]
pub struct Snapshot {
    pub revision: String,
    pub data: Collection,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Change {
    Initialize { data: Collection },
    Library { library: Library },
    Scene { id: String, board: Value },
}

fn check_document(board: &Value) -> Result<()> {
    ensure!(
        board["version"] == 1
            && board["frames"].is_array()
            && board.get("drawings").is_none_or(Value::is_array),
        "画布内容损坏或版本过高"
    );
    Ok(())
}

impl Library {
    fn ids(&self) -> Result<BTreeSet<&str>> {
        let mut ids = BTreeSet::new();
        ensure!(self.version == 1, "不支持的画布库版本");
        for b in &self.boards {
            ensure!(
                !b.id.is_empty()
                    && b.id.len() <= 128
                    && b.id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
                    && !b.name.trim().is_empty()
                    && ids.insert(b.id.as_str()),
                "画布名称或 ID 无效"
            );
        }
        ensure!(ids.contains(self.active.as_str()), "当前画布不存在");
        Ok(ids)
    }
}

impl Collection {
    pub fn validate(&self) -> Result<()> {
        let ids = self.library.ids()?;
        ensure!(
            ids.iter()
                .copied()
                .eq(self.boards.keys().map(String::as_str)),
            "画布列表与内容不一致"
        );
        for board in self.boards.values() {
            check_document(board)?;
        }
        Ok(())
    }
}

pub struct CanvasStore(Connection);

impl CanvasStore {
    pub fn open(app_data: &Path) -> Result<Self> {
        // Never silently fall back to the current working directory.
        ensure!(app_data.is_absolute(), "找不到应用数据目录");
        let dir = app_data.join("canvas");
        fs::create_dir_all(&dir)?;
        ensure!(fs::symlink_metadata(&dir)?.is_dir(), "画布目录无效");
        // macOS routes paths such as /var through a symlink. Resolve system
        // ancestors after checking our directory, never follow a database link.
        let db = Connection::open_with_flags(
            dir.canonicalize()?.join("canvas.sqlite3"),
            OpenFlags::default() | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch(
            "PRAGMA synchronous=FULL;
             CREATE TABLE IF NOT EXISTS canvas_library(
               singleton INTEGER PRIMARY KEY CHECK(singleton=1),
               revision TEXT NOT NULL, catalog TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS canvas_boards(
               id TEXT PRIMARY KEY NOT NULL, document TEXT NOT NULL
             );",
        )?;
        Ok(Self(db))
    }

    fn catalog(db: &Connection) -> Result<Option<(String, Library)>> {
        let row: Option<(String, String)> = db
            .query_row(
                "SELECT revision, catalog FROM canvas_library WHERE singleton=1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        if let Some((rev, value)) = row {
            let library: Library = serde_json::from_str(&value).context("无法读取画布列表")?;
            library.ids()?;
            Ok(Some((rev, library)))
        } else {
            let count: i64 =
                db.query_row("SELECT count(*) FROM canvas_boards", [], |r| r.get(0))?;
            ensure!(count == 0, "缺少画布列表，已停止导入");
            Ok(None)
        }
    }

    pub fn load(&mut self) -> Result<Option<Snapshot>> {
        let tx = self.0.transaction()?;
        let Some((revision, library)) = Self::catalog(&tx)? else {
            return Ok(None);
        };
        let mut boards = BTreeMap::new();
        let mut query = tx.prepare("SELECT id, document FROM canvas_boards")?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            let raw: String = row.get(1)?;
            boards.insert(row.get(0)?, serde_json::from_str(&raw)?);
        }
        let data = Collection { library, boards };
        data.validate()?;
        Ok(Some(Snapshot { revision, data }))
    }

    pub fn save(&mut self, expected: Option<&str>, change: Change) -> Result<String> {
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current = Self::catalog(&tx)?;
        ensure!(
            current.as_ref().map(|(rev, _)| rev.as_str()) == expected,
            "画布已在其他窗口更新，请重新加载"
        );
        let revision = Uuid::new_v4().to_string();
        let insert = |id: &str, board: &Value| -> Result<()> {
            tx.execute(
                "INSERT INTO canvas_boards(id, document) VALUES(?1, ?2)",
                params![id, serde_json::to_string(board)?],
            )?;
            Ok(())
        };
        match change {
            Change::Initialize { data } => {
                ensure!(current.is_none(), "已有画布库，不能重复导入");
                data.validate()?;
                for (id, board) in &data.boards {
                    insert(id, board)?;
                }
                tx.execute(
                    "INSERT INTO canvas_library VALUES(1, ?1, ?2)",
                    params![revision, serde_json::to_string(&data.library)?],
                )?;
            }
            Change::Library { library } => {
                let (_, previous) = current.context("尚未创建画布库")?;
                let old = previous.ids()?;
                let new = library.ids()?;
                for id in new.difference(&old) {
                    insert(id, &json!({"version": 1, "frames": []}))?;
                }
                for id in old.difference(&new) {
                    ensure!(
                        tx.execute("DELETE FROM canvas_boards WHERE id=?1", [id])? == 1,
                        "画布不存在"
                    );
                }
                tx.execute(
                    "UPDATE canvas_library SET revision=?1, catalog=?2 WHERE singleton=1",
                    params![revision, serde_json::to_string(&library)?],
                )?;
            }
            Change::Scene { id, board } => {
                let (_, library) = current.context("尚未创建画布库")?;
                ensure!(library.active == id, "当前画布已切换");
                check_document(&board)?;
                let changed = tx.execute(
                    "UPDATE canvas_boards SET document=?1 WHERE id=?2",
                    params![serde_json::to_string(&board)?, id],
                )?;
                ensure!(changed == 1, "画布不存在");
                tx.execute(
                    "UPDATE canvas_library SET revision=?1 WHERE singleton=1",
                    [&revision],
                )?;
            }
        }
        tx.commit()?;
        Ok(revision)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            Self(std::env::temp_dir().join(format!("sololab-canvas-{}", Uuid::new_v4())))
        }
        fn open(&self) -> CanvasStore {
            CanvasStore::open(&self.0).unwrap()
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn initial() -> Collection {
        serde_json::from_value(json!({
            "library": {"version": 1, "active": "main", "boards": [
                {"id": "main", "name": "主画布", "tokens": {"--brand":"red"}}
            ]},
            "boards": { "main": {"version":1,"frames":[{"id":"one","html":"<p>原型</p>"}],
                "drawings":[{"kind":"text","text":"批注"}], "bundles":[{"js":"original"}]}}
        }))
        .unwrap()
    }

    fn create(db: &mut CanvasStore) -> String {
        db.save(None, Change::Initialize { data: initial() })
            .unwrap()
    }

    #[test]
    fn reopens_a_personal_library_and_only_edits_the_selected_board() {
        let dir = Scratch::new();
        let mut db = dir.open();
        assert!(db.load().unwrap().is_none());
        let first = create(&mut db);
        let mut library = initial().library;
        library.active = "notes".into();
        library.boards.push(Board {
            id: "notes".into(),
            name: "随笔".into(),
            tokens: BTreeMap::new(),
        });
        let next = db
            .save(
                Some(&first),
                Change::Library {
                    library: library.clone(),
                },
            )
            .unwrap();
        let empty = json!({"version":1, "frames":[]});
        assert_eq!(
            dir.open().load().unwrap().unwrap().data.boards["notes"],
            empty
        );
        assert!(db
            .save(
                Some(&next),
                Change::Scene {
                    id: "main".into(),
                    board: empty
                }
            )
            .is_err());
        let sketch =
            json!({"version":1, "frames":[], "drawings":[{"kind":"pen","points":[[0,0],[3,4]]}]});
        let saved = db
            .save(
                Some(&next),
                Change::Scene {
                    id: "notes".into(),
                    board: sketch.clone(),
                },
            )
            .unwrap();
        library.boards[1].name = "读书笔记".into();
        let renamed = db
            .save(
                Some(&saved),
                Change::Library {
                    library: library.clone(),
                },
            )
            .unwrap();
        let reopened = dir.open().load().unwrap().unwrap();
        assert_eq!(reopened.revision, renamed);
        assert_eq!(reopened.data.library, library);
        assert_eq!(reopened.data.boards["main"], initial().boards["main"]);
        assert_eq!(reopened.data.boards["notes"], sketch);
        db.save(
            Some(&renamed),
            Change::Library {
                library: initial().library,
            },
        )
        .unwrap();
        assert_eq!(dir.open().load().unwrap().unwrap().data, initial());
        assert!(dir.0.join("canvas/canvas.sqlite3").is_file());
        assert!(!dir.0.join(".sololab").exists());
    }

    #[test]
    fn rejects_stale_revisions_and_never_reinitializes_a_library() {
        let dir = Scratch::new();
        let mut db = dir.open();
        let mut second = dir.open();
        let first = create(&mut db);
        let newer = db
            .save(
                Some(&first),
                Change::Library {
                    library: initial().library,
                },
            )
            .unwrap();
        assert!(second
            .save(
                Some(&first),
                Change::Scene {
                    id: "main".into(),
                    board: json!({"version":1,"frames":[]})
                }
            )
            .is_err());
        for expected in [None, Some(newer.as_str())] {
            assert!(second
                .save(expected, Change::Initialize { data: initial() })
                .is_err());
        }
        let result = second.load().unwrap().unwrap();
        assert_eq!(result.revision, newer);
        assert_eq!(result.data, initial());
    }

    #[test]
    fn rejects_broken_catalogs_and_invalid_scenes_before_publication() {
        let dir = Scratch::new();
        let mut db = dir.open();
        for invalid in ["", "../elsewhere", "a/b", "a.b"] {
            let mut data = initial();
            data.library.boards[0].id = invalid.into();
            data.library.active = invalid.into();
            let doc = data.boards.remove("main").unwrap();
            data.boards.insert(invalid.into(), doc);
            assert!(db.save(None, Change::Initialize { data }).is_err());
        }
        let mut data = initial();
        data.boards.clear();
        assert!(db.save(None, Change::Initialize { data }).is_err());
        assert!(db.load().unwrap().is_none());
        let rev = create(&mut db);
        let mut invalid = initial().library;
        invalid.boards.push(invalid.boards[0].clone());
        assert!(db
            .save(Some(&rev), Change::Library { library: invalid })
            .is_err());
        let mut invalid = initial().library;
        invalid.active = "missing".into();
        assert!(db
            .save(Some(&rev), Change::Library { library: invalid })
            .is_err());
        for board in [
            json!({}),
            json!({"version":2,"frames":[]}),
            json!({"version":1,"frames":[],"drawings":{}}),
        ] {
            assert!(db
                .save(
                    Some(&rev),
                    Change::Scene {
                        id: "main".into(),
                        board
                    }
                )
                .is_err());
        }
        assert_eq!(db.load().unwrap().unwrap().data, initial());
        db.0.execute("DELETE FROM canvas_library", []).unwrap();
        assert!(db.load().is_err());
        assert!(db
            .save(None, Change::Initialize { data: initial() })
            .is_err());
    }

    #[test]
    fn failed_catalog_update_rolls_back_added_and_deleted_boards() {
        let dir = Scratch::new();
        let mut db = dir.open();
        let rev = create(&mut db);
        db.0.execute_batch(
            "CREATE TEMP TRIGGER fail_catalog BEFORE UPDATE ON canvas_library
             BEGIN SELECT RAISE(ABORT, 'test write failure'); END;",
        )
        .unwrap();
        let mut library = initial().library;
        library.active = "new".into();
        library.boards[0].id = "new".into();
        assert!(db.save(Some(&rev), Change::Library { library }).is_err());
        let result = dir.open().load().unwrap().unwrap();
        assert_eq!(result.revision, rev);
        assert_eq!(result.data, initial());
    }

    #[test]
    fn never_uses_a_relative_fallback_directory() {
        assert!(CanvasStore::open(Path::new(".")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_canvas_directory_and_database_symlinks() {
        use std::os::unix::fs::symlink;
        let dir = Scratch::new();
        let elsewhere = Scratch::new();
        fs::create_dir_all(&dir.0).unwrap();
        fs::create_dir_all(&elsewhere.0).unwrap();
        let canvas = dir.0.join("canvas");
        symlink(&elsewhere.0, &canvas).unwrap();
        assert!(CanvasStore::open(&dir.0).is_err());
        assert!(!elsewhere.0.join("canvas.sqlite3").exists());
        fs::remove_file(&canvas).unwrap();
        fs::create_dir(&canvas).unwrap();
        let target = elsewhere.0.join("do-not-write");
        fs::write(&target, "").unwrap();
        symlink(&target, canvas.join("canvas.sqlite3")).unwrap();
        assert!(CanvasStore::open(&dir.0).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"");
    }
}
