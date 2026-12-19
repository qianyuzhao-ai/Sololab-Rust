use super::*;
use NoteRequest::*;

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("sololab-notes-{}", new_id())))
    }
    fn open(&self) -> Notes {
        Notes::open(&self.0).unwrap()
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn create(db: &mut Notes, title: &str, parent: Option<&str>) -> NoteDocument {
    serde_json::from_value(
        db.execute(Create {
            title: title.into(),
            parent_id: parent.map(str::to_string),
            request_id: new_id(),
        })
        .unwrap(),
    )
    .unwrap()
}
fn save(db: &mut Notes, doc: &NoteDocument) -> Result<NoteDocument> {
    Ok(serde_json::from_value(db.execute(Save {
        document: doc.clone(),
        request_id: new_id(),
    })?)?)
}

#[test]
fn note_preferences_round_trip_individually_across_restarts() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let initial = db.execute(Index)?;
    assert_eq!(initial["startPage"], "last");
    assert_eq!(initial["showBacklinks"], true);
    for (key, value) in [
        ("startPage", json!("today")),
        ("showBacklinks", json!(false)),
    ] {
        let message = json!({"kind":"setPreference", "key":key, "value":value});
        let request: NoteRequest = serde_json::from_value(message.clone())?;
        assert_eq!(serde_json::to_value(&request)?, message);
        db.execute(request)?;
    }
    for (key, value) in [
        ("showBacklinks", "true"),
        ("startPage", "trash"),
        ("memoryMode", "auto"),
    ] {
        assert!(serde_json::from_value::<NoteRequest>(
            json!({"kind":"setPreference","key":key,"value":value})
        )
        .is_err());
    }
    drop(db);
    let saved = dir.open().execute(Index)?;
    assert_eq!(saved["startPage"], "today");
    assert_eq!(saved["showBacklinks"], false);
    assert!(saved.get("memoryMode").is_none());
    assert_eq!(saved["pages"], initial["pages"]);
    Ok(())
}

#[test]
fn nested_blocks_links_and_tasks_survive_restart_and_a_checked_online_backup() -> Result<()> {
    let root = Temp::new();
    let mut db = root.open();
    let p = create(&mut db, "父页面", None);
    let mut c = create(&mut db, "子页面", Some(&p.page.id));
    c.page.tags = vec!["阅读".into()];
    c.blocks[0].content = json!([{"type":"text","text":"一次拼音输入","styles":{"bold":true}},
        {"type":"noteLink","props":{"pageId":p.page.id}}]);
    let mut task = paragraph("读代码");
    task.kind = "checkListItem".into();
    task.props = json!({"checked":false});
    c.blocks[0].children.push(task.clone());
    let c = save(&mut db, &c)?;
    db.execute(ToggleTask {
        id: c.page.id.clone(),
        revision: c.page.revision,
        block_id: task.id.clone(),
        checked: true,
        request_id: new_id(),
    })?;
    let before = db.execute(Index)?;
    assert!(before["tasks"][0]["completedAt"].is_string());
    let mut doc = read(&db.db, &c.page.id)?;
    doc.page.title = "重新命名".into();
    let doc = save(&mut db, &doc)?;
    let backup = db.execute(Backup)?;
    let restored = Temp::new();
    std::fs::create_dir_all(restored.0.join("notes"))?;
    std::fs::copy(
        backup.as_str().unwrap(),
        restored.0.join("notes/notes.sqlite3"),
    )?;
    drop(db);
    for mut db in [root.open(), restored.open()] {
        assert_eq!(read(&db.db, &c.page.id)?, doc);
        let data = db.execute(Index)?;
        assert_eq!(data["tasks"], before["tasks"]);
        assert_eq!(data["links"][0]["targetId"], p.page.id);
        assert_eq!(
            db.execute(Search {
                query: "拼音".into()
            })?[0]["blockId"],
            doc.blocks[0].id
        );
        assert_eq!(
            db.execute(Search {
                query: "#阅读".into()
            })?[0]["pageId"],
            c.page.id
        );
        let refs = [NoteReference {
            page_id: doc.page.id.clone(),
            revision: doc.page.revision,
        }];
        let context = db.context(&refs)?;
        assert_eq!(context[0]["path"], json!(["父页面"]));
        assert_eq!(context[0]["text"], "一次拼音输入[[父页面]]\n  - [x] 读代码");
        let info = db.agent("reader", "notes_read", &json!({"pageId":doc.page.id}))?;
        assert_eq!(info["blocks"][0]["linkedPageIds"], json!([p.page.id]));
        assert_eq!(info["blocks"][1]["parentBlockId"], doc.blocks[0].id);
    }
    Ok(())
}

