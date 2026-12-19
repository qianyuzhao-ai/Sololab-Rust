use super::*;
use MemoryRequest::*;
struct Temp(std::path::PathBuf);
impl Temp {
    fn new() -> Self {
        Self(std::env::temp_dir().join(new_id()))
    }
    fn open(&self) -> Memory {
        Memory::open(&self.0).unwrap()
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn agent_tools_enforce_review_mode_retries_and_revision_checks() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    let create = json!({"title":"语言","text":"使用中文","requestId":"1"});
    let pending = db.agent("a", "memory_create", &create)?;
    assert_eq!(db.agent("a", "memory_create", &create)?, pending);
    assert!(db
        .agent(
            "a",
            "memory_create",
            &json!({"title":"x","text":"y","requestId":"1"})
        )
        .is_err());
    assert_eq!(
        db.agent("b", "memory_search", &json!({}))?["items"],
        json!([])
    );
    let state = db.execute(Review {
        id: pending["suggestionId"].as_str().unwrap().into(),
        accept: true,
    })?;
    let id = state["items"][0]["id"].as_str().unwrap();
    let change = json!({"id":id,"requestId":"2","title":"语言","text":"英文","expectedRevision":1});
    let update = db.agent("a", "memory_update", &change)?;
    let mut second = dir.open();
    second.execute(Save {
        id: Some(id.into()),
        expected_revision: 1,
        title: "语言".into(),
        text: "简体中文".into(),
        pinned: true,
        project_id: None,
    })?;
    assert!(db
        .execute(Review {
            id: update["suggestionId"].as_str().unwrap().into(),
            accept: true
        })
        .is_err());
    assert_eq!(
        db.agent("a", "memory_read", &json!({"id":id}))?["text"],
        "简体中文"
    );
    db.execute(SetMode {
        mode: MemoryMode::Manual,
    })?;
    assert!(db.agent("b", "memory_create", &create).is_err());
    db.execute(SetRecall { enabled: false })?;
    assert!(db.prepare_memory("a", "中文")?.recalled.is_empty());
    assert!(db.agent("a", "memory_search", &json!({})).is_err());
    assert!(db.agent("a", "memory_read", &json!({"id":id})).is_err());
    db.execute(SetRecall { enabled: true })?;
    db.execute(SetMode {
        mode: MemoryMode::Auto,
    })?;
    assert!(db.agent("b", "memory_update", &change).is_err());
    db.agent(
        "a",
        "memory_forget",
        &json!({"id":id,"expectedRevision":2,"requestId":"3"}),
    )?;
    assert_eq!(db.execute(History { id: id.into() })?, json!([]));
    assert_eq!(db.execute(Index)?["suggestions"], json!([]));
    assert!(!dir.0.join("notes").exists());
    Ok(())
}

#[test]
fn dismissed_and_forgotten_preferences_are_not_relearned() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    for (i, msg) in ["我习惯先做计划再写代码。", "我习惯先看结论再看细节。"]
        .iter()
        .enumerate()
    {
        let plan = db.prepare_memory("a", msg)?.capture.unwrap();
        assert!(db.finish_memory(plan)?);
        let s = db.execute(Index)?;
        let saved = db.execute(Review {
            id: s["suggestions"][0]["id"].as_str().unwrap().into(),
            accept: i == 1,
        })?;
        if i == 1 {
            db.execute(Forget {
                id: saved["items"][0]["id"].as_str().unwrap().into(),
                expected_revision: 1,
            })?;
        }
        let plan = db.prepare_memory("b", msg)?.capture.unwrap();
        assert!(!db.finish_memory(plan)?);
    }
    Ok(())
}

