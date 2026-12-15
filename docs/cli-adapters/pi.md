# Pi Agent (`pi-acp`) 流式输出适配规范

## 1. 接入链路与协议基线

- **启动方式**：通过 `pi-acp` 桥接器启动；桥接器为每个打开的 ACP 会话独立拉起并常驻一个 `pi --mode rpc` 子进程，在 `stdio` ACP JSON-RPC 2.0 与 Pi RPC 事件流之间做双向翻译。
- **执行委托边界**：
  - `pi-acp`（基于 `v0.0.36` 源码核查）**不使用**客户端委托的 `fs/*` 与 `terminal/*` RPC 回调；文件读写与 `bash` 命令均由底层 `pi` 进程在本地直接执行，并通过 `session/update` 将执行过程、终端输出增量与文件变更 Diff 流式回传给客户端。
- **自适应流式缓冲机制**：
  - `pi-acp` 内置了动态背压合并缓冲（`deltaFlushMinMs = 100ms` ~ `deltaFlushMaxMs = 250ms`，单块上限 `16KB`）：首个 delta 零延迟直发，高并发后续 delta 按客户端消费延迟自动合并，既保证首字响应极快，又避免高频小包卡死前端渲染。

---

## 2. Pi RPC → ACP `session/update` 流式事件映射总表

| Pi RPC 源事件 / 触发点 | 转换后的 ACP `sessionUpdate` | 核心载荷与行为说明 |
| :--- | :--- | :--- |
| 会话启动公告（`announce`） | `agent_message_chunk` | 当用户未在 Pi 配置中开启 `quietStartup: true` 时，`session/new` 后会推送一段包含 Pi 版本、已加载 Skills、Prompt 模板与扩展列表的“启动信息块”（同时在 `NewSessionResult._meta.piAcp.startupInfo` 中提供副本，主对话区可据此识别并折叠为轻量系统欢迎卡） |
| `message_update` (`thinking_delta`) | `agent_thought_chunk` | **支持独立思考流**（注：旧版 README 曾误写不支持，但 `v0.0.36` 源码已完整实现 `thinking_delta -> agent_thought_chunk`） |
| `message_update` (`text_delta`) | `agent_message_chunk` | 流式推送助手正文；内置 **思考防拆分暂缓器**（默认 `PI_ACP_THINK_HOLD_MS=200ms`，最长 `1000ms`）：若当前消息含思考流，会短暂暂缓最早到达的正文碎片，防止部分模型在正文开头后又补发思考片段导致思考块被劈成两半 |
| `message_update` (`toolcall_start` / `delta` / `end`) | `tool_call` → `tool_call_update` | 模型流式生成工具调用 JSON 参数阶段：首次出现发 `tool_call`（`status: "pending"`），参数未闭合时 `rawInput` 为 `{ partialArgs: "<json片段>" }`，闭合时解析为完整参数对象并计算 `locations` |
| `tool_execution_start` | `tool_call` 或 `tool_call_update` | 工具真正开始执行：`status` 从 `"pending"` 切换为 `"in_progress"`；对 `edit`/`write` 工具会在此刻提前读取磁盘原文件建立内存快照 |
| `tool_execution_update` | `tool_call_update` | 工具流式中间输出：`bash` 工具通过 `_meta.terminal_output` 推送增量；普通非编辑工具通过 `content` 文本块与 `rawOutput` 推送 `partialResult` |
| `tool_execution_end` | `tool_call_update` | `status: "completed" \| "failed"`；`bash` 推送 `_meta.terminal_exit`；`edit`/`write` 对比磁盘新旧内容推送结构化 `diff` 块 |
| `message_end` (`role === "custom", display === true`) | `agent_message_chunk` | Pi 扩展主动输出的可视消息直推至对话流（`session/load` 重放时自动去重） |
| `extension_ui_request` (`method: "notify"`) | `agent_message_chunk` | 携带 `_meta: { piAcp: { notify: { level: "info \| warning \| error" } } }` |
| `extension_error` | `agent_message_chunk` | 扩展或 Skill 加载报错，携带 `_meta: { piAcp: { notify: { level: "error" } } }` |
| `auto_retry_start` / `auto_retry_end(success: true)` | `agent_message_chunk` | 模型调用触发自动重试及恢复时推送提示文本（如 `Retry finished, resuming.`） |
| `auto_compaction_start` / `auto_compaction_end` | `agent_message_chunk` | 上下文逼近上限触发自动压缩时推送状态文本（`Context nearing limit, running automatic compaction...` → `Automatic compaction finished...`） |
| `message_end` / `session/new` / `load` / 切模型后 | `usage_update` | 调用 `get_session_stats` 获取真实上下文窗口占用 `{ used, size, cost?: { amount, currency: "USD" } }`（当累计费用 `> 0` 时附带美元成本） |
| `session_info_changed` / 首轮自动命名 / 队列状态变更 | `session_info_update` | 更新会话 `title`，或通过 `_meta.piAcp: { queueDepth, running }` 汇报客户端排队深度与运行态 |

---

## 3. 工具调用（`ToolCall`）分类、终端流与文件 Diff 机制

