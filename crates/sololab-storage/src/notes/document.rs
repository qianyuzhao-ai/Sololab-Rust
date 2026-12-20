use super::*;
use std::collections::{HashMap, HashSet};

pub(super) fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub(super) fn paragraph(text: &str) -> NoteBlock {
    NoteBlock {
        id: new_id(),
        kind: "paragraph".into(),
        props: json!({}),
        content: if text.is_empty() {
            json!([])
        } else {
            json!([{"type":"text","text":text,"styles":{}}])
        },
        children: vec![],
    }
}

pub(super) fn new_page(id: String, title: String, parent_id: Option<String>) -> NoteDocument {
    NoteDocument {
        page: NotePage {
            id,
            title,
            parent_id,
            day: None,
            tags: vec![],
            favorite: false,
            revision: 0,
            updated_at: String::new(),
        },
        blocks: vec![paragraph("")],
    }
}

pub(super) fn visit_mut<'a>(blocks: &'a mut [NoteBlock], id: &str) -> Option<&'a mut NoteBlock> {
    for block in blocks {
        if block.id == id {
            return Some(block);
        }
        if let Some(found) = visit_mut(&mut block.children, id) {
            return Some(found);
        }
    }
    None
}

pub(super) fn ordered(blocks: &[NoteBlock]) -> Result<Vec<(Option<&str>, &NoteBlock)>> {
    fn walk<'a>(
        parent: Option<&'a str>,
        blocks: &'a [NoteBlock],
        depth: usize,
        rows: &mut Vec<(Option<&'a str>, &'a NoteBlock)>,
        seen: &mut HashSet<&'a str>,
    ) -> Result<()> {
        ensure!(depth <= 48, "笔记块嵌套过深");
        for b in blocks {
            ensure!(
                !b.id.is_empty() && b.id.len() <= 128 && seen.insert(&b.id),
                "笔记中存在空白或重复的块 ID"
            );
            ensure!(!b.kind.is_empty() && b.props.is_object(), "笔记块属性无效");
            rows.push((parent, b));
            if !b.children.is_empty() {
                walk(Some(&b.id), &b.children, depth + 1, rows, seen)?;
            }
        }
        Ok(())
    }
    let mut rows = vec![];
    walk(None, blocks, 0, &mut rows, &mut HashSet::new())?;
    ensure!(!rows.is_empty(), "笔记至少需要一个内容块");
    Ok(rows)
}

pub(super) fn read_blocks(tx: &Connection, page: &str) -> Result<Vec<NoteBlock>> {
    let mut stmt =
        tx.prepare("SELECT parent,body FROM blocks WHERE page_id=? ORDER BY position")?;
    let mut rows = stmt.query([page])?;
    let mut children: HashMap<Option<String>, Vec<NoteBlock>> = HashMap::new();
    while let Some(row) = rows.next()? {
        let block: NoteBlock = serde_json::from_str(&row.get::<_, String>(1)?)?;
        children.entry(row.get(0)?).or_default().push(block);
    }
    fn nest(
        parent: Option<String>,
        children: &mut HashMap<Option<String>, Vec<NoteBlock>>,
        depth: usize,
    ) -> Result<Vec<NoteBlock>> {
        ensure!(depth <= 49, "笔记块嵌套过深");
        let mut blocks = children.remove(&parent).unwrap_or_default();
        for b in &mut blocks {
            b.children = nest(Some(b.id.clone()), children, depth + 1)?;
        }
        Ok(blocks)
    }
    let result = nest(None, &mut children, 0)?;
    ensure!(
        !result.is_empty() && children.is_empty(),
        "笔记块层级损坏，未覆盖原有数据"
    );
    Ok(result)
}

// Table cells can contain the same styled text, links and page references as paragraphs.
pub(super) fn inline(
    value: &Value,
    titles: &HashMap<String, String>,
    links: &mut HashSet<String>,
) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Array(items) => items.iter().map(|v| inline(v, titles, links)).collect(),
        Value::Object(_) if value["type"] == "noteLink" => {
            let id = value["props"]["pageId"].as_str().unwrap_or_default();
            if !id.is_empty() {
                links.insert(id.to_owned());
            }
            format!(
                "[[{}]]",
                titles.get(id).map(String::as_str).unwrap_or("未找到笔记")
            )
        }
        Value::Object(_) if value["type"] == "linkChip" => {
            let url = value["props"]["url"].as_str().unwrap_or_default();
            let title = value["props"]["title"].as_str().unwrap_or_default();
            let label = if title.is_empty() { url } else { title };
            if url.is_empty() {
                label.to_owned()
            } else {
                format!("[{label}]({url})")
            }
        }
        Value::Object(_) if value["type"] == "link" => {
            format!(
                "[{}]({})",
                inline(&value["content"], titles, links),
                value["href"].as_str().unwrap_or_default()
            )
        }
        Value::Object(_) if value["rows"].is_array() => value["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| {
                r["cells"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|c| inline(c, titles, links))
                    .collect::<Vec<_>>()
                    .join("\t")
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Value::Object(_) => value["text"]
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| inline(&value["content"], titles, links)),
        _ => String::new(),
    }
}

