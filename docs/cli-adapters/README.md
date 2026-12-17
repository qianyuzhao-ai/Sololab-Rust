# 四大 Coding CLI 流式输出调研与主对话区渲染规范

## 本地历史与续聊

启动时并行读取可用 CLI 的模型、模式和会话索引。索引齐全后，按更新时间预读最近 5 条未归档会话，同时最多运行 2 个回放进程。若 4 秒后仍有索引未返回，先从已返回的索引中选择。启动画面最多等待 12 秒，剩余任务继续在后台执行。

预读只保留内存快照。Codex 直接调用 `_session/read`，其他适配器使用 `session/load`。预读进程拒绝宿主回调，回放结束即退出。打开会话时先显示快照，后台恢复可续聊的连接，成功后用最新回放整体替换快照。

- 四个内置 CLI 各自处理 `session/list`，按 `nextCursor` 分页。以提供方和原生 `sessionId` 去重。工作区通过 `cwd` 匹配，未添加的目录仍用原路径加载。单个 CLI 同步失败时保留其上次成功的内存列表。
- 打开已有会话时，使用原生 ID 和原始工作目录调用 `session/load`。将返回前的 `session/update` 按顺序一次性交付界面，避免历史事件挤占实时广播队列。恢复后直接向同一进程发送 `session/prompt`。仅新对话和模型预览使用 `session/new`。
- Codex 报告 `thread_active_writer` 时尝试 `codex-acp` 的 `_session/read` 只读扩展。只读进程在回放后退出，重新连接成功前禁用发送。原目录失效或加载失败时保留原 ID，禁止自动新建或切换目录。
- `workbench-state.json` 只持久化工作区、自定义 Agent 和主题。旧版 `sessions` 字段在读取时忽略，下次保存偏好或工作区时随快照更新移除。CLI 未保存的历史无法从该旧索引恢复。
- 可按需运行 `cargo test -p sololab-env --test cli_history -- --ignored --nocapture` 验证本机已配置的适配器。每个可用 CLI 会尝试加载一条工作目录有效的会话，测试不发送新消息。


> **当前文档范围**：仅聚焦单轮及跨轮对话期间的**流式输出内容（Streaming Output）**与**主对话区（Main Stage）**的 UI 呈现映射，暂不涉及认证登录、进程安装与非流式配置管理。

---

## 1. 核心结论概览

在 **ACP v1（Agent Client Protocol, JSON-RPC 2.0 over `stdio`）** 协议下，四家 CLI（`agy`、`codex-acp`、`grok`、`pi-acp`）的流式输出以服务端单向推送的 `session/update` 通知为主干，辅以流中穿插的交互回调请求（如权限审批 `session/request_permission`、结构化提问 `elicitation/create`）以及厂商命名空间扩展（`_meta.*` 或 `x.ai/*`）。

整体来看，四家 CLI 的流式输出可归纳为 **7 大核心内容域**：

1. **助手正文流（Markdown / 代码 / 多模态块）**：`agent_message_chunk`
2. **思考与推理流（Reasoning / Thinking）**：`agent_thought_chunk`
3. **工具调用生命周期流（读文件 / 搜索 / 编辑 / 终端命令 / 网页检索 / MCP / 子代理）**：`tool_call` → `tool_call_update`
4. **内联交付载荷（结构化文件 Diff / 实时命令终端流 / 图片产物）**：嵌套在 `ToolCallContent` 与 `_meta.terminal_*` 中
5. **任务计划清单流（Plan / Checklist）**：`plan` / `plan_update` / `plan_removed`
6. **流中阻塞式人机交互（权限审批 / 结构化表单提问）**：`session/request_permission` / `elicitation/create`
7. **上下文压缩、系统通知与用量水位流（Compaction / Notices / Context Usage）**：`compaction_update`、`notice`、`usage_update`、`session_info_update` 及结束帧 `PromptResponse`

---

## 2. 四家 CLI 流式输出能力横向矩阵

> 基于本机实装版本实测与源码/符号级核查：
> - **AGY**：`agy acp`（`Antigravity ACP Server v1.5.31` 原生 Go 实现）
> - **Codex**：`@agentclientprotocol/codex-acp v2.16.0`（桥接 `codex app-server`）
> - **Grok**：`grok agent stdio`（原生 Rust 实现 + `x.ai/*` 扩展流）
> - **Pi**：`pi-acp v0.0.36`（桥接 `pi --mode rpc`）