#[test]
fn moving_and_recovering_subtrees_is_atomic_and_avoids_cycles() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let mut p = create(&mut db, "上级", None);
    let mut c = create(&mut db, "下级", Some(&p.page.id));
    p.page.parent_id = Some(c.page.id.clone());
    assert!(save(&mut db, &p).is_err());
    c.blocks.push(c.blocks[0].clone());
    assert!(save(&mut db, &c).is_err());
    assert_eq!(page(&db.db, &c.page.id)?.revision, 1);
    db.execute(Trash {
        id: p.page.id.clone(),
        revision: 1,
        request_id: new_id(),
    })?;
    assert!(read(&db.db, &c.page.id).is_err());
    assert_eq!(db.execute(Index)?["trash"].as_array().unwrap().len(), 1);
    db.execute(Restore {
        id: p.page.id.clone(),
        request_id: new_id(),
    })?;
    assert_eq!(read(&db.db, &c.page.id)?.page.parent_id, Some(p.page.id));
    assert!(db
        .execute(Trash {
            id: "memory".into(),
            revision: 1,
            request_id: new_id()
        })
        .is_err());
    Ok(())
}

#[test]
fn captures_are_unique_retryable_and_stay_on_the_chosen_day() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let capture = |text: &str| Daily {
        day: "2026-12-19".into(),
        capture: Some(text.into()),
        request_id: "repeat".into(),
    };
    let first = db.execute(capture("23:59 #灵感"))?;
    let mut doc: NoteDocument = serde_json::from_value(first.clone())?;
    doc.page.title = "改过的标题".into();
    save(&mut db, &doc)?;
    assert_eq!(db.execute(capture("23:59 #灵感"))?, first);
    assert!(db.execute(capture("另一条")).is_err());
    let current = db.execute(Daily {
        day: "2026-12-19".into(),
        capture: Some("第二条".into()),
        request_id: new_id(),
    })?;
    assert_eq!(current["blocks"].as_array().unwrap().len(), 2);
    assert_eq!(current["title"], "改过的标题");
    assert!(db
        .execute(Daily {
            day: "2026-02-29".into(),
            capture: None,
            request_id: new_id()
        })
        .is_err());
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 2);
    Ok(())
}

