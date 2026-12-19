use super::*;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Edit {
    request_id: String,
    page_id: Option<String>,
    parent_id: Option<String>,
    expected_revision: Option<i64>,
    title: Option<String>,
    tags: Option<Vec<String>>,
    text: Option<String>,
    block_id: Option<String>,
    blocks: Option<Vec<NewBlock>>,
    checked: Option<bool>,
}

// Keep the tool schema small. The host owns IDs, rich content and presentation
// props, so a provider cannot supply arbitrary editor JSON or local file paths.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewBlock {
    #[serde(rename = "type")]
    kind: String,
    text: String,
    level: Option<u8>,
    checked: Option<bool>,
    language: Option<String>,
}

impl NewBlock {
    fn build(self) -> Result<NoteBlock> {
        ensure!(!self.text.trim().is_empty(), "块内容不能为空");
        let mut block = paragraph(&self.text);
        ensure!(
            self.level.is_none() || self.kind == "heading",
            "只有标题可指定 level"
        );
        ensure!(
            self.checked.is_none() || self.kind == "checkListItem",
            "只有待办可指定 checked"
        );
        ensure!(
            self.language.is_none() || self.kind == "codeBlock",
            "只有代码块可指定 language"
        );
        block.props = match self.kind.as_str() {
            "paragraph" | "bulletListItem" | "numberedListItem" | "quote" => json!({}),
            "heading" => {
                let level = self.level.unwrap_or(2);
                ensure!((1..=3).contains(&level), "标题层级应为 1 到 3");
                json!({"level":level})
            }
            "checkListItem" => json!({"checked":self.checked.unwrap_or(false)}),
            "codeBlock" => {
                let language = self.language.unwrap_or_else(|| "text".into());
                ensure!(language.len() <= 64, "代码块语言名称过长");
                json!({"language":language})
            }
            _ => bail!("不支持该块类型"),
        };
        block.kind = self.kind;
        Ok(block)
    }
}

fn offset(args: &Value) -> Result<i64> {
    let Some(value) = args.get("offset") else {
        return Ok(0);
    };
    value
        .as_i64()
        .filter(|n| *n >= 0)
        .context("offset 应为非负整数")
}