pub(super) fn readable(
    blocks: &[NoteBlock],
    titles: &HashMap<String, String>,
    depth: usize,
) -> String {
    let mut lines = vec![];
    for block in blocks {
        let props = &block.props;
        let text = inline(&block.content, titles, &mut HashSet::new());
        let line = match block.kind.as_str() {
            "heading" => format!(
                "{} {text}",
                "#".repeat(props["level"].as_u64().unwrap_or(2).clamp(1, 6) as usize)
            ),
            "quote" => format!("> {text}"),
            "checkListItem" if props["checked"] == true => format!("- [x] {text}"),
            "checkListItem" => format!("- [ ] {text}"),
            "bulletListItem" => format!("- {text}"),
            "numberedListItem" => format!("1. {text}"),
            "codeBlock" => format!(
                "```{}\n{text}\n```",
                props["language"].as_str().unwrap_or_default()
            ),
            "divider" => "---".into(),
            "image" | "video" | "file" | "audio" => format!(
                "[{}] {}",
                block.kind,
                props["caption"].as_str().unwrap_or_default()
            ),
            _ => text,
        };
        lines.push(format!("{}{line}", "  ".repeat(depth)));
        if !block.children.is_empty() {
            lines.push(readable(&block.children, titles, depth + 1));
        }
    }
    lines.join("\n")
}

// Resolve only actual link destinations. Most autosaves never read any
// other page. Keep an unresolved link in the index so restore can reconnect it.
fn index_text(
    tx: &Connection,
    block: &NoteBlock,
    names: &mut HashMap<String, String>,
    links: &mut HashSet<String>,
) -> Result<String> {
    let mut targets = HashSet::new();
    let mut text = inline(&block.content, names, &mut targets);
    if targets.iter().any(|id| !names.contains_key(id)) {
        for id in &targets {
            if !names.contains_key(id) {
                let label = if exists(tx, id)? {
                    name(&page(tx, id)?).to_owned()
                } else {
                    "未找到笔记".into()
                };
                names.insert(id.to_owned(), label);
            }
        }
        text = inline(&block.content, names, links);
    } else {
        links.extend(targets);
    }
    if matches!(block.kind.as_str(), "image" | "file" | "video" | "audio") {
        text = ["name", "caption"]
            .into_iter()
            .filter_map(|k| block.props[k].as_str())
            .collect::<Vec<_>>()
            .join(" ");
    }
    Ok(text)
}

// The target title appears in search results and tasks. Refresh the projection
// without creating a synthetic edit to any referring document.
pub(super) fn refresh_links_to(tx: &Connection, target: &str) -> Result<()> {
    let mut query = tx.prepare(
        "SELECT b.page_id,b.body FROM links l JOIN blocks b ON b.page_id=l.page_id
         WHERE l.target=? AND instr(b.body,'noteLink')>0",
    )?;
    let rows = query
        .query_map([target], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut names = HashMap::new();
    for (id, body) in rows {
        let block: NoteBlock = serde_json::from_str(&body)?;
        let plain = index_text(tx, &block, &mut names, &mut HashSet::new())?;
        tx.execute(
            "UPDATE blocks SET plain=? WHERE page_id=? AND id=?",
            params![plain, id, block.id],
        )?;
    }
    Ok(())
}

pub(super) fn write_blocks(tx: &Connection, doc: &NoteDocument) -> Result<()> {
    let page = &doc.page;
    let rows = ordered(&doc.blocks)?;
    let mut old = tx
        .prepare("SELECT id FROM blocks WHERE page_id=?")?
        .query_map([&page.id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<HashSet<_>>>()?;
    let mut links = HashSet::new();
    let mut names = HashMap::new();
    // Do not replace rows on edit. Preserve the original completion time across moves and renames.
    let mut put = tx.prepare(
        "INSERT INTO blocks(page_id,id,parent,position,body,plain,checked,completed_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT(page_id,id) DO UPDATE SET
           parent=excluded.parent, position=excluded.position, body=excluded.body,
           plain=excluded.plain, checked=excluded.checked,
           completed_at=CASE WHEN excluded.checked=1 THEN coalesce(blocks.completed_at,excluded.completed_at) END
         WHERE blocks.parent IS NOT excluded.parent OR blocks.position!=excluded.position
            OR blocks.body!=excluded.body OR blocks.plain!=excluded.plain")?;
    for (position, (parent, block)) in rows.into_iter().enumerate() {
        let checked = (block.kind == "checkListItem").then(|| block.props["checked"] == true);
        let plain = index_text(tx, block, &mut names, &mut links)?;
        let mut body = json!({"id":block.id,"type":block.kind,"props":block.props});
        if !block.content.is_null() {
            body["content"] = block.content.clone();
        }
        put.execute(params![
            page.id,
            block.id,
            parent,
            position,
            body.to_string(),
            plain,
            checked,
            (checked == Some(true)).then_some(&page.updated_at)
        ])?;
        old.remove(&block.id);
    }
    for id in old {
        tx.execute(
            "DELETE FROM blocks WHERE page_id=? AND id=?",
            params![page.id, id],
        )?;
    }
    tx.execute("DELETE FROM links WHERE page_id=?", [&page.id])?;
    for target in links {
        tx.execute(
            "INSERT INTO links(page_id,target) VALUES(?,?)",
            params![page.id, target],
        )?;
    }
    Ok(())
}
