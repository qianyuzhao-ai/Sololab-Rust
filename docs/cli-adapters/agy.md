# Antigravity (`agy`) 流式输出适配规范

面向桌面端交互设计，请先看 [agy 对话消息流与交互原型清单](agy-message-flow.md)，其中区分了协议能力、当前接入情况和原型建议。

## 1. 接入链路与协议基线

- **启动方式**：`agy acp`（原生内置 `Antigravity ACP Server`，Go 实现，零外部桥接器依赖）
- **通信协议**：ACP v1（JSON-RPC 2.0 over `stdio`，支持标准 NDJSON 按行帧及 `Content-Length` 头兼容）
- **客户端能力协商关键点**：
  - 客户端在 `initialize` 中声明 `clientCapabilities`（如 `fs`、`terminal`、`elicitation.form`、`_meta.antigravity`）后，`agy acp` 会在响应的 `agentCapabilities._meta.antigravity` 中通告 `autoReview` 等扩展能力。
  - **严格时序保证**：`agy acp` 保证同一轮 `session/prompt` 的所有 `session/update` 通知均在 `PromptResponse` 返回**之前**完整刷出；若回合内启动了非守护态（non-daemon）后台任务或子代理，该轮 `session/prompt` 会保持开启，跨后台唤醒继续推送流式消息、工具调用与权限审批，直至后台工作全部收束并合并上报 Token 用量（守护态进程如 Dev Server 则允许当前回合立即结束，后续唤醒会实时直推客户端）。

### 完全访问

