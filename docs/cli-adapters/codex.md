# OpenAI Codex (`codex-acp`) 流式输出适配规范

> 交互设计参见 [Codex CLI 对话消息流与交互原型清单](codex-message-flow.md)，其中区分了桥接能力与 SoloLab 当前接入范围。

## 1. 接入链路与协议基线

- **启动方式**：通过官方 ACP 桥接包 `@agentclientprotocol/codex-acp`（可执行命令 `codex-acp`）启动；桥接器在内部拉起并托管本机 `codex app-server`，将 Codex 原生事件流实时翻译为 ACP `stdio` JSON-RPC 2.0 消息。
- **双协议栈兼容**：`codex-acp`（基于 `v2.16.0` 源码核查）同时支持 **ACP v1** 与 **ACP v2**。由于 Sololab 核心引擎统一采用 **ACP v1** 握手（`protocolVersion: 1`），本文档以非 JetBrains AIR 的**标准 ACP v1 客户端**协商行为为准，同时标注可通过 `clientCapabilities` 解锁的高级流式特性。
- **建议在 `initialize` 声明的客户端流式能力**：
  - `clientCapabilities._meta.terminal_output_delta: true`（或 `terminal_output: true`）：解锁命令执行的实时增量终端流推送。
  - `clientCapabilities.plan: {}`：解锁 `plan_update` / `plan_removed` 流式计划更新（若不声明，Markdown 计划会降级混入普通 `agent_message_chunk` 正文流）。
  - `clientCapabilities.session.compaction: {}`：解锁标准 `compaction_update` 状态事件。
  - `clientCapabilities.session.notices: {}`：解锁结构化 `notice` 警告/模型路由通知（避免警告文本污染助手回复正文）。

---

## 2. Codex App Server → ACP `session/update` 映射总表

`codex-acp` 的 `CodexEventHandler` 将底层 `codex app-server` 事件按如下规则映射为流式 `session/update`：

| Codex App Server 源事件 | 转换后的 ACP `sessionUpdate` | 核心载荷与行为说明 |
| :--- | :--- | :--- |
| `item/agentMessage/delta` + `item/completed(agentMessage)` | `agent_message_chunk` | 带 `messageId`（等于 Codex `item.id`）；流式自动剥离尾部 `<heartbeat>...</heartbeat>` 自动化心跳块，并将 `:codex-file-citation{path="..."}` 实时转写为标准 Markdown 文件链接 `[path](absPath)` |
| `item/reasoning/summaryTextDelta` / `textDelta` | `agent_thought_chunk` | 带 `messageId`（等于 `itemId`）；若流式期间未收到 delta，则在 `item/completed(reasoning)` 时一次性补发完整摘要 |
| `item/reasoning/summaryPartAdded` | `agent_thought_chunk` | 发送 `"\n\n"` 段落分隔符，使多段推理摘要在折叠思考块内层次分明 |
| `turn/plan/updated` | `plan` 或 `plan_update` / `plan_removed` | 结构化步骤清单：`entries: [{ content, status: "pending \| in_progress \| completed", priority: "medium" }]`；若清空且开启 `planUpdates`，紧随发送 `plan_removed` |
| `item/plan/delta` + `item/completed(plan)` | `plan_update` 或 `agent_message_chunk` | 声明 `clientCapabilities.plan` 时按 `150ms` 节流推送 `{ plan: { type: "markdown", planId, content } }`；未声明则在完成时作为 `agent_message_chunk` 输出 |
| `item/started` / `item/completed`（各类工具项） | `tool_call` → `tool_call_update` | 覆盖 Shell 命令、文件修改、MCP 工具、动态工具、网页搜索、模糊文件检索、看图、生图、Guardian 安全审查、子代理协作（详见第 3 节） |
| `item/commandExecution/outputDelta` | `tool_call_update` | 通过 `_meta.terminal_output_delta`（默认）或 `_meta.terminal_output` 实时追加 stdout/stderr 增量 |
| `item/commandExecution/terminalInteraction` | `tool_call_update` | 当向运行中命令写入 `stdin` 时，向标准客户端推送一行 `\n<stdin>\n` 输出增量 |
| `item/mcpToolCall/progress` | `tool_call_update` | 携带 `_meta.mcp_output_delta: { data: "<trimmed message>" }` |
| `item/started` / `completed(contextCompaction)` 或 `thread/compacted` | `compaction_update`（或降级为 `tool_call` / `notice` / 文本块） | 开启 `session.compaction` 时发送 `{ compactionId, status: "in_progress \| completed \| failed \| cancelled" }`；未开启时降级为 `kind: "think", title: "Compact conversation"` 的工具卡片 |
| `thread/tokenUsage/updated` | `usage_update` | `{ used: last.totalTokens, size: modelContextWindow }`，实时反映当前上下文窗口占用 |
| `thread/name/updated` | `session_info_update` | `{ title }`，自动过滤过期的自动标题回显 |
| `thread/status/changed` / `archived` / `closed` | `session_info_update` | 携带 `_meta.codex: { threadStatus / archived / closed }` |
| `configWarning` / `warning` / `deprecationNotice` / `hook/completed(blocked\|stopped)` | `notice`（或降级为 `agent_message_chunk`） | 开启 `session.notices` 时发送 `{ sessionUpdate: "notice", severity: "warning", title, description? }`；特别是当 Hook 拦截导致回合未运行模型即终止时，明确告知拦截原因 |
| `model/rerouted` | `notice`（或降级为 `agent_thought_chunk`） | 模型发生自动路由切换（`fromModel -> toModel`）时推送 `severity: "info"` 通知 |
| `error` | `session_info_update` 或 `agent_message_chunk` + RPC Error | 若 `willRetry: true`（自动重试中），推送 `_meta.codex.error` 状态并在后续恢复输出时自动清除；若为终态错误，推送可读错误消息并以 JSON-RPC Error 收束本轮 |

