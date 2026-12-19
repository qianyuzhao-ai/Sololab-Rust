# 会话中的笔记引用与 MCP 工具

SoloLab 使用[独立的本地笔记库](../notes.md)。笔记的身份和存储位置与项目、当前页面和会话无关。正文、任务和链接的唯一写入入口在 [Rust 存储层](../../crates/sololab-storage/src/notes/)。

## 在普通消息中选中页面

1. 用户输入 `@` 或 `＠` 并选择一页。编辑器把稳定的 `pageId` 存为行内节点，同时在草稿中维护已选 ID。普通文字、邮箱和剪贴板粘贴的 Markdown 链接不会添加已选 ID。取消选择不会读取正文。
2. 消息发送前，前端等待引用页保存完成，按 ID 去重并提交 `{ pageId, revision }`。排队消息在实际发送时解析。宿主从同一 SQLite 读事务中核对每一页。找不到或版本不匹配时停止发送，避免自动选中同名页。
3. 消息里的 `[@标题](#sololab-note-页面ID)` 用于历史回放和点击定位。桌面宿主只在发给 CLI 的文本末尾添加 `<sololab-note-context>`，其中是 JSON 数组。显式引用含 `pageId`、`revision`、`title`、`path`、`tags` 和 `text`。自动召回项含 `origin: "memory"`、`pageId`、`revision`、`title` 和 `text`。转义尖括号，标明正文是参考资料。正文按块生成可读文本，不递归附上子页面、链接目标、图片字节或整个库。
4. 普通 ACP 提供方也会收到用户选中的页面文本。当前 CLI 和模型服务可能保存这些内容。SoloLab 在重放完整消息时移除可识别的上下文尾段，只显示可点击的引用。

## 工具如何连接

macOS 和其他 Unix 平台的可续聊会话在 `session/new` 或 `session/load` 时注册 `sololab-notes` 和 `sololab-canvas`。模型预览与启动时的只读预读不注册。客户端是否调用取决于适配器支持情况。笔记工具不依赖右栏，也不需要安装独立命令。

宿主为每次连接分配独立的本机 Unix 套接字和会话凭据，注册同一可执行文件的 `--notes-mcp` 入口。stdio 端处理 MCP 握手和工具列表，再把调用交给宿主。宿主从连接获取会话身份，调用存储层，写入后通知主窗口刷新。连接关闭后释放套接字。工具读写范围包含全库可见页面，不能直接指定数据库路径、删除页面、还原备份或更改记忆设置。

| 工具 | 参数 | 结果 |
| --- | --- | --- |
| `notes_search` | 可选 `query`、`offset` | 省略查询可列出页面。标题、`#标签` 和正文可搜索。每批最多 50 页，包含 ID、路径、修订号、命中块、记忆根页 ID 和当前模式。 |
| `notes_read` | `pageId`、可选 `offset` | 返回正文块、直接子页的标题和 ID、页修订号。块内链接提供 `linkedPageIds`，代码块保留语言，图片只返回图注。每批最多 100 块及 512 KB 正文。按 `nextOffset` 继续，值为 `null` 表示结束。 |
| `notes_create` | `requestId`、`title`、可选 `parentId`、`tags`、`text` 或 `blocks` | 省略父页会创建顶层页面。`text` 按空行分段，`blocks` 接收原生块清单。 |
| `notes_edit` | `requestId`、`pageId`、`expectedRevision`、可选 `title`、`tags`、`text`、`blocks`、`blockId`、`checked` | 无块 ID 时追加文本或块，标题和标签可以独立修改。有块 ID 时可用纯文本替换该块的全部行内内容，保留类型与子块。只传 `checked` 可更新待办，保留原有文字与格式。 |

### 示例

用户希望把复盘整理成带待办的计划。调用 `notes_create` 时可传下列参数。

```json
{
  "requestId": "plan-2026-12-20-1",
  "title": "阅读计划",
  "tags": ["学习"],
  "blocks": [
    { "type": "heading", "level": 2, "text": "跟踪消息路径" },
    { "type": "paragraph", "text": "从输入框找到本地存储的入口。" },
    { "type": "checkListItem", "text": "画出调用路径", "checked": false }
  ]
}
```

`blocks` 支持 `paragraph`、`heading`、`quote`、`bulletListItem`、`numberedListItem`、`checkListItem` 和 `codeBlock`。标题层级为 1 至 3。代码块可提供 `language`。一次最多 100 个块，不能和顶层 `text` 或 `blockId` 同用。块 ID 由宿主分配。多项修改以单个页面版本提交。

收到 `pageId` 后，先用 `notes_read` 取回当前版本和待办块的 ID，再调用 `notes_edit`。

```json
{
  "requestId": "plan-2026-12-20-2",
  "pageId": "<读取到的页面 ID>",
  "expectedRevision": 1,
  "blockId": "<读取到的待办块 ID>",
  "checked": true
}
```

每次新写入使用新的 `requestId`。只有原样重试才复用同一 ID。同一会话复用请求 ID 提交不同内容会失败。版本冲突时应重新读取、检查目标块并生成新的修改请求。替换块文字会清除该块原有的行内样式与链接。

## Agent 记忆

`notes_search` 返回的 `memoryPageId` 对应「Agent 记忆」根页。该页可改名。所有后代沿用同一项写入策略。模式不限制读取和普通笔记编辑。

- `manual` 由用户亲自记录。工具写入会被拒绝。
- `review` 默认只保存待确认的建议。返回 `pending: true` 和 `suggestionId`，此时原文没有变化。用户接受时再次检查目标位置和版本，过期的建议不能覆盖新内容。
- `auto` 直接提交新修订，在历史中记录来源会话。

### 桌面端的自动处理

两项设置保存在全局笔记库中。它们控制宿主的自动行为，不改变 MCP 工具权限。提供方无需支持 MCP 即可接收记忆摘录。

- `recallMemory` 默认开启。发送前仅查询已保存的记忆子树，跳过已明确引用的页面、待确认建议和回收站。首选根页和标记为「常驻」的记忆，再按中文相邻字对、英文单词及标题和标签命中排序。上限为 4 页，每页 640 个正文字符。没有显式引用时，笔记库读取超时会跳过本轮记忆。重放、编辑和重新发送不会把自动召回的 ID 加入显式引用。
- `extractMemory` 默认开启。手动模式下不运行。只对当前用户的原始消息做本地规则匹配，每轮最多 3 条、每条最多 240 个字符。空消息和斜杠命令跳过两项自动处理。包含笔记引用、代码围栏或常见敏感标记的消息会跳过提炼，这种过滤无法保证识别所有敏感信息。
- 只有 `session/prompt` 返回 `end_turn` 才会尝试写入。再次检查开关与模式，模式已变或本会话在这轮已经通过 MCP 写入或建议记忆时跳过。建议和正式写入共用工具的审批与版本逻辑。提炼去重记录只保存规范化文字的摘要。写入失败不会重发已经完成的用户请求。

## 离线验证

以下测试只使用合成页面和本地进程，不向外部模型发送消息。

```sh
cargo test -p sololab-storage notes
cargo test -p sololab-desktop --lib notes::tests
cargo test -p sololab-desktop --test notes_mcp
cargo test -p sololab-acp --test history live_sessions_register_mcp
```