### 3.1 `kind` 映射规则（`toToolKind`）
`pi-acp` 将 Pi 的工具名称映射为如下 ACP `ToolKind`：
- `"read"` → `kind: "read"`（若参数带 `offset`，自动映射为 `locations: [{ path: "<绝对路径>", line: offset }]`）
- `"edit"` / `"write"` → `kind: "edit"`
- `"bash"` → `kind: "execute"`
- 其他内置工具或 Pi 扩展自定义工具 → `kind: "other"`

### 3.2 `bash` 工具的实时终端流协议
与其他普通工具不同，`pi-acp` 为 `bash` 工具构造了与 Zed / `codex-acp` 一致的**虚拟终端流协议**：

1. **启动帧（`tool_call` 或首次 `tool_call_update`）**：
   - `kind: "execute"`
   - `title`: 提取出的实际 Shell 命令字符串（兜底为 `"bash"`）
   - `content`: `[{ "type": "terminal", "terminalId": "<toolCallId>" }]`
   - `_meta`: `{ "terminal_info": { "terminal_id": "<toolCallId>", "cwd": "<会话工作目录>" } }`
2. **执行中增量帧（`tool_call_update`, `status: "in_progress"`）**：
   - `pi-acp` 自动对比前后快照提取新增前缀差值 `delta`，仅发送新增文本：
   - `_meta`: `{ "terminal_output": { "terminal_id": "<toolCallId>", "data": "<新增输出片段>" } }`
3. **结束帧（`tool_call_update`, `status: "completed" | "failed"`）**：
   - `_meta`:
     ```json
     {
       "terminal_output": { "terminal_id": "<toolCallId>", "data": "<尾部剩余输出>" },
       "terminal_exit": { "terminal_id": "<toolCallId>", "exit_code": 0, "signal": null }
     }
     ```

> **主对话区复用收益**：因为 `pi-acp` 与 `codex-acp` 采用了几乎完全一致的 `content: [{ type: "terminal" }]` + `_meta.terminal_{info,output,exit}` 结构，Sololab 主对话区的**命令终端卡片组件只需一套解析器即可同时兼容 Codex 与 Pi**！

### 3.3 `edit` 与 `write` 的结构化文件 Diff 与行号推断
1. **精确行号反推**：在 `tool_execution_start` 阶段，针对 `edit` 工具，`pi-acp` 会在原文件快照中搜索唯一的 `oldText` 匹配位置，计算出 1-based 行号并填入 `locations: [{ path: "<绝对路径>", line }]`，方便主对话区点击直接跳转到对应代码行。
2. **抑制中间文本噪音**：在 `tool_execution_update` 期间，`edit`/`write` 工具不推送未完成的原始文本输出。
3. **完成帧结构化 Diff**：在 `tool_execution_end` 且未报错时，读取落盘后的新文件内容，推送标准 ACP `diff` 块：
   ```json
   {
     "sessionUpdate": "tool_call_update",
     "toolCallId": "...",
     "status": "completed",
     "content": [
       {
         "type": "diff",
         "path": "src/app.ts",
         "oldText": "<修改前全文，新建文件时为 null>",
         "newText": "<修改后全文>"
       }
     ]
   }
   ```

---

## 4. Pi 特有流式交互与主对话区净化建议

### 4.1 扩展弹窗借道 `session/request_permission`
Pi 本身在默认运行态下不强制每次文件读写走权限审批，但当用户安装的 **Pi 扩展** 调用 `ctx.ui.select`（单选列表）或 `ctx.ui.confirm`（是/否确认）时，`pi-acp` 会将其包装为标准 ACP `session/request_permission` 请求下发给客户端：
- 在等待用户点击期间，`pi-acp` 会将已启动但尚未产生输出的工具调用临时回退为 `status: "pending"`，待用户批准后再恢复为 `in_progress`。
- `optionId` 为 `"yes"` / `"no"` 或 `"choice-0"`、`"choice-1"` 等动态选项，主对话区的 `PermissionApprovalCard` 只要按服务端下发的 `options` 数组动态渲染按钮即可天然兼容！

### 4.2 主对话区对 `pi-acp` 文本块的三项净化规则
由于 `pi-acp` 会把若干系统状态事件也通过 `agent_message_chunk` 发送，主对话区针对 Pi 会话建议做如下精细化识别，避免系统提示混入 AI 回答正文：

1. **启动欢迎块折叠**：若首条 `agent_message_chunk` 文本与 `NewSessionResult._meta.piAcp.startupInfo` 一致，将其折叠渲染为顶部单行胶囊 `Pi 环境已就绪（已加载 Skills & 扩展）›`，而非占满半屏的纯文本消息。
2. **通知元数据分流**：当 `agent_message_chunk` 携带 `_meta.piAcp.notify`（`level: "info" | "warning" | "error"`）时，独立渲染为对应色阶的内联通知条（Callout Banner）。
3. **排队与自动压缩提示识别**：对形如 `"Context nearing limit, running automatic compaction..."`、`"Automatic compaction finished..."`、`"Starting queued message. (N remaining)"` 的独立单块状态消息，可渲染为轻量系统状态分隔行。