#[test]
fn concurrent_agent_edits_and_old_references_cannot_clobber_a_newer_revision() -> Result<()> {
    let dir = Temp::new();
    let mut user = dir.open();
    let mut agent = dir.open();
    let page = create(&mut user, "计划", None);
    let id = page.page.id.clone();
    let created = agent.agent(
        "first",
        "notes_create",
        &json!({"title":"计划","parentId":id,"requestId":"c","text":"子页内容"}),
    )?;
    let edit = json!({"pageId":id,"expectedRevision":1,"blockId":page.blocks[0].id,"requestId":"retry","text":"已调整"});
    let result = agent.agent("first", "notes_edit", &edit)?;
    assert_eq!(result["revision"], 2);
    assert_eq!(agent.agent("first", "notes_edit", &edit)?, result);
    assert!(agent.agent("second", "notes_edit", &edit).is_err());
    assert!(save(&mut user, &page).is_err());
    assert!(user
        .context(&[NoteReference {
            page_id: id.clone(),
            revision: 1
        }])
        .is_err());
    let reference = || NoteReference {
        page_id: id.clone(),
        revision: 2,
    };
    let items = user.context(&[reference(), reference()])?;
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["text"], "已调整");
    let info = agent.agent("second", "notes_read", &json!({"pageId":id}))?;
    assert_eq!(info["children"][0]["pageId"], created["pageId"]);
    assert_eq!(info["blocks"][0]["text"], "已调整");
    assert_eq!(
        agent.agent("second", "notes_search", &json!({"query":"已调整"}))?["pages"][0]["pageId"],
        id
    );
    let reverted = user.execute(Revert {
        id: id.clone(),
        revision: 2,
        target_revision: 1,
        request_id: new_id(),
    })?;
    assert_eq!(reverted["revision"], 3);
    assert_eq!(reverted["blocks"], json!(page.blocks));
    let history = user.execute(History { id })?;
    assert_eq!(history[1]["author"], "agent:first");
    Ok(())
}

#[test]
fn pasted_images_are_deduplicated_and_copied_with_backups_not_prompt_text() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
    let upload = || StoreImage { data: png.into() };
    let id = db.execute(upload())?;
    assert_eq!(id, db.execute(upload())?);
    assert_eq!(
        db.db
            .query_row("SELECT count(*) FROM images", [], |r| r.get::<_, i64>(0))?,
        1
    );
    assert!(db
        .execute(StoreImage {
            data: "PHN2Zy8+".into()
        })
        .is_err());
    let mut doc = create(&mut db, "插图", None);
    doc.blocks[0].kind = "image".into();
    doc.blocks[0].content = Value::Null;
    let key = id.as_str().unwrap();
    doc.blocks[0].props =
        json!({"url":format!("sololab-image:{key}"),"caption":"示意图","name":"test.png"});
    let saved = save(&mut db, &doc)?;
    let context = db.context(&[NoteReference {
        page_id: saved.page.id.clone(),
        revision: saved.page.revision,
    }])?;
    assert_eq!(context[0]["text"], "[image] 示意图");
    assert!(!context[0].to_string().contains(key));
    let info = db.agent("reader", "notes_read", &json!({"pageId":saved.page.id}))?;
    assert_eq!(info["blocks"][0]["text"], "示意图");
    assert!(!info.to_string().contains(key));
    let backup = db.execute(Backup)?;
    let restored = Temp::new();
    std::fs::create_dir_all(restored.0.join("notes"))?;
    std::fs::copy(
        backup.as_str().unwrap(),
        restored.0.join("notes/notes.sqlite3"),
    )?;
    let mut copy = restored.open();
    assert_eq!(read(&copy.db, &saved.page.id)?, saved);
    assert_eq!(
        copy.execute(ReadImage { id: key.into() })?,
        format!("data:image/png;base64,{png}")
    );
    Ok(())
}

#[test]
fn an_invalid_draft_copy_never_leaves_an_empty_page_and_a_retry_never_duplicates_it() -> Result<()>
{
    let dir = Temp::new();
    let mut db = dir.open();
    let mut doc = create(&mut db, "冲突", None);
    let initial = db.execute(Index)?;
    let copy = |document: NoteDocument| SaveCopy {
        document,
        request_id: "save-as".into(),
    };
    let mut invalid = doc.clone();
    invalid.blocks.clear();
    assert!(db.execute(copy(invalid)).is_err());
    assert_eq!(db.execute(Index)?, initial);
    doc.blocks[0].children.push(paragraph("新段落"));
    let saved = db.execute(copy(doc.clone()))?;
    assert_eq!(db.execute(copy(doc.clone()))?, saved);
    assert_ne!(saved["id"], doc.page.id);
    assert_ne!(saved["blocks"][0]["id"], doc.blocks[0].id);
    assert_ne!(
        saved["blocks"][0]["children"][0]["id"],
        doc.blocks[0].children[0].id
    );
    assert_eq!(
        saved["blocks"][0]["children"][0]["content"][0]["text"],
        "新段落"
    );
    assert!(saved["parentId"].is_null());
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 2);
    Ok(())
}