impl Notes {
    /// Tools take explicit page IDs and use the same transaction and validation as the editor.
    /// The caller supplies the session identity. It is never taken from tool arguments.
    pub fn agent(&mut self, session: &str, tool: &str, args: &Value) -> Result<Value> {
        match tool {
            "notes_search" => {
                let query = args
                    .get("query")
                    .map(|v| v.as_str().context("query 应为文本"))
                    .transpose()?
                    .unwrap_or_default();
                ensure!(query.chars().count() <= 512, "搜索关键词过长");
                let start = offset(args)?;
                let tx = self.db.transaction()?;
                let hits = search_slice(&tx, query, start, 51)?;
                let items = hits
                    .iter()
                    .take(50)
                    .map(|hit| {
                        let meta = page(&tx, hit["pageId"].as_str().context("无效的笔记 ID")?)?;
                        Ok(
                            json!({"pageId":meta.id,"title":name(&meta),"path":path(&tx,&meta)?,
                        "tags":meta.tags,"revision":meta.revision,"matchBlockId":hit["blockId"]}),
                        )
                    })
                    .collect::<Result<Vec<_>>>()?;
                let more = hits.len() > items.len();
                Ok(
                    json!({"pages":items,"more":more,"nextOffset":more.then(||start+50),
                    "memoryPageId":MEMORY,"memoryMode":memory_mode(&tx)?}),
                )
            }
            "notes_read" => {
                let tx = self.db.transaction()?;
                let id = args["pageId"].as_str().context("请提供 pageId")?;
                let doc = read(&tx, id)?;
                let pages = pages(&tx, false)?;
                let names = titles(&pages);
                let children = pages
                    .iter()
                    .filter(|p| p.parent_id.as_deref() == Some(id))
                    .map(|p| json!({"pageId":p.id,"title":name(p)}))
                    .collect::<Vec<_>>();
                let rows = ordered(&doc.blocks)?;
                let start = offset(args)? as usize;
                let mut list = Vec::new();
                let mut bytes = 0;
                for (parent, b) in rows.iter().skip(start).take(100) {
                    let mut targets = std::collections::HashSet::new();
                    let text = match b.kind.as_str() {
                        "image" | "video" | "file" | "audio" => {
                            b.props["caption"].as_str().unwrap_or_default().to_string()
                        }
                        _ => inline(&b.content, &names, &mut targets),
                    };
                    ensure!(text.len() <= 512 * 1024, "该块过长，请在笔记中拆分后再读取");
                    bytes += text.len();
                    if bytes > 512 * 1024 {
                        break;
                    }
                    let mut item = json!({"blockId":b.id,"parentBlockId":parent,"type":b.kind,
                        "text":text,"checked":b.props.get("checked"),"level":b.props.get("level")});
                    if !targets.is_empty() {
                        let mut ids = targets
                            .into_iter()
                            .filter(|id| names.contains_key(id))
                            .collect::<Vec<_>>();
                        ids.sort_unstable();
                        item["linkedPageIds"] = json!(ids);
                    }
                    if b.kind == "codeBlock" {
                        item["language"] = b.props["language"].clone();
                    }
                    list.push(item);
                }
                let end = start.saturating_add(list.len());
                Ok(
                    json!({"pageId":id,"title":name(&doc.page),"path":path(&tx,&doc.page)?,
                    "tags":doc.page.tags,"revision":doc.page.revision,"children":children,"blocks":list,
                    "nextOffset":(end<rows.len()).then_some(end),"memoryMode":memory_mode(&tx)?}),
                )
            }
            "notes_create" | "notes_edit" => {
                let edit: Edit =
                    serde_json::from_value(args.clone()).context("笔记写入参数无效")?;
                let author = format!("agent:{session}");
                let key = receipt(&author, &edit.request_id, &(tool, args))?;
                let tx = self
                    .db
                    .transaction_with_behavior(TransactionBehavior::Immediate)?;
                if let Some(result) = replay(&tx, &key)? {
                    return Ok(result);
                }
                let mut doc = if tool == "notes_create" {
                    ensure!(
                        edit.page_id.is_none()
                            && edit.block_id.is_none()
                            && edit.expected_revision.is_none(),
                        "新建页面不能指定已有页面或块"
                    );
                    ensure!(
                        edit.title.as_ref().is_some_and(|t| !t.trim().is_empty()),
                        "请提供笔记标题"
                    );
                    new_page(new_id(), String::new(), edit.parent_id.clone())
                } else {
                    ensure!(edit.parent_id.is_none(), "编辑笔记不能更改归属页面");
                    checked_page(
                        &tx,
                        edit.page_id.as_deref().context("请提供 pageId")?,
                        edit.expected_revision
                            .context("请先读取笔记并提供 expectedRevision")?,
                    )?
                };
                let preview = edit.apply(&mut doc)?;
                let mode = if is_memory(&tx, &doc.page)? {
                    memory_mode(&tx)?
                } else {
                    MemoryMode::Auto
                };
                let result = submit(&tx, doc, &author, mode, &preview)?;
                record(&tx, key, &result)?;
                tx.commit()?;
                Ok(result)
            }
            _ => bail!("未知笔记工具"),
        }
    }
}

/// Explicit tool calls and on-device extraction share the same review and revision rules.
pub(super) fn submit(
    tx: &Connection,
    doc: NoteDocument,
    author: &str,
    mode: MemoryMode,
    preview: &str,
) -> Result<Value> {
    Ok(match mode {
        MemoryMode::Manual => bail!("当前记忆模式为手动，请把建议交给用户自行记录"),
        MemoryMode::Review => {
            let id = new_id();
            let path = path(tx, &doc.page)?.join(" / ");
            let preview = format!("{path}\n{preview}");
            let snapshot = serde_json::to_string(&doc)?;
            ensure!(
                snapshot.len() <= 8 * 1024 * 1024,
                "记忆页面过大，请拆分内容"
            );
            tx.execute("INSERT INTO memory_suggestions(id,title,preview,author,document) VALUES(?,?,?,?,?)",
                params![id,doc.page.title,preview,author,snapshot])?;
            json!({"pending":true,"suggestionId":id,"message":"已提交建议，等待用户确认，尚未写入记忆"})
        }
        MemoryMode::Auto => {
            let saved = write(tx, doc, author)?;
            json!({"pageId":saved.page.id,"revision":saved.page.revision,"title":name(&saved.page)})
        }
    })
}