#[test]
fn pinned_entries_and_matching_passages_share_a_bounded_budget() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    for n in 0..8 {
        db.execute(Save {
            id: None,
            expected_revision: 0,
            title: format!("专题 {n}"),
            text: format!("{}本期读书心得。", "甲乙".repeat(700)),
            pinned: n == 0,
            project_id: None,
        })?;
    }
    assert_eq!(db.prepare_memory("s", "继续")?.recalled.len(), 1);
    let rows = db.prepare_memory("s", "总结读书心得")?.recalled;
    assert_eq!(rows.len(), 4);
    assert_eq!(rows[0]["title"], "专题 0");
    for row in rows {
        let text = row["text"].as_str().unwrap();
        assert!(text.contains("本期读书心得") && text.chars().count() <= 640);
    }
    for bypass in ["/help", "", " /compact "] {
        assert!(db.prepare_memory("s", bypass)?.recalled.is_empty());
    }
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
        assert!(db.prepare_memory("a", input)?.capture.is_none(), "{input}");
    }
    let plan = db.prepare_memory("a", prompt)?.capture.unwrap();
    db.execute(SetExtract { enabled: false })?;
    assert!(!db.finish_memory(plan)?);
    assert!(db.prepare_memory("a", prompt)?.capture.is_none());
    db.execute(SetExtract { enabled: true })?;
    let plan = db.prepare_memory("a", prompt)?.capture.unwrap();
    db.execute(SetMode {
        mode: MemoryMode::Manual,
    })?;
    assert!(!db.finish_memory(plan)?);
    assert!(db.prepare_memory("a", prompt)?.capture.is_none());
    db.execute(SetMode {
        mode: MemoryMode::Review,
    })?;
    let plan = db.prepare_memory("a", prompt)?.capture.unwrap();
    db.agent(
        "a",
        "memory_create",
        &json!({"requestId":"agent","title":"表达偏好","text":"先讲结论。"}),
    )?;
    assert!(!db.finish_memory(plan)?);
    let index = db.execute(Index)?;
    assert_eq!(index["suggestions"].as_array().unwrap().len(), 1);
    assert_eq!(index["suggestions"][0]["title"], "表达偏好");
    Ok(())
}

#[test]
fn project_isolation_includes_pinned_entries_and_direct_mcp_ids() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    db.execute(SetMode {
        mode: MemoryMode::Auto,
    })?;
    db.bind_session(Some("a".into()), Some("native-a".into()));
    let created = db.agent(
        "one",
        "memory_create",
        &json!({"title":"构建","text":"统一使用 pnpm","requestId":"1"}),
    )?;
    let id = created["id"].as_str().unwrap();
    assert_eq!(
        db.execute(Index)?["items"][0]["source"]["nativeSession"],
        "native-a"
    );
    db.execute(Save {
        id: Some(id.into()),
        expected_revision: 1,
        title: "构建".into(),
        text: "统一使用 pnpm".into(),
        pinned: true,
        project_id: Some("a".into()),
    })?;
    db.agent(
        "one",
        "memory_create",
        &json!({"title":"沟通","scope":"global","text":"使用中文","requestId":"2"}),
    )?;
    assert_eq!(
        db.prepare_memory("one", "继续")?.recalled[0]["memoryId"],
        id
    );
    assert_eq!(
        db.agent("one", "memory_search", &json!({"query":"构建 pn"}))?["items"][0]["id"],
        id
    );
    for project in [None, Some("b".into())] {
        db.bind_session(project, None);
        assert_eq!(db.prepare_memory("two", "中文 pnpm")?.recalled.len(), 1);
        assert_eq!(
            db.agent("two", "memory_search", &json!({}))?["items"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            db.agent("two", "memory_search", &json!({"query":"pnpm"}))?["items"],
            json!([])
        );
        for tool in ["memory_read", "memory_update", "memory_forget"] {
            assert!(db.agent("two",tool,&json!({"id":id,"requestId":"write","expectedRevision":2,"title":"xxx","text":"xxx"})).is_err());
        }
    }
    Ok(())
}

