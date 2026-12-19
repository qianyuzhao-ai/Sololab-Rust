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
    assert_eq!(saved["memoryMode"], "review");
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
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 3);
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
fn memory_mode_applies_to_descendants_but_never_blocks_regular_notes() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let p = create(&mut db, "长期", Some("memory"));
    let write =
        |key: &str| json!({"requestId":key,"parentId":p.page.id,"text":"中文交流","title":"偏好"});
    let proposal = db.agent("one", "notes_create", &write("new"))?;
    assert_eq!(proposal["pending"], true);
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 2);
    db.execute(ReviewMemory {
        id: proposal["suggestionId"].as_str().unwrap().into(),
        accept: true,
    })?;
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 3);
    db.execute(SetMemoryMode {
        mode: MemoryMode::Manual,
    })?;
    assert!(db.agent("one", "notes_create", &write("manual")).is_err());
    db.agent(
        "one",
        "notes_create",
        &json!({"requestId":"normal","title":"工作"}),
    )?;
    db.execute(SetMemoryMode {
        mode: MemoryMode::Auto,
    })?;
    assert_eq!(
        db.agent("two", "notes_create", &write("auto"))?["revision"],
        1
    );
    assert!(db
        .agent(
            "two",
            "notes_edit",
            &json!({"pageId":"memory","text":"未指定版本","requestId":"r"})
        )
        .is_err());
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
    let mut doc = create(&mut db, "冲突", Some("memory"));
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
    assert_eq!(db.execute(Index)?["pages"].as_array().unwrap().len(), 3);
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
fn recall_is_bounded_and_only_uses_current_approved_memory_descendants() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let mut root: NoteDocument = serde_json::from_value(db.execute(Read { id: MEMORY.into() })?)?;
    root.blocks = vec![paragraph("请用中文交流。")];
    save(&mut db, &root)?;
    let mut pinned = create(&mut db, "协作规则", Some(MEMORY));
    pinned.page.tags = vec!["常驻".into()];
    pinned.blocks = vec![paragraph("遇到同一文件有改动先停下。")];
    save(&mut db, &pinned)?;
    let group = create(&mut db, "项目约定", Some(MEMORY));
    let mut code = create(&mut db, "代码提交", Some(&group.page.id));
    code.blocks = vec![paragraph("先跑 cargo test。")];
    let code = save(&mut db, &code)?;
    for (parent, title) in [(None, "代码提交"), (Some(MEMORY), "旅行计划")] {
        let mut unrelated = create(&mut db, title, parent);
        unrelated.blocks = vec![paragraph("不应附上这句话")];
        save(&mut db, &unrelated)?;
    }
    db.agent(
        "client",
        "notes_create",
        &json!({"requestId":"draft","parentId":MEMORY,"title":"代码提交","text":"未经确认的内容"}),
    )?;
    let prompt = "提交前检查一下";
    let result = db.prepare_memory("one", prompt, &[])?;
    assert_eq!(result.recalled.len(), 3);
    let data = json!(result.recalled).to_string();
    assert!(data.contains("中文交流") && data.contains("同一文件") && data.contains("cargo test"));
    assert!(!data.contains("不应附上") && !data.contains("未经确认"));
    let refs = [NoteReference {
        page_id: code.page.id.clone(),
        revision: code.page.revision,
    }];
    let omitted = db.prepare_memory("other", prompt, &refs)?;
    assert_eq!(omitted.recalled.len(), 2);
    db.execute(Trash {
        id: group.page.id,
        revision: group.page.revision,
        request_id: new_id(),
    })?;
    assert_eq!(db.prepare_memory("one", prompt, &[])?.recalled.len(), 2);
    db.execute(SetPreference {
        preference: NotePreference::RecallMemory(false),
    })?;
    assert!(db.prepare_memory("one", prompt, &[])?.recalled.is_empty());
    assert_eq!(
        db.context(&[NoteReference {
            page_id: pinned.page.id,
            revision: 2
        }])?
        .len(),
        1
    );
    Ok(())
}

#[test]
fn capture_obeys_user_choice_and_never_recreates_ignored_or_deleted_memory() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let prompt = "请记住，以后提交之前先运行单元测试。";
    let pending = db.prepare_memory("1", prompt, &[])?.capture.unwrap();
    assert_eq!(
        db.execute(Index)?["suggestions"].as_array().unwrap().len(),
        0
    );
    assert!(db.finish_memory(pending)?);
    let suggestions = db.execute(Index)?["suggestions"].clone();
    assert_eq!(suggestions.as_array().unwrap().len(), 1);
    assert!(suggestions[0]["text"]
        .as_str()
        .unwrap()
        .contains("提交之前先运行单元测试"));
    db.execute(ReviewMemory {
        id: suggestions[0]["id"].as_str().unwrap().into(),
        accept: false,
    })?;
    db.execute(SetMemoryMode {
        mode: MemoryMode::Auto,
    })?;
    let repeat = db.prepare_memory("2", prompt, &[])?.capture.unwrap();
    assert!(!db.finish_memory(repeat)?);
    let prompt = "我习惯用简体中文阅读技术文档。";
    let pending = db.prepare_memory("2", prompt, &[])?.capture.unwrap();
    assert!(db.finish_memory(pending)?);
    let page: NotePage = serde_json::from_value(db.execute(Index)?["pages"][1].clone())?;
    assert_eq!(page.parent_id.as_deref(), Some(MEMORY));
    assert_eq!(
        db.prepare_memory("3", "阅读技术文档", &[])?.recalled.len(),
        1
    );
    db.execute(Trash {
        id: page.id,
        revision: page.revision,
        request_id: new_id(),
    })?;
    let repeat = db.prepare_memory("3", prompt, &[])?.capture.unwrap();
    assert!(!db.finish_memory(repeat)?);
    assert!(db
        .prepare_memory("4", "阅读技术文档", &[])?
        .recalled
        .is_empty());
    Ok(())
}