| 流式输出维度 | ACP 协议事件 / 载体 | AGY (`agy acp`) | Codex (`codex-acp`) | Grok (`grok agent stdio`) | Pi (`pi-acp`) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **助手文本流** | `agent_message_chunk` (`text`) | ✅（带 `messageId`） | ✅（自动转换文件引用链接、剥离 `<heartbeat>`） | ✅（带 `_meta.eventId`） | ✅（100~250ms 自适应缓冲合并） |
| **思考推理流** | `agent_thought_chunk` (`text`) | ✅（带 `messageId`） | ✅（支持 `summaryPartAdded` 分段换行） | ✅ | ✅（含 `200ms` 正文暂缓防拆分机制） |
| **用户消息回显流** | `user_message_chunk` | ✅（历史回放 / 多端同步） | ✅（历史回放） | ✅（回放 / 跨端同步） | ✅（仅 `session/load` 回放） |
| **工具调用状态机** | `tool_call` / `tool_call_update` | ✅ | ✅ | ✅（另在扩展流含 `tool_call_delta_chunk`） | ✅（含参数流式 `pending` 阶段） |
| **工具文件定位** | `locations: [{ path, line? }]` | ✅ | ✅（路径级） | ✅ | ✅（自动反推 `edit` 唯一匹配行号） |
| **结构化文件 Diff** | `content: [{ type: "diff", oldText, newText }]` | ✅（支持单次多 Hunk 预览） | ✅（按 Hunk 拆分 `diff` 块，附 `_meta.kind`） | ✅（另含 `x.ai/session_notification` `diff_review`） | ✅（执行前后本地快照生成结构化 Diff） |
| **命令实时终端流** | `content: [{ type: "terminal" }]` + `_meta.terminal_*` | 工具完成后在 `content` 返回输出（或走客户端 `terminal/*` 委托） | ✅（`_meta.terminal_info` / `terminal_output_delta` / `terminal_exit`） | ✅（工具 `content` 更新或 `terminal/*` / `x.ai/terminal/*`） | ✅（`_meta.terminal_info` / `terminal_output` / `terminal_exit`） |
| **图片 / 资源产物块** | `ToolCallContent` 嵌 `image` / `resource_link` | ✅（全量 `ContentBlock` 支持） | ✅（生图 Base64 `image` / 看图 `resource_link`） | ✅ | 仅文本化输出 |
| **结构化任务计划** | `plan` / `plan_update` / `plan_removed` | ❌（通过内部步骤工具或正文 Markdown 输出） | ✅（支持 `entries` 列表与 `markdown` 流式计划） | ✅（`plan` `entries` 列表） | ❌ |
| **自动安全审查标记** | 工具/审批 `_meta` 或独立工具块 | ✅（`_meta.antigravity.autoReview`） | ✅（`Guardian Review` 独立 `think` 工具卡片） | ✅（`hook_annotation` 扩展通知） | ❌ |
| **子代理流（Subagents）** | 工具调用或原生子会话通知 | 聚合在同一 Turn 内（后台唤醒实时续推） | ✅（默认降级为 `tool_call`；协商后推 `subagent_update`） | ✅（`tool_call` + `x.ai/session_notification` `subagent_progress`） | 扩展自发运行直接汇入当前消息流 |
| **上下文压缩状态** | `compaction_update` / 通知 / 文本块 | 静默或通过 `/compact` 正文反馈 | ✅（协商后发 `compaction_update`，否则发 `think` 工具卡或提示文本） | ✅（`x.ai/session_notification`: `auto_compact_started/completed`） | 作为 `agent_message_chunk` 文本提示输出 |
| **运行中警告 / 重试** | `notice` / `_meta` / 扩展通知 | 自动重试静默，仅最终失败报错 | ✅（协商后发 `notice`，否则降级为文本块或 `session_info_update`） | ✅（`x.ai/session_notification`: `retry_state` / `notice`） | 重试开始/恢复均发 `agent_message_chunk` 文本，附 `_meta.piAcp.notify` |
| **流中权限审批** | `session/request_permission` | ✅（含 `edit_file` Hunk Diff 与 `autoReview` 升级原因） | ✅（命令/网络/文件/沙盒扩展权限） | ✅ | ✅（用于承接 Pi 扩展 `select` / `confirm` 弹窗） |
| **流中结构化提问** | `elicitation/create` | ✅（客户端不支持时自动降级为聊天文本提问） | ✅（异步提问表单，回答后 steer 回当前 Turn） | 通过工具 / 权限交互承接 | `input`/`editor` 暂不支持并自动取消 |
| **上下文窗口水位** | `usage_update` (`used`, `size`, `cost?`) | ✅（附 `_meta.antigravity.turnUsage` 单轮明细） | ✅（`last.totalTokens` / `modelContextWindow`） | ✅（`used` / `size`） | ✅（真实 `contextUsage` + 累计 USD `cost`） |
| **会话标题动态生成** | `session_info_update` (`title`) | ✅ | ✅（首轮自动生成或重命名同步） | ✅（`session_info_update` + `session_summary_generated`） | ✅（首条 Prompt 自动提取标题） |
| **回合结束统计帧** | `PromptResponse` (`stopReason`, `usage`) | ✅（`end_turn` / `cancelled` / `max_tokens`） | ✅（含 `input/output/thought/cached` 完整 Token 账单） | ✅ | ✅（`end_turn` / `max_tokens` / `cancelled`） |