impl Edit {
    /// All changes are applied to a local document before a single revision is committed.
    fn apply(self, doc: &mut NoteDocument) -> Result<String> {
        ensure!(
            self.text.is_some()
                || self.title.is_some()
                || self.tags.is_some()
                || self.blocks.is_some()
                || self.checked.is_some(),
            "没有提供要写入的内容"
        );
        ensure!(
            self.blocks.is_none() || (self.text.is_none() && self.block_id.is_none()),
            "追加 blocks 时不能同时指定 text 或 blockId"
        );
        ensure!(
            self.checked.is_none() || self.block_id.is_some(),
            "设置完成状态需要提供待办的 blockId"
        );
        if let Some(text) = &self.text {
            ensure!(
                !text.trim().is_empty() && text.len() <= 512 * 1024,
                "请提供有效的正文"
            );
        }

        let mut preview = vec![];
        if let Some(title) = self.title {
            ensure!(
                !title.trim().is_empty() && title.chars().count() <= 512,
                "请提供有效标题"
            );
            if doc.page.revision == 0 {
                preview.push("新建子页面".into());
            } else {
                preview.push(format!("将「{}」改名为「{}」", name(&doc.page), title));
            }
            doc.page.title = title;
        }
        if let Some(tags) = self.tags {
            ensure!(
                tags.len() <= 128
                    && tags
                        .iter()
                        .all(|t| !t.trim().is_empty() && t.chars().count() <= 128),
                "标签无效"
            );
            preview.push(if tags.is_empty() {
                "移除全部标签".into()
            } else {
                format!("标签改为 #{}", tags.join(" #"))
            });
            doc.page.tags = tags;
        }
        if let Some(id) = self.block_id {
            ensure!(
                self.text.is_some() || self.checked.is_some(),
                "修改块需要提供 text 或 checked"
            );
            let b = visit_mut(&mut doc.blocks, &id).context("此块不存在，请重新读取笔记")?;
            if let Some(checked) = self.checked {
                ensure!(b.kind == "checkListItem", "只能更改待办的完成状态");
                b.props["checked"] = json!(checked);
                preview.push(if checked {
                    "勾选待办".into()
                } else {
                    "取消勾选待办".into()
                });
            }
            if let Some(text) = self.text {
                ensure!(
                    matches!(
                        b.kind.as_str(),
                        "paragraph"
                            | "heading"
                            | "quote"
                            | "bulletListItem"
                            | "numberedListItem"
                            | "checkListItem"
                            | "codeBlock"
                    ),
                    "该块无法使用纯文本替换"
                );
                preview.push(format!(
                    "原文\n{}\n替换为\n{text}",
                    inline(&b.content, &Default::default(), &mut Default::default())
                ));
                b.content = paragraph(&text).content;
            } else {
                preview.push(inline(
                    &b.content,
                    &Default::default(),
                    &mut Default::default(),
                ));
            }
        } else {
            let added = if let Some(items) = self.blocks {
                ensure!(
                    !items.is_empty()
                        && items.len() <= 100
                        && items.iter().map(|b| b.text.len()).sum::<usize>() <= 512 * 1024,
                    "每次最多追加 100 块且内容不超过 512 KB"
                );
                items
                    .into_iter()
                    .map(NewBlock::build)
                    .collect::<Result<Vec<_>>>()?
            } else if let Some(text) = self.text {
                text.split("\n\n").map(paragraph).collect()
            } else {
                vec![]
            };
            if !added.is_empty() {
                if doc.page.revision == 0 {
                    doc.blocks.clear();
                } else {
                    preview.push("在页尾追加".into());
                }
                preview.push(readable(&added, &Default::default(), 0));
                doc.blocks.extend(added);
            }
        }
        Ok(preview.join("\n"))
    }
}