---

## 3. 十类工具调用（`ToolCall`）精细结构与主对话区渲染

`codex-acp` 的 `AcpToolCallRenderer` 对 Codex 内部不同类型的执行项做了极细致的分类转换，主对话区可直接依据 `kind`、`content` 与 `_meta` 渲染对应专属卡片：

### 3.1 Shell 命令与智能只读识别（`CommandReporter`）
Codex 会先解析 `commandActions`，区分**「纯文件查阅/搜索命令」**与**「通用终端执行命令」**：

1. **单动作只读/检索命令（无终端框）**：
   - `read`：`kind: "read"`, `title: "Read file '<path>'"`, `locations: [{ path }]`（完成时不重复塞入整份文件内容，保持时间线干净）。
   - `listFiles`：`kind: "read"`, `title: "List files in '<path>'"`, 完成时 `rawOutput` 携带目录列表字符串。
   - `search`：`kind: "search"`, `title: "Search for '<query>' in <path>"`, 完成时 `rawOutput` 携带检索结果。
2. **通用 Shell 命令（带实时终端流）**：
   - **启动帧（`tool_call`）**：
     - `kind: "execute"`
     - `name`: `"exec_command"`（统一执行器启动）或 `"write_stdin"`
     - `title`: 自动剥离 `/bin/zsh -lc '...'` 外壳引号后的纯净命令字符串
     - `rawInput`: `{ command, cwd }`
     - `content`: `[{ "type": "terminal", "terminalId": "<itemId>" }]`
     - `_meta`: `{ "terminal_info": { "terminal_id": "<itemId>", "cwd": "..." } }`
   - **流式输出帧（`tool_call_update`）**：
     - `_meta`: `{ "terminal_output_delta": { "terminal_id": "<itemId>", "data": "<chunk>" } }`
   - **完成帧（`tool_call_update`）**：
     - `status`: `"completed"` 或 `"failed"`
     - `_meta`: `{ "terminal_exit": { "terminal_id": "<itemId>", "exit_code": 0, "signal": null } }`（若此前未曾流式推送过输出，完成帧会一次性补齐 `aggregatedOutput`）。

### 3.2 文件增删改 Patch（`FileChangeReporter`）
- **启动帧（`tool_call`）**：
  - `kind: "edit"`, `title: "Editing files"`, `locations: [{ path }, ...]`
  - `content`: 将每个文件的变更拆解为一个或多个标准 ACP `diff` 块：
    - **新增文件（`add`）**：`{ type: "diff", path, oldText: null, newText: "<全文>", _meta: { kind: "add" } }`
    - **删除文件（`delete`）**：`{ type: "diff", path, oldText: "<原全文>", newText: "", _meta: { kind: "delete" } }`
    - **修改/移动文件（`update`）**：解析 Unified Diff Patch，**每个 Hunk 生成一个独立的 `diff` 块** `{ type: "diff", path: targetPath, oldText, newText, _meta: { kind: "update" } }`（单文件超大超过上限时跳过 `diff` 块，仅保留 `locations` 路径提示）。
- **完成帧（`tool_call_update`）**：更新 `status: "completed" | "failed"`。