---

## 3. Sololab 主对话区（Main Stage）可显示内容与组件映射

结合我们已确定的 **Codex 极简克制风格三栏工作台设计**，主对话区不应把所有底层 JSON 原样堆砌成杂乱卡片，而应按**信息权重**分为 **「主舞台直出层」「紧凑折叠轨迹层」「内联阻断交互层」「状态联动与静默层」** 四层渲染：

### 3.1 主舞台直出层（高优先级阅读区）

| UI 展示单元 | 数据来源 | 交互与视觉呈现规范 |
| :--- | :--- | :--- |
| **1. 助手 Markdown 响应流** | `agent_message_chunk` (`content.type === "text"`) | - 按 `messageId`（无 `messageId` 时按连续文本阶段）拼接流式增量，支持 GFM 表格、语法高亮代码块、KaTeX 公式。<br>- **文件引用点击跳转**：识别 `[path](file:///...)`、`path:line`（如 Codex 自动转换的文件链接），点击在右侧扩展区打开文件或定位。<br>- **通知型文本剥离**：若携带 `_meta.piAcp.notify`（Pi 扩展报错/通知），渲染为轻量内联 Callout 条而非混入助手正文段落。 |
| **2. 多模态内联媒体块** | `agent_message_chunk` 或 `tool_call_update` 中的 `image` / `audio` / `resource_link` | - `image`（Base64 PNG/JPEG，如 Codex 生图产物）：主对话区内联圆角缩略图，支持点击放大预览与保存。<br>- `resource_link` / `resource`：渲染为紧凑文件胶囊（图标 + 文件名 + 行号范围）。 |
| **3. 任务计划清单卡（Plan Card）** | `plan` / `plan_update` (`type: "items"` 或 `"markdown"`) / `plan_removed` | - 当 Codex 或 Grok 推送任务计划时，在当前回合顶部或吸顶位置渲染**可勾选进度的步骤清单卡片**（`pending` 空心圆、`in_progress` 高亮呼吸点、`completed` 绿色对勾）。<br>- 收到 `plan_removed` 时平滑收起移除。 |

### 3.2 紧凑折叠轨迹层（低视觉噪音执行流）

连续的思考与工具调用默认以**紧凑单行时间线（Compact Step Row）**呈现，避免刷屏打断阅读；用户点击单行可按需展开详情：

| UI 展示单元 | 数据来源 | 交互与视觉呈现规范 |
| :--- | :--- | :--- |
| **4. 思考过程折叠块（Thought Block）** | `agent_thought_chunk` | - 流式进行中显示单行微光状态：`思考中…`（附实时滚动的最后一行摘要或耗时计时）。<br>- 思考结束后自动收起为 `已思考 N 秒 ›`，点击可展开完整推理 Markdown（保留 Codex `summaryPartAdded` 的自然分段）。 |
| **5. 探索类工具聚合行（Read / Search / Fetch）** | `tool_call` (`kind: "read" \| "search" \| "fetch"`) | - 如 `Read file 'src/lib.rs'`、`Search for 'sessionUpdate'`、`Web search: ...`。<br>- **连续只读操作自动折叠聚合**：例如连续读取 5 个文件时，可聚合为 `已查阅 5 个文件与 2 次搜索 ›`，展开后查看每条 `locations` 文件路径与输出摘要。 |
| **6. 文件变更跳转卡（Edit / Write Jump Card）** | `tool_call` (`kind: "edit" \| "delete" \| "move"`) + `ToolCallContent(type: "diff")` | - **主对话区不展开内联 Diff 代码**，仅渲染紧凑单行卡片：受影响文件名、`+新增 / -删除` 行数统计、可选 `Auto-approved` 徽章，以及 **「在右栏查看变更 ↗」** 按钮。<br>- 点击按钮自动打开右侧扩展工作台的「变更审查」标签页，滚动定位并高亮展开该文件的完整 Unified Diff。 |
| **7. 命令执行与实时终端卡（Command / Terminal Card）** | `tool_call` (`kind: "execute"`) + `content: [{ type: "terminal" }]` + `_meta.terminal_*` | - 标题行显示剥离 `zsh -lc` 前缀后的纯净命令文本、工作目录 `cwd` 与运行状态（运行中 Spinner / 退出码 `exit 0` 绿点 / 非零退出码红标）。<br>- 流式接收 `_meta.terminal_output` 或 `_meta.terminal_output_delta`（ANSI 色彩转义渲染），默认限高 `160px` 自动滚底；支持一键「镜像到右侧终端标签页」。 |
| **8. 守护审查 / 上下文压缩状态行** | `compaction_update`、Codex `Guardian Review`、Grok `auto_compact_*`、Pi 压缩提示 | - **上下文压缩**：渲染为横跨对话流的轻量分隔线提示 `⎯⎯ 上下文已自动压缩（42k → 11k tokens）⎯⎯`，不占用大卡片空间。<br>- **安全审查（Guardian / AutoReview / Hook）**：渲染为附属在对应工具卡片上的安全徽章或单行审查摘要（风险等级 + 结论）。 |
| **9. 子代理协作卡（Subagent Card）** | Codex `subagent_update` / `collabAgentToolCall`、Grok `subagent_progress` | - 显示子代理角色名、分配的任务简述、运行状态（运行中 / 已完成）及工具调用计数；点击可展开查看子代理内部流式轨迹。 |

