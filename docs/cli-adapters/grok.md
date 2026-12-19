# xAI Grok (`grok agent stdio`) 流式输出适配规范

## 1. 接入链路与协议特征

- **启动方式**：`grok agent stdio`（本机 `grok` CLI 原生内置的 Rust ACP 服务端，零外部桥接器依赖）
- **双轨流式架构**：
  Grok 的流式输出采用 **「标准 ACP `session/update` 主流」+「`x.ai/*`（及 `_x.ai/*`）厂商扩展通知旁路流」** 双轨并行机制：
  1. 核心对话文本、思考过程、工具调用、计划清单与上下文用量均走标准 ACP v1 `session/update`。
  2. 更细粒度的运行态信号（如自动压缩进度、重试状态、Diff 审查快照、Hook 批注、子代理进度、工具参数流式碎片、模型自动切换）通过 `x.ai/session_notification` 与 `_x.ai/session/update` 推送。
- **全双工乱序与事件时序特征**：
  - `grok agent stdio` 甚至会在回复 `initialize` 握手响应（`id: 1`）**之前**率先推送 `_x.ai/settings/update`、`_x.ai/announcements/update` 等全局通知，传输层必须保持全双工无阻塞分发。
  - 绝大多数会话级流式事件在 `_meta` 中均携带单调递增的 `_meta.eventId`（格式为 `<session-id>-<counter>`）与毫秒级时间戳 `_meta.agentTimestampMs`，主对话区可据此做严格幂等去重与乱序重排。

---

## 2. 标准 ACP `session/update` 流式事件表

Grok 内置的 `xai-grok-pager` ACP 跟踪器原生发射以下标准 ACP v1 `sessionUpdate` 变体：

| `sessionUpdate` 值 | 触发时机 | 核心字段载荷 | 主对话区处理方式 |
| :--- | :--- | :--- | :--- |
| `agent_message_chunk` | 助手流式输出正文块 | `messageId?`、`content: ContentBlock`、`_meta: { eventId, agentTimestampMs }` | 实时追加渲染至当前助手 Markdown 正文区 |
| `agent_thought_chunk` | 助手流式输出内部推理 | `messageId?`、`content: { type: "text", text }`、`_meta` | 实时追加至折叠「思考过程」组件 |
| `user_message_chunk` | 历史加载或跨连接用户消息回显 | `messageId?`、`content: ContentBlock` | 回放或外部连接注入时渲染为用户消息气泡 |
| `tool_call` | 新工具调用启动 | `toolCallId`、`title`、`kind`、`status`、`locations?`、`rawInput?`、`content?` | 创建工具轨迹行或编辑/命令执行卡片 |
| `tool_call_update` | 工具执行进展、输出刷新或终态完成 | `toolCallId`、`status`、`title?`、`content?`、`rawOutput?` | 按 `toolCallId` 原地刷新工具状态与输出内容 |
| `plan` | Agent 创建或更新执行计划 | `entries: [{ content, priority, status }]` | 在当前回合渲染/刷新结构化任务计划清单卡 |
| `usage_update` | 上下文窗口占用更新 | `used`（当前上下文已用 Token）、`size`（窗口总容量） | 驱动输入框右下角「上下文占用圆环」 |
| `session_info_update` | 会话标题或元数据更新 | `title?`、`updatedAt?` | 更新左栏会话树标题 |
| `available_commands_update` | 斜杠指令/工作流列表刷新 | `availableCommands` | 更新输入框 `/` 斜杠指令候选菜单 |
| `current_mode_update` | 模式切换（如 Agent / Plan / Ask / Auto） | `currentModeId` | 同步输入框底栏当前模式状态 |
| `config_option_update` | `model` 或 `reasoning_effort`（`minimal/low/medium/high/xhigh`）变更 | `configOptions` | 同步输入框底栏模型选择器与二级思考强度菜单 |

---

## 3. Grok 专属旁路流通知（`x.ai/*` & `_x.ai/*`）分级处理规范

除标准 `session/update` 外，`grok agent stdio` 会向客户端推送多种厂商扩展通知。Sololab 协议层不应一刀切丢弃，而应按**对主对话区的价值**分为「建议消费增强显示」与「静默忽略」两类：

### 3.1 建议消费并映射到主对话区的 `x.ai/session_notification` 载荷

`x.ai/session_notification`（以及持久化流中的 `_x.ai/session/update`）承载了丰富的会话运行态子事件，主对话区可选取以下高价值变体提升可观测性：