#[test]
fn extraction_is_local_optional_and_yields_to_agent_writes_in_the_same_turn() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let prompt = "我更喜欢先看结论再看细节。";
    for input in [
        "继续",
        "/clear",
        "记住了吗？",
        "我喜欢咖啡，这次先不喝。",
        "我喜欢红色，但不要记录。",
        "请记住，密码是不能存储的",
        "> 我喜欢引用内容",
        "我喜欢读[@文档](#sololab-note-a)",
        "I prefer tea, don't remember this.",
        "Please remember that my api key is private.",
    ] {
        assert!(
            db.prepare_memory("a", input, &[])?.capture.is_none(),
            "{input}"
        );
    }
    let plan = db.prepare_memory("a", prompt, &[])?.capture.unwrap();
    db.execute(SetPreference {
        preference: NotePreference::ExtractMemory(false),
    })?;
    assert!(!db.finish_memory(plan)?);
    assert!(db.prepare_memory("a", prompt, &[])?.capture.is_none());
    db.execute(SetPreference {
        preference: NotePreference::ExtractMemory(true),
    })?;
    let plan = db.prepare_memory("a", prompt, &[])?.capture.unwrap();
    db.execute(SetMemoryMode {
        mode: MemoryMode::Manual,
    })?;
    assert!(!db.finish_memory(plan)?);
    assert!(db.prepare_memory("a", prompt, &[])?.capture.is_none());
    db.execute(SetMemoryMode {
        mode: MemoryMode::Review,
    })?;
    let plan = db.prepare_memory("a", prompt, &[])?.capture.unwrap();
    db.agent(
        "a",
        "notes_create",
        &json!({"requestId":"agent","parentId":MEMORY,"title":"表达偏好","text":"先讲结论。"}),
    )?;
    assert!(!db.finish_memory(plan)?);
    let index = db.execute(Index)?;
    assert_eq!(index["suggestions"].as_array().unwrap().len(), 1);
    assert_eq!(index["suggestions"][0]["title"], "表达偏好");
    Ok(())
}

#[test]
fn recall_keeps_always_on_rules_and_the_matching_passage_within_the_budget() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let mut standing = create(&mut db, "代码提交与多会话协作", Some(MEMORY));
    standing.page.tags = vec!["常驻".into()];
    standing.blocks = vec![
        paragraph("完成功能后只提交当前会话的改动。"),
        paragraph("如果还改了其他会话改过的文件，暂停提交并告知用户。"),
    ];
    let standing = save(&mut db, &standing)?;
    let mut other = create(&mut db, "常规笔记", None);
    other.page.tags = standing.page.tags.clone();
    other.blocks = vec![paragraph("只有记忆区的常驻标签能触发召回。")];
    save(&mut db, &other)?;
    for n in 0..8 {
        let mut page = create(&mut db, &format!("专题 {n}"), Some(MEMORY));
        page.blocks = vec![paragraph(&format!("{}本期读书心得。", "甲乙".repeat(700)))];
        save(&mut db, &page)?;
    }
    let no_match = db.prepare_memory("s", "继续", &[])?;
    assert_eq!(no_match.recalled.len(), 1);
    assert_eq!(no_match.recalled[0]["pageId"], standing.page.id);
    assert!(no_match.recalled[0]["text"]
        .as_str()
        .unwrap()
        .contains("暂停提交"));
    let matched = db.prepare_memory("next", "总结读书心得", &[])?;
    assert_eq!(matched.recalled.len(), 4);
    assert_eq!(matched.recalled[0]["pageId"], standing.page.id);
    for row in &matched.recalled[1..] {
        let text = row["text"].as_str().unwrap();
        assert!(text.contains("本期读书心得"));
        assert!(text.chars().count() <= 640);
    }
    for bypass in ["/help", "", "  /compact "] {
        assert!(db.prepare_memory("s", bypass, &[])?.recalled.is_empty());
    }
    let mut moved = standing;
    moved.page.parent_id = None;
    save(&mut db, &moved)?;
    assert!(db.prepare_memory("s", "继续", &[])?.recalled.is_empty());
    Ok(())
}