#[test]
fn structured_agent_plans_feed_the_task_center_and_only_touch_the_named_task() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let plan = db.agent(
        "a",
        "notes_create",
        &json!({
            "title":"上线计划","requestId":"plan","blocks":[
                {"type":"heading","level":2,"text":"验收"},
                {"type":"checkListItem","text":"验证快捷捕获"},
                {"type":"quote","text":"先复盘，再计划"},
                {"type":"codeBlock","language":"sh","text":"pnpm test:web"}
            ]
        }),
    )?;
    let id = &plan["pageId"];
    let current = db.agent("b", "notes_read", &json!({"pageId":id}))?;
    assert_eq!(current["blocks"][0]["level"], 2);
    assert_eq!(current["blocks"][1]["checked"], false);
    assert_eq!(current["blocks"][3]["type"], "codeBlock");
    assert_eq!(current["blocks"][3]["language"], "sh");
    let origin = db.execute(Index)?;
    assert_eq!(
        origin["tasks"][0]["blockId"],
        current["blocks"][1]["blockId"]
    );
    for change in [
        json!({"blockId":current["blocks"][0]["blockId"],"checked":true}),
        json!({"checked":true}),
        json!({"blocks":[{"type":"heading","text":"标题","level":99}]}),
        json!({"blocks":[{"type":"image","text":"不支持"}]}),
        json!({"blocks":[{"type":"paragraph","text":"段落"}],"text":"重复"}),
    ] {
        let mut args = change;
        args["requestId"] = json!(new_id());
        args["expectedRevision"] = json!(1);
        args["pageId"] = id.clone();
        assert!(db.agent("b", "notes_edit", &args).is_err());
    }
    assert_eq!(db.execute(Index)?, origin);
    db.agent(
        "b",
        "notes_edit",
        &json!({
            "requestId":"complete","pageId":id,"expectedRevision":1,
            "blockId":current["blocks"][1]["blockId"],"checked":true
        }),
    )?;
    let checked = db.execute(Index)?;
    assert_eq!(checked["tasks"][0]["checked"], true);
    assert!(checked["tasks"][0]["completedAt"].is_string());
    let later = db.agent("a", "notes_read", &json!({"pageId":id}))?;
    assert_eq!(later["revision"], 2);
    assert_eq!(later["blocks"][1]["text"], "验证快捷捕获");
    for i in [0, 2, 3] {
        assert_eq!(later["blocks"][i], current["blocks"][i]);
    }
    Ok(())
}

#[test]
fn search_and_read_paginate_and_reject_negative_offsets() -> Result<()> {
    let temp = Temp::new();
    let mut db = temp.open();
    for k in 0..52 {
        create(&mut db, &format!("学习-{k}"), None);
    }
    let search = |offset| json!({"query":"学习","offset":offset});
    let first = db.agent("a", "notes_search", &search(0))?;
    assert_eq!(first["pages"].as_array().unwrap().len(), 50);
    assert_eq!(first["nextOffset"], 50);
    let second = db.agent("a", "notes_search", &search(50))?;
    assert_eq!(second["pages"].as_array().unwrap().len(), 2);
    assert_eq!(second["pages"][0]["title"], "学习-50");
    assert!(second["nextOffset"].is_null());
    assert!(db.agent("a", "notes_search", &search(-1)).is_err());
    let long = (0..103)
        .map(|i| format!("段落-{i}"))
        .collect::<Vec<_>>()
        .join("\n\n");
    let created = db.agent(
        "a",
        "notes_create",
        &json!({"requestId":"long","title":"长文","text":long}),
    )?;
    let read = |offset| json!({"pageId":created["pageId"],"offset":offset});
    assert_eq!(db.agent("a", "notes_read", &read(0))?["nextOffset"], 100);
    let last = db.agent("a", "notes_read", &read(100))?;
    assert_eq!(last["blocks"][2]["text"], "段落-102");
    assert!(last["nextOffset"].is_null());
    assert!(db.agent("a", "notes_read", &read(-1)).is_err());
    Ok(())
}