| 子事件类型 | 核心字段 | 主对话区 UI 呈现建议 |
| :--- | :--- | :--- |
| **`auto_compact_started` / `auto_compact_completed` / `auto_compact_failed` / `auto_compact_cancelled`** | `percentage`、`tokens_before`、`tokens_after`、`elapsed_ms`、`summary_preview` | 压缩进行中显示轻量加载分隔条 `正在自动压缩上下文…`；完成后更新为 `⎯⎯ 上下文已压缩（tokens_before → tokens_after）⎯⎯`，悬停或展开可查看 `summary_preview` |
| **`retry_state` / `auto_recovery_started` / `auto_recovery_exhausted` / `backend_responsive`** | `attempt`、`max_retries`、`responsive` | 网络抖动或限流重试期间在对话流底部显示临时琥珀色重试提示条，恢复响应后自动隐藏 |
| **`diff_review`** | 文件变更汇总快照 | 辅助校验或聚合当前回合的多文件变更摘要，在消息流中按轮次审阅文件差异 |
| **`hook_annotation`** | `event_name`、`hook_execution` | 当用户配置了本地 Hook 时，在对应消息或工具卡旁渲染低调的 Hook 执行标记（若 Hook 阻断了执行则高亮原因） |
| **`subagent_progress` / `subagent_finished`** | `agentAddress`、`turn_count`、`context_usage_pct`、`tools_used`、`error_count` | 在子代理工具卡片上实时跳动显示「已执行 N 轮 · 调用 M 次工具 · 上下文占用 X%」，比单纯转圈更具掌控感 |
| **`task_backgrounded` / `task_snapshot` / `task_completed`** | `monitor_description`、`background_reason`、`tasks`、`will_wake` | 当长耗时命令转入后台运行时，在工具卡标注 `已转入后台运行`，并在后台完成唤醒时衔接后续流式输出 |
| **`tool_call_delta_chunk`** | `tool_index`、`arguments_delta` | 工具参数生成阶段的高频增量（默认可不渲染原始 JSON 碎片，仅用于展示“正在生成编辑参数…”微状态） |
| **`model_auto_switched` / `model_changed`** | `served_model`、`context_window_selection` | 在对话流插入单行轻量系统提示（如模型因容量或策略自动路由切换），并同步刷新底栏模型标签 |
| **`notice` / `login_refused`** | `remedy`、提示消息 | `notice` 渲染为轻量提示条；`login_refused`（如 SuperGrok 令牌失效需重新登录）渲染带操作引导的鉴权异常横幅 |
| **`compaction_checkpoint` / `rewind_marker`** | `target_prompt_index`、`created_at` | 记录时间线回滚锚点（后续若支持按轮回滚可关联到对应用户消息气泡） |
| **`goal_updated` / `workflow_*`** | `objective`、`phases`、`current_phase`、`completed_deliverables` / `total_deliverables` | 若用户触发了 Grok 长程 Goal 或多阶段 Workflow，可在计划卡区域展示阶段进度条 |

### 3.2 必须静默忽略的后台/IDE 专属通知（严禁渲染进主对话区）

以下通知属于 Grok 为自家编辑器/守护进程设计的后台同步信号，主对话区应**静默丢弃**：

- `x.ai/fs/index`、`x.ai/fs/index/delta`、`x.ai/fs_notify`（全量/增量工作区文件树索引流，体量大且高频）
- `x.ai/search/fuzzy/status`、`x.ai/search/content/status`（编辑器文件选择器搜索推送）
- `x.ai/git/worktree/status`（后台 Worktree 状态同步）
- `_x.ai/settings/update`、`_x.ai/announcements/update`、`_x.ai/mcp_initialized`、`x.ai/mcp/init_progress`
- `memory_flush_*`、`memory_dream_*`、`relay_sync_status`（后台记忆整理与遥测同步状态）

---

## 4. 权限审批、沙盒与回合收束细节

1. **流中权限审批（`session/request_permission`）**：
   - 在非 `yoloMode` 下，涉及文件写入或受限命令执行时会发送标准 ACP `session/request_permission`，主对话区内联审批卡片直接渲染其 `options`（如 `allow_once` / `allow-always-command` / `reject_once`）。
   - 注意：在启用沙盒时，Grok 不会自动回滚已落盘变更，若用户希望撤销已完成的文件编辑，需由主对话区本地 `WorkspaceFsGuard` 快照回滚或让 Agent 执行撤销。
2. **回合结束信号**：
   - 标准路径以 `session/prompt` 的 JSON-RPC Response（含 `stopReason`）作为回合收束标志；旁路还可能伴随 `x.ai/session/prompt_complete`（含 `turnStartMs` 等耗时统计）及单轮 `modelUsage`（`inputTokens`、`outputTokens`、`reasoningTokens`、`cacheCreationTokens`、`apiDurationMs`、`costUsdTicks`）。