在输入框右侧的权限菜单选择「完全访问」后，Sololab 使用 `agy acp --dangerously-skip-permissions`。此参数会关闭内置沙箱并自动批准工具请求，仅适合可信的隔离环境。参见 [官方 ACP 权限说明](https://antigravity.google/docs/ide/extensions/acp/)。

`sololab-agy-full-access` 是 Sololab 的本地模式标识。进入或退出该模式时，宿主以原会话 ID 调用 `session/load`，恢复模型并在退出时设置目标原生模式。新进程就绪后才替换原进程。切换失败时原权限继续生效。只读预览始终不启用完全访问；新会话与从历史/自动同步重新加载的活跃会话会沿用已保存的权限选择。

---

## 2. `session/update` 流式事件全集

通过对 `agy` 内置 `jetski/cli/acp/messages` 与 `stepview` 模块的符号级核查，`agy acp` 在流式对话期间严格遵循标准 ACP v1 `sessionUpdate` 判别联合类型，**不会**下发非标顶层 JSON-RPC 通知名。具体 `sessionUpdate` 类型如下：

| `sessionUpdate` 值 | 触发时机 | 核心字段载荷 | 主对话区处理方式 |
| :--- | :--- | :--- | :--- |
| `agent_message_chunk` | 模型流式生成回复正文或多模态内容块 | `messageId`（按步骤键生成的稳定 ID）、`content: ContentBlock` | 按 `messageId` 归并渲染 Markdown 正文或媒体块；支持基于该 `messageId` 发起按轮分支（`session/fork`） |
| `agent_thought_chunk` | 模型流式输出内部推理/思考过程 | `messageId`、`content: { type: "text", text }` | 归并渲染至当前步骤的折叠「思考过程」块 |
| `user_message_chunk` | `session/load` 历史回放或多端同步用户输入 | `messageId?`、`content: ContentBlock` | 渲染为用户消息气泡（本端主动发送的当前轮不重复渲染） |
| `tool_call` | 新工具调用启动（含内置工具、MCP 工具、子代理步骤） | `toolCallId`、`title`、`kind`、`status`、`locations?`、`rawInput?`、`content?`、`_meta.antigravity.autoReview?` | 创建工具轨迹行或文件 Diff / 命令卡片 |
| `tool_call_update` | 工具执行状态变更、输出返回或中断关闭 | `toolCallId`、`status`（`in_progress \| completed \| failed`）、`locations?`、`content?`、`rawOutput?` | 按 `toolCallId` 原地更新工具卡片状态、输出内容或错误信息 |
| `usage_update` | 会话创建/重载后、每次模型调用完成后、切换模型或思考强度后 | `used`（已用上下文 Token）、`size`（模型上下文窗口上限）、`_meta.antigravity.turnUsage?` | 更新输入框右下角「上下文占用圆环」及悬浮单轮 Token 明细 |
| `session_info_update` | 会话标题或会话元信息变更 | `title?`、`updatedAt?` | 更新左栏会话列表标题，不在主对话区插入气泡 |
| `available_commands_update` | 会话可用斜杠指令与当前 Agent 专属 Skill 列表就绪或变更 | `availableCommands: [{ name, description, input? }]` | 更新输入框 `/` 指令菜单数据源 |
| `current_mode_update` | 审批/运行模式切换（`default` / `accept-edits` / `plan` / `auto`） | `currentModeId` | 同步输入框底栏审批模式胶囊 |
| `config_option_update` | 模型或思考强度选项状态更新 | `configOptions` | 同步输入框底栏模型与二级思考强度菜单 |

> **注意**：`agy acp` **不发送** `sessionUpdate: "plan"` 事件（内部无 `PlanSessionUpdate` 序列化器）。其在 `plan` 模式下的方案文档或步骤进展通过 `tool_call` 与 `agent_message_chunk` Markdown 流式呈现。

---

## 3. 内容块（`ContentBlock`）与工具交付载荷详解

### 3.1 全量多模态 `ContentBlock` 支持
`agy acp` 实现了 ACP v1 全部 5 种 `ContentBlock`，均可能出现在 `agent_message_chunk`、`user_message_chunk` 或 `ToolCallContent(type: "content")` 中：

1. **`text`**：`{ "type": "text", "text": "..." }`
   - 注意：`agy acp` 保留正文中的 `conversation://<uuid>` 链接原样下发（终端模式才会缩写为 8 位短 ID），客户端主对话区可将其渲染为会话引用标签。
2. **`image`**：`{ "type": "image", "data": "<base64>", "mimeType": "image/png", "uri"?: "..." }`
3. **`audio`**：`{ "type": "audio", "data": "<base64>", "mimeType": "audio/..." }`
4. **`resource_link`**：`{ "type": "resource_link", "uri": "file:///...", "name": "...", "mimeType"?: "..." }`
5. **`resource`（内嵌资源）**：`{ "type": "resource", "resource": { "uri": "...", "text" | "blob": "...", "mimeType"?: "..." } }`

### 3.2 工具调用语义映射（`stepview` 归一化）
`agy acp` 内部的 `jetski/cli/acp/stepview` 包负责将底层步骤转换为可读的 ACP `ToolCall`：

- **`kind` 分类**：覆盖标准 `read`（查看文件/列目录）、`search`（Grep/代码检索）、`edit`（`edit_file` / 写文件）、`execute`（运行终端命令 / `call_mcp_tool`）、`fetch`、`think`、`other`。
- **`title` 语义化标题**：自动生成人类可读标题（如查看目录、读取文件片段、编辑相关文件、调用指定 MCP 工具）。
- **`locations` 代码定位**：`[{ "path": "/abs/or/rel/path", "line": 42 }]`，所有相对路径均相对于会话 `cwd` 解析。
- **`content`（`ToolCallContent[]`）**：`agy acp` 使用以下两种标准变体：
  1. **结构化文件 Diff（`type: "diff"`）**：
     ```json
     {
       "type": "diff",
       "path": "src/main.rs",
       "oldText": "fn old() {}\n",
       "newText": "fn new() {}\n"
     }
     ```
     当内置 `edit_file` 单次原子应用多处不重叠修改时，会在同一个工具调用或权限请求中附带**多个 `diff` 块**（每个编辑 Hunk 对应一个 `diff` 条目），主对话区应支持遍历渲染同一 `toolCallId` 下的多段 Hunk Diff。
  2. **通用内容块（`type: "content"`）**：
     ```json
     {
       "type": "content",
       "content": { "type": "text", "text": "..." }
     }
     ```
     文件读取结果、MCP 工具成功输出（已剔除内部时间戳头）以及失败工具的错误说明文本（即使无 stdout 或 diff 也会保底写入错误文本）均通过此结构返回。

---

## 4. `agy` 专属扩展字段（`_meta.antigravity`）

### 4.1 自动安全审查元数据：`autoReview`
[官方执行模式说明](https://antigravity.google/docs/cli/modes/)将沙盒内执行和沙盒外安全评估分开。1.6.1 实测中，普通命令、文件编辑和一次成功的沙盒外 node 测试均未返回审查元数据。不能从成功状态推断审查结论。

本地回环地址在沙盒内连接失败。通过 `run_command` 正常申请沙盒外运行后，`tool_call_update` 的 pending 帧和 `session/request_permission` 的请求参数都带有以下元数据。

```json
{
  "_meta": {
    "antigravity": {
      "autoReview": {
        "decision": "escalated",
        "mode": "auto",
        "trigger": { "type": "default_fallback" }
      }
    }
  }
}
```

- `escalated` 表示转人工确认。默认回退没有提供具体风险原因。沙盒外请求由 `rawInput.BypassSandbox` 单独标明。
- 宿主兼容旧的布尔 approved 和字符串 trigger。前端保留 pending 时的审查信息，后续的运行、完成帧可不再携带该字段。未识别的 decision 不作为批准依据。
- 普通命令的同类授权记忆不复用于转人工请求或 MCP 调用。MCP 的工具执行审批和工具内部的表单是两次独立交互。

### MCP 服务主动提问

使用同一 stdio 服务分别连接独立 ACP 客户端和 SoloLab。agy 在 MCP 初始化中声明了 form 和 url 能力，但 1.6.1 在 default 模式允许一次工具执行后以及 auto 模式下，均直接向 MCP 服务回复 cancel。没有向 ACP 客户端发出对应的 elicitation/create。内置 ask_question 的表单可以正常提交。详情见[对照实验](timeline.md#mcp-主动提问对照)。

### 4.2 单轮 Token 消耗明细：`turnUsage`
在 `usage_update` 通知中，除顶层标准字段 `used` 与 `size` 外，`agy acp` 还会在 `_meta.antigravity.turnUsage` 中附带本轮推理的精细 Token 构成：

```json
{
  "sessionUpdate": "usage_update",
  "used": 38420,
  "size": 1048576,
  "_meta": {
    "antigravity": {
      "turnUsage": {
        "inputTokens": 12400,
        "outputTokens": 860,
        "thoughtTokens": 420,
        "cachedReadTokens": 24740
      }
    }
  }
}
```
- **渲染映射**：`used / size` 直接驱动输入框右下角圆环进度；`_meta.antigravity.turnUsage` 驱动圆环悬浮详情面板。

---

## 5. 流中交互与异常边界行为

1. **子代理权限与提问透传**：
   - 当内部子代理（Subagent）或工作流节点触发工具权限请求或向用户提问时，`agy acp` 不会阻塞超时，而是直接向主会话连接发送 `session/request_permission` 或 `elicitation/create`（结构化表单提问），并将用户在主对话区提交的选择路由回对应子代理。
   - 若客户端未在 `initialize` 中声明 `elicitation.form` 能力，`agy acp` 会自动将该提问降级为普通聊天文本输出（`FallbackQuestionFormToChat`）。
2. **静默重试策略**：
   - 模型请求遇到瞬时网络或限流波动自动重试时，`agy acp` **保持静默**（不再向对话流刷 `API error (attempt N)` 噪音），仅当所有重试均失败时才通过 JSON-RPC Error 结束回合，主对话区只需在最终失败时渲染错误横幅。
3. **取消与中断收口（`session/cancel`）**：
   - 用户点击停止按钮触发 `session/cancel` 时，`agy acp` 会将所有尚处于 `in_progress` / `pending` 的工具调用补发终止态更新（避免 UI 卡在旋转加载态），同时终止关联子代理与后台任务，最终使 `session/prompt` 返回 `stopReason: "cancelled"`。