#[test]
fn task_and_search_link_labels_follow_rename_trash_and_restore_without_changing_source(
) -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let parent = create(&mut db, "学习", None);
    let mut target = create(&mut db, "旧标题", Some(&parent.page.id));
    let mut source = create(&mut db, "工作", None);
    let block = &mut source.blocks[0];
    block.kind = "checkListItem".into();
    block.props = json!({"checked":false});
    block.content = json!([{"type":"noteLink","props":{"pageId":target.page.id}}]);
    let saved = save(&mut db, &source)?;
    target.page.title = "新标题".into();
    let stale = save(&mut db, &target)?;
    assert_eq!(db.execute(Index)?["tasks"][0]["text"], "[[新标题]]");
    assert!(search(&db.db, "旧标题")?.is_empty());
    assert_eq!(search(&db.db, "新标题")?.len(), 2);
    db.execute(Trash {
        id: parent.page.id.clone(),
        revision: 1,
        request_id: new_id(),
    })?;
    assert_eq!(db.execute(Index)?["tasks"][0]["text"], "[[未找到笔记]]");
    assert!(search(&db.db, "新标题")?.is_empty());
    db.execute(Restore {
        id: parent.page.id,
        request_id: new_id(),
    })?;
    assert!(save(&mut db, &stale).is_err());
    assert_eq!(db.execute(Index)?["tasks"][0]["text"], "[[新标题]]");
    assert_eq!(read(&db.db, &saved.page.id)?, saved);
    Ok(())
}

#[test]
fn v1_memory_migrates_once_with_history_approval_and_recoverable_backup() -> Result<()> {
    use crate::memory::Memory;
    use sololab_protocol::memory::MemoryRequest as M;
    let dir = Temp::new();
    let mut notes = dir.open();
    notes.db.execute_batch("CREATE TABLE memory_suggestions(id TEXT PRIMARY KEY,title TEXT,preview TEXT,author TEXT,document TEXT); PRAGMA user_version=1;")?;
    write(
        &notes.db,
        new_page("memory".into(), "Agent 记忆".into(), None),
        "system",
    )?;
    let normal = create(&mut notes, "保留笔记", None);
    let parent = create(&mut notes, "沟通", Some("memory"));
    let mut child = create(&mut notes, "偏好", Some(&parent.page.id));
    child.page.tags.push("常驻".into());
    child.blocks = vec![paragraph("先给结论")];
    let current = save(&mut notes, &child)?;
    let mut update = current.clone();
    update.blocks = vec![paragraph("补充示例")];
    notes.db.execute(
        "INSERT INTO memory_suggestions VALUES('s','偏好','摘要','agent:test',?)",
        [serde_json::to_string(&update)?],
    )?;
    set_preference(&notes.db, "extractMemory", false)?;
    set_preference(&notes.db, "memoryMode", "manual")?;
    let deleted = create(&mut notes, "已删除", Some("memory"));
    notes.execute(Trash {
        id: deleted.page.id,
        revision: 1,
        request_id: new_id(),
    })?;
    drop(notes);
    let mut memory = Memory::open(&dir.0)?;
    let index = memory.execute(M::Index)?;
    assert_eq!(index["memoryMode"], "manual");
    assert_eq!(index["extractMemory"], false);
    assert_eq!(index["items"].as_array().unwrap().len(), 2);
    assert_eq!(index["suggestions"][0]["text"], "补充示例");
    let recall = memory.prepare_memory("a", "继续")?.recalled;
    assert_eq!(recall.len(), 1);
    assert_eq!(recall[0]["text"], "先给结论");
    assert_eq!(recall[0]["memoryId"], child.page.id);
    memory.execute(M::Review {
        id: "s".into(),
        accept: true,
    })?;
    assert_eq!(
        memory
            .execute(M::History {
                id: child.page.id.clone()
            })?
            .as_array()
            .unwrap()
            .len(),
        3
    );
    let mut notes = dir.open();
    assert_eq!(notes.execute(Index)?["pages"], json!([normal.page]));
    assert!(notes
        .agent("s", "notes_read", &json!({"pageId":child.page.id}))
        .is_err());
    assert!(notes
        .agent(
            "s",
            "notes_create",
            &json!({"title":"普通笔记","requestId":"new"})
        )
        .is_ok());
    let backups =
        std::fs::read_dir(dir.0.join("notes/backups"))?.collect::<std::io::Result<Vec<_>>>()?;
    assert_eq!(backups.len(), 1);
    let snapshot = Connection::open(backups[0].path())?;
    assert_eq!(read(&snapshot, &child.page.id)?, current);
    drop(notes);
    drop(memory);
    let mut again = Memory::open(&dir.0)?;
    assert_eq!(
        again.prepare_memory("a", "继续")?.recalled[0]["text"],
        "补充示例"
    );
    assert_eq!(again.execute(M::Index)?["suggestions"], json!([]));
    Ok(())
}