#[test]
fn corrections_remain_in_the_source_project_and_respect_opt_out() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    for msg in [
        "No worries, use whatever.",
        "No, use npm this time.",
        "不要再写入密码。",
        "这次不要再改动。",
        "请不要保存，纠正一下用 pnpm。",
        "不是这个问题。",
    ] {
        assert!(db.prepare_memory("a", msg)?.capture.is_none(), "{msg}");
    }
    for (i, msg) in [
        "不对，以后请用 pnpm。",
        "No, use pnpm instead.",
        "以后不要再用 npm。",
        "I told you to use pnpm.",
    ]
    .iter()
    .enumerate()
    {
        for project in ["a", "b"] {
            db.bind_session(Some(project.into()), Some(format!("{project}-{i}")));
            let plan = db.prepare_memory(project, msg)?.capture.unwrap();
            db.bind_session(None, None);
            assert!(db.finish_memory(plan)?);
            let index = db.execute(Index)?;
            let s = &index["suggestions"][0];
            assert_eq!(s["source"]["kind"], "correction");
            assert_eq!(s["source"]["sessionId"], project);
            assert_eq!(s["projectId"], project);
            assert!(db.prepare_memory("a", "pnpm")?.recalled.is_empty());
            let change = db.take_changes().pop().unwrap();
            db.undo(change)?;
            assert_eq!(db.execute(Index)?["suggestions"], json!([]));
        }
    }
    Ok(())
}

#[test]
fn undo_and_fts_follow_revisions_without_overwriting_later_edits() -> Result<()> {
    let dir = Temp::new();
    let mut db = dir.open();
    db.execute(SetMode {
        mode: MemoryMode::Auto,
    })?;
    let create = json!({"title":"开发工具","text":"优先用 Rust 编写","requestId":"create"});
    let created = db.agent("a", "memory_create", &create)?;
    let id = created["id"].as_str().unwrap();
    db.agent("a", "memory_create", &create)?;
    let mut changes = db.take_changes();
    assert_eq!(changes.len(), 1);
    let old = changes.pop().unwrap();
    let search = || Search {
        query: "工具 rus".into(),
    };
    assert_eq!(db.execute(search())?, json!([id]));
    db.agent("a","memory_update",&json!({"title":"开发工具","text":"改为 Swift","id":id,"requestId":"update","expectedRevision":1}))?;
    assert_eq!(db.execute(search())?, json!([]));
    assert!(db.undo(old).is_err());
    let update = db.take_changes().pop().unwrap();
    db.undo(update)?;
    assert_eq!(db.execute(search())?, json!([id]));
    let before = db.execute(History { id: id.into() })?;
    db.agent(
        "a",
        "memory_forget",
        &json!({"id":id,"requestId":"delete","expectedRevision":3}),
    )?;
    let deleted = db.take_changes().pop().unwrap();
    assert_eq!(db.execute(search())?, json!([]));
    db.undo(deleted)?;
    assert_eq!(db.execute(History { id: id.into() })?, before);
    assert_eq!(db.execute(search())?, json!([id]));
    let plan = db
        .prepare_memory("a", "我喜欢先看结论再看细节。")?
        .capture
        .unwrap();
    db.finish_memory(plan)?;
    let change = db.take_changes().pop().unwrap();
    assert_eq!(change.action, "create");
    db.undo(change)?;
    assert!(db.prepare_memory("a", "结论")?.recalled.is_empty());
    Ok(())
}

#[test]
fn version_one_upgrades_and_all_pinned_preferences_survive_the_budget() -> Result<()> {
    let dir = Temp::new();
    let db = dir.open();
    db.db
        .execute_batch("DROP TABLE memory_fts; PRAGMA user_version=1;")?;
    for n in 0..6 {
        let body = json!({"id":n.to_string(),"title":"个人偏好","text":"统一使用中文","pinned":true,"tags":[],"updatedAt":"","revision":1,"author":"user"});
        db.db.execute(
            "INSERT INTO memories VALUES(?,?)",
            params![n.to_string(), body.to_string()],
        )?;
    }
    drop(db);
    let mut db = dir.open();
    assert_eq!(
        db.execute(Search {
            query: "偏好 中文".into()
        })?
        .as_array()
        .unwrap()
        .len(),
        6
    );
    db.bind_session(Some("new".into()), None);
    assert_eq!(db.prepare_memory("x", "继续")?.recalled.len(), 6);
    Ok(())
}
