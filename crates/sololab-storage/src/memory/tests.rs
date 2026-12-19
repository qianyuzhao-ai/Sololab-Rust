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