#[test]
fn incomplete_v1_documents_abort_without_removing_the_old_tree() -> Result<()> {
    let dir = Temp::new();
    let notes = dir.open();
    notes.db.execute_batch("CREATE TABLE memory_suggestions(id TEXT PRIMARY KEY,title TEXT,preview TEXT,author TEXT,document TEXT); PRAGMA user_version=1;")?;
    write(
        &notes.db,
        new_page("memory".into(), "旧记忆".into(), None),
        "system",
    )?;
    notes.db.execute("UPDATE versions SET document='bad'", [])?;
    assert!(crate::memory::Memory::open(&dir.0).is_err());
    assert_eq!(read(&notes.db, "memory")?.page.title, "旧记忆");
    assert_eq!(
        notes
            .db
            .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?,
        1
    );
    Ok(())
}

#[test]
fn interrupted_cleanup_retries_without_duplicating_or_overwriting_memory() -> Result<()> {
    use crate::memory::Memory;
    use sololab_protocol::memory::MemoryRequest as M;
    let dir = Temp::new();
    let notes = dir.open();
    notes.db.execute_batch("CREATE TABLE memory_suggestions(id TEXT PRIMARY KEY,title TEXT,preview TEXT,author TEXT,document TEXT);
 CREATE TRIGGER interrupt BEFORE DELETE ON pages BEGIN SELECT RAISE(ABORT,'test'); END;
 PRAGMA user_version=1;")?;
    let mut root = new_page("memory".into(), "协作方式".into(), None);
    root.blocks = vec![paragraph("先看结论")];
    write(&notes.db, root, "user")?;
    assert!(Notes::open(&dir.0).is_err());
    let mut memory = Memory::open(&dir.0)?;
    memory.execute(M::Save {
        id: Some("memory".into()),
        title: "协作方式".into(),
        text: "先看细节".into(),
        pinned: true,
        project_id: None,
        expected_revision: 1,
    })?;
    notes.db.execute_batch("DROP TRIGGER interrupt")?;
    drop(notes);
    assert_eq!(dir.open().execute(Index)?["pages"], json!([]));
    let items = memory.execute(M::Index)?;
    assert_eq!(items["items"].as_array().unwrap().len(), 1);
    assert_eq!(items["items"][0]["text"], "先看细节");
    Ok(())
}