### 3.3 模糊文件搜索（`FuzzySearchReporter`）
- `toolCallId`: `"fuzzyFileSearch.<sessionId>"`
- `kind: "search"`, `title: "Search for '<query>'"`
- 流式更新匹配到的文件路径列表 `locations: [{ path }, ...]`，结束时置为 `completed`。

### 3.4 网页检索与浏览（`WebSearchReporter`）
- `kind: "search"`
- `title` 按动作细分：
  - 搜索：`Web search: <query>`
  - 打开网页：`Open page: <url>`
  - 页内查找：`Find in page for '<pattern>' in <url>`
- `rawInput`: `{ type, id, query, action }`

### 3.5 MCP 工具调用（`McpToolReporter`）
- `kind: "execute"`, `title: "<server>: <tool>"`
- `_meta`: `{ "is_mcp_tool_call": true }`
- 执行中收到进度通知时推送 `_meta.mcp_output_delta: { data }`；完成时 `rawOutput: { result, error }`。

#### MCP 服务主动提问

本机 codex-acp 2.16.1 的完全访问模式（`agent-full-access`）映射到 `approvalPolicy=never`，实测 MCP 服务直接收到 decline。工作区读写和自动审核均使用 on-request，能转发含字段的 form 请求。正式宿主已验证选项能回传。无需修改全局配置，保留用户选择的权限模式。表单即使关联了 toolCallId，也要保留对应 MCP 调用及其结果。详见[对照实验](timeline.md#mcp-主动提问对照)。

### 3.6 动态函数工具（`DynamicToolReporter`）
- `kind: "execute"`, `name: "<namespace><tool>"`, `title: "<tool>"`
- `content` 支持多模态结果转换：文本转为 `text`，图片/音频 URL 转为 `resource_link`。

### 3.7 图像查看与图像生成（`ImageViewReporter` / `ImageGenerationReporter`）
- **查看本地图片（`view_image`）**：单帧直出 `status: "completed"`, `kind: "read"`, `title: "View Image <path>"`, `locations: [{ path }]`, `content` 含 `resource_link`。
- **生成图像（`Image generation`）**：
  - 启动：`kind: "other"`, `title: "Image generation"`, `status: "in_progress"`。
  - 完成：`content` 包含修订提示词文本（`Revised prompt: ...`）以及内联 Base64 PNG 块 `{ type: "content", content: { type: "image", data: "<base64>", mimeType: "image/png", uri?: savedPath } }`，主对话区可直接渲染生成图片！

### 3.8 自动安全审查（`GuardianReporter`）
当 Codex 启用了自动审批安全评估（`autoApprovalReview`）时，会生成一张独立的 `think` 类工具卡片：
- `toolCallId`: `"guardian_assessment:<reviewId>"`
- `kind: "think"`, `title: "Guardian Review"`
- `status`: 评估中 `in_progress` → 通过 `completed` / 拒绝或超时 `failed`
- `content` 为结构化多行文本摘要（`Status` / `Action` / `Risk` / `Authorization` / `Rationale`），主对话区可将其渲染为紧凑的安全护栏审查徽章行。

### 3.9 子代理协作（`CollabAgentReporter` / 原生子会话）
- **默认模式（未协商 `clientCapabilities.subagents`）**：降级为普通 `tool_call`（`kind: "other"`, `title: "spawnAgent" | "Start subagent <name>"` 等），内聚在当前主对话流中。
- **原生子会话模式（协商 `clientCapabilities.subagents: {}`）**：通过 `subagent_update` 宣告独立子会话 `sessionId`，委派指令以 `session_message` 推送，子代理自身的思考、正文与工具调用均携带子会话 `sessionId` 流式推送。主对话区可按 `sessionId` 将子代理流挂载到父会话对应的子代理折叠卡片内。

---

## 4. 回合收束帧（`PromptResponse`）与单轮精确账单

与其他仅通过 `usage_update` 汇报窗口水位的适配器不同，`codex-acp` 在 `session/prompt` 结束返回的 `PromptResponse` 中还会利用 `PromptTokenUsage` 差值计算出**本轮精确 Token 消耗账单**：

```json
{
  "stopReason": "end_turn",
  "usage": {
    "totalTokens": 18450,
    "inputTokens": 3120,
    "cachedReadTokens": 14200,
    "cachedWriteTokens": 0,
    "outputTokens": 790,
    "thoughtTokens": 340
  }
}
```

- **主对话区与底栏配合**：
  - 流式过程中由 `usage_update`（`used` / `size`）实时刷新右下角上下文占用圆环。
  - 回合结束时由 `PromptResponse.usage` 记录该轮对话气泡的精确缓存命中率（`cachedReadTokens`）与推理开销（`thoughtTokens`）。