### 3.3 内联阻断交互层（需用户决策时焦点高亮）

| UI 展示单元 | 数据来源 | 交互与视觉呈现规范 |
| :--- | :--- | :--- |
| **10. 内联权限审批卡（Permission Card）** | `session/request_permission` | - 紧贴触发该审批的工具卡片下方高亮浮现。<br>- 展示待执行命令 / 网络域名 / 文件 Hunk Diff 预览，以及若有升级原因（如 AGY `autoReview` 越界触发器）的简明提示。<br>- 动态渲染服务端下发的 `options` 按钮组（如 `允许一次`、`本会话始终允许`、`拒绝`）。 |
| **11. 结构化提问表单卡（Question / Elicitation Card）** | `elicitation/create`（AGY / Codex）或 Pi 扩展 `select`/`confirm` | - 在主对话流末尾渲染轻量单选/多选/文本输入卡片，用户提交后卡片转为只读已答复态，不打断上下文连贯性。 |
| **12. 异常与系统通知条（Notice / Error Banner）** | `notice`、Grok `retry_state` / `login_refused`、Turn JSON-RPC Error | - `warning` / 自动重试中：显示可自动消退的琥珀色状态条（如 `模型连接波动，正在第 2 次重试…`），重试成功后自动收起。<br>- `error`（配额耗尽、鉴权过期、执行异常）：显示清晰的错误说明卡与快捷操作按钮（如「打开终端登录」「重试本轮」）。 |

### 3.4 状态联动与静默忽略层（不污染主对话流）

以下流式事件**不应**在主对话区生成消息气泡，而是分流至工作台外围控件或静默丢弃：

- **驱动输入框右下角「上下文占用圆环（Context Ring）」**：
  - 统一消费四家 CLI 推送的 `usage_update`（`used / size` 百分比）；悬停圆环时在 Tooltip 中展示 Token 明细（如 AGY 的 `_meta.antigravity.turnUsage`、Codex 的 `PromptResponse.usage` 或 Pi 的累计美元 `cost`）。
- **驱动左栏会话标题更新**：
  - 消费 `session_info_update` 中的 `title` 字段，实时刷新左侧会话树对应条目名称。
- **驱动输入框底栏选择器与 `/` 菜单同步**：
  - `current_mode_update`、`config_option_update` → 同步底栏模型、思考强度与审批模式显示。
  - `available_commands_update` → 更新输入框 `/` 斜杠指令候选列表。
- **静默忽略的后台噪音事件**：
  - Grok 的 `x.ai/fs/index`、`x.ai/fs/index/delta`、`x.ai/fs_notify`、`_x.ai/settings/update`、`_x.ai/announcements/update`（仅供其自家 IDE 文件索引使用，主对话区直接忽略）。

---

## 4. 分 CLI 详细流式输出适配文档

每家 CLI 的底层协议链路、完整 `sessionUpdate` 载荷字段、特殊边界行为与归一化处理细则，请参阅本目录下的独立文档：

- [agy.md](./agy.md) — **Antigravity (`agy acp`)** 原生 ACP 流式输出规范
- [codex.md](./codex.md) — **OpenAI Codex (`@agentclientprotocol/codex-acp`)** 桥接流式输出规范
- [grok.md](./grok.md) — **xAI Grok (`grok agent stdio`)** 原生 ACP 与 `x.ai/*` 扩展流式输出规范
- [pi.md](./pi.md) — **Pi Agent (`pi-acp`)** RPC 桥接流式输出规范
