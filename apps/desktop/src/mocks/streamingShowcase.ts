import type {
  AvailableCommandInfo,
  ContextUsageSnapshot,
  ElicitationQuestionRequest,
  FileChangeRecord,
  MultimodalStreamItem,
  PendingPermissionRequest,
  PlanEntry,
  SessionModelsState,
  SessionModesState,
  StreamNoticeInfo,
  SubagentProgressInfo,
  ToolCallSnapshot,
} from "@sololab/shared-types";
import type { TerminalLiveOutput } from "@sololab/ui";

export const MOCK_SHOWCASE_SESSION_ID = "__mock_stream_showcase__";
export const MOCK_SHOWCASE_WORKSPACE_ID = "__mock_workspace__";

export const MOCK_MODELS: SessionModelsState = {
  currentModelId: "gemini-4-neon",
  availableModels: [
    {
      modelId: "gemini-4-neon",
      name: "Gemini 4 Neon",
      badge: "New",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gemini-4-carbon",
      name: "Gemini 4 Carbon",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gemini-4-hydrogen",
      name: "Gemini 4 Hydrogen",
      supportsThinkingEffort: true,
    },
    {
      modelId: "claude-opus-5-5",
      name: "Claude Opus 5.5",
      supportsThinkingEffort: true,
    },
    {
      modelId: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      supportsThinkingEffort: true,
    },
  ],
};

export const MOCK_MODES: SessionModesState = {
  currentModeId: "default",
  availableModes: [
    { id: "default", name: "Default", description: "修改文件或执行命令前向你确认" },
    {
      id: "accept-edits",
      name: "Accept Edits",
      description: "自动接受工作区内文件修改，执行命令前确认",
    },
    { id: "auto", name: "Auto", description: "在沙盒保护下自动执行文件编辑与安全命令" },
    { id: "plan", name: "Plan", description: "仅做代码调研与方案规划，不写入任何文件" },
  ],
};

export const MOCK_COMMANDS: AvailableCommandInfo[] = [
  { name: "plan", description: "进入分步规划模式并生成任务清单", inputHint: "需求描述" },
  { name: "compact", description: "立即压缩并总结当前会话上下文", inputHint: "可选保留重点" },
  { name: "review", description: "审查当前未提交的 Git 变更" },
  { name: "status", description: "查看当前会话模型、配额与 MCP 连接状态" },
];

export const MOCK_PLAN_ENTRIES: PlanEntry[] = [
  {
    content: "定位 AcpSessionManager 回合生命周期与后台任务引用计数",
    status: "completed",
  },
  {
    content: "对齐 _meta.terminal_output_delta 与退出码收敛时序",
    status: "completed",
  },
  {
    content: "修复非守护态子代理唤醒时的流式通知续推逻辑",
    status: "in_progress",
  },
  {
    content: "运行 cargo test --workspace 验证全双工端到端回归测试",
    status: "pending",
  },
];

export const MOCK_FILE_CHANGES: FileChangeRecord[] = [
  {
    id: "mock-diff-session-rs",
    sessionId: MOCK_SHOWCASE_SESSION_ID,
    filePath: "crates/sololab-acp/src/session.rs",
    newContent: "",
    additions: 4,
    deletions: 2,
    autoApproved: true,
    source: "acp_fs_write",
    createdAt: "2026-12-16T01:45:00Z",
    unifiedDiff: [
      "--- a/crates/sololab-acp/src/session.rs",
      "+++ b/crates/sololab-acp/src/session.rs",
      "@@ -90,6 +90,8 @@ impl AcpSessionManager {",
      "     let init_params = InitializeParams::default();",
      "-    self.finish_prompt_immediately(turn_id).await?;",
      "-    Ok(PromptResponse::end_turn())",
      "+    self.active_subagents.drain_non_daemon(turn_id).await?;",
      "+    self.flush_pending_updates(turn_id).await;",
      "+    let usage = self.collect_combined_usage(turn_id);",
      "+    Ok(PromptResponse::with_usage(usage))",
      " }",
    ].join("\n"),
  },
  {
    id: "mock-diff-transport-rs",
    sessionId: MOCK_SHOWCASE_SESSION_ID,
    filePath: "crates/sololab-acp/src/transport.rs",
    newContent: "",
    additions: 6,
    deletions: 1,
    autoApproved: true,
    source: "agent_tool_diff",
    createdAt: "2026-12-16T01:45:12Z",
    unifiedDiff: [
      "--- a/crates/sololab-acp/src/transport.rs",
      "+++ b/crates/sololab-acp/src/transport.rs",
      "@@ -139,4 +139,9 @@ pub async fn route_inbound_line(line: &str) {",
      "     let env: RawRpcEnvelope = serde_json::from_str(line)?;",
      "-    router.dispatch(env).await;",
      "+    // 忽略后台索引噪音帧，防止污染主对话流",
      "+    if env.is_silent_vendor_index_event() {",
      "+        return Ok(());",
      "+    }",
      "+    router.dispatch_ordered(env).await;",
      "+    Ok(())",
      " }",
    ].join("\n"),
  },
];

export const MOCK_EXPLORATION_TOOLS: ToolCallSnapshot[] = [
  {
    toolCallId: "mock-read-1",
    kind: "read",
    title: "Read file 'crates/sololab-acp/src/session.rs'",
    status: "completed",
    locations: [{ path: "crates/sololab-acp/src/session.rs", line: 88 }],
  },
  {
    toolCallId: "mock-read-2",
    kind: "read",
    title: "Read file 'crates/sololab-acp/src/transport.rs'",
    status: "completed",
    locations: [{ path: "crates/sololab-acp/src/transport.rs", line: 136 }],
  },
  {
    toolCallId: "mock-read-3",
    kind: "read",
    title: "Read file 'packages/shared-types/src/protocol.ts'",
    status: "completed",
    locations: [{ path: "packages/shared-types/src/protocol.ts", line: 100 }],
  },
  {
    toolCallId: "mock-search-1",
    kind: "search",
    title: "Search for 'terminal_output_delta' in crates/",
    status: "completed",
    locations: [],
  },
  {
    toolCallId: "mock-search-2",
    kind: "search",
    title: "Search for 'PromptResponse' in crates/sololab-protocol",
    status: "completed",
    locations: [],
  },
  {
    toolCallId: "mock-web-1",
    kind: "fetch",
    title: "Web search: ACP v1 tool_call_update terminalId specification",
    status: "completed",
    locations: [],
  },
];

export const MOCK_EDIT_TOOL_1: ToolCallSnapshot = {
  toolCallId: "mock-edit-session",
  kind: "edit",
  title: "Editing crates/sololab-acp/src/session.rs",
  status: "completed",
  locations: [{ path: "crates/sololab-acp/src/session.rs", line: 92 }],
  fileChangeId: "mock-diff-session-rs",
  additions: 4,
  deletions: 2,
  autoReview: { approved: true },
};

export const MOCK_EDIT_TOOL_2: ToolCallSnapshot = {
  toolCallId: "mock-edit-transport",
  kind: "edit",
  title: "Editing crates/sololab-acp/src/transport.rs",
  status: "completed",
  locations: [{ path: "crates/sololab-acp/src/transport.rs", line: 141 }],
  fileChangeId: "mock-diff-transport-rs",
  additions: 6,
  deletions: 1,
  autoReview: { approved: true },
};

export const MOCK_TERMINAL_ID = "mock-term-cargo-test";

export const MOCK_TERMINAL_OUTPUT: TerminalLiveOutput = {
  terminalId: MOCK_TERMINAL_ID,
  command: "cargo test --workspace",
  cwd: "/Users/qianyu/Developer/Sololab-Rust",
  durationLabel: "2.4s",
  exitStatus: { exitCode: 0, signal: null },
  output: [
    "   \x1b[1;32mCompiling\x1b[0m sololab-protocol v0.1.0 (/Users/qianyu/Developer/Sololab-Rust/crates/sololab-protocol)",
    "   \x1b[1;32mCompiling\x1b[0m sololab-acp v0.1.0 (/Users/qianyu/Developer/Sololab-Rust/crates/sololab-acp)",
    "running 13 tests",
    "test transport::tests::routes_out_of_order_notifications ... \x1b[32mok\x1b[0m",
    "test permissions::tests::suspends_and_resumes_turn ... \x1b[32mok\x1b[0m",
    "test session::tests::drains_non_daemon_subagents ... \x1b[32mok\x1b[0m",
    "test result: \x1b[32mok\x1b[0m. 13 passed; 0 failed; 0 ignored (2.41s)",
  ].join("\n"),
};

export const MOCK_TERMINAL_TOOL: ToolCallSnapshot = {
  toolCallId: MOCK_TERMINAL_ID,
  kind: "execute",
  title: "cargo test --workspace",
  status: "completed",
  terminalId: MOCK_TERMINAL_ID,
  locations: [],
};

export const MOCK_SUBAGENT: SubagentProgressInfo = {
  subagentId: "sub-auditor-1",
  role: "Protocol Auditor",
  status: "completed",
  turns: 3,
  toolCalls: 5,
  contextPct: 24,
  summary:
    "核查完毕：codex-acp 与 pi-acp 的 terminalId 均复用 toolCallId，可共用同一套前端终端流归并器。",
  detailSteps: [
    "读取 codex-acp AcpToolCallRenderer.ts 校验 _meta.terminal_output_delta",
    "读取 pi-acp translate/bash.ts 校验 _meta.terminal_output 与 exit_code",
    "验证非守护态子代理在 session/cancel 时的级联回收逻辑",
  ],
};

export const MOCK_THOUGHT_TEXT = [
  "首先检查 session/prompt 结束条件：当主代理输出完首轮回复时，若存在非守护态（IsDaemon=false）子代理仍在运行，不能直接返回 PromptResponse，否则子代理后续发起的权限请求会被客户端丢弃。",
  "同时需要确保 _meta.terminal_output_delta 在收到 terminal_exit 前全部按序刷入前端缓冲区，并将文件 Diff 代码从主对话流剥离到右侧变更审查面板。",
].join("\n\n");

export const MOCK_ASSISTANT_MARKDOWN = [
  "已定位并修复非守护态后台任务提前结束回合的问题。根因在于主回复流结束时未等待活跃子代理句柄排空，现已在会话租约层引入非守护任务屏障（详见 [crates/sololab-acp/src/session.rs:92](file:///crates/sololab-acp/src/session.rs#L92) 与 [crates/sololab-acp/src/transport.rs:141](file:///crates/sololab-acp/src/transport.rs#L141)）：",
  "```rust\npub async fn wait_turn_quiescent(&self, turn_id: &str) -> Result<TurnUsage> {\n    self.active_subagents.drain_non_daemon(turn_id).await?;\n    self.flush_pending_updates(turn_id).await;\n    Ok(self.collect_combined_usage(turn_id))\n}\n```",
  "- 守护态进程（如本地开发服务器 `IsDaemon=true`）仍允许当前回合立即返回；\n- 主对话区仅保留紧凑文件变更跳转条，点击 **在右栏查看变更** 即可在右侧扩展栏打开完整 Unified Diff。",
].join("\n\n");

export const MOCK_MEDIA_ITEMS: MultimodalStreamItem[] = [
  {
    id: "mock-img-topology",
    type: "image",
    title: "acp-stream-topology.png",
    mimeType: "image/png",
    sourceLabel: "由 Codex Image Generation 生成",
    diagramNodes: [
      { title: "CLI Stdio", subtitle: "NDJSON Stream" },
      { title: "ACP Multiplexer", subtitle: "Session Router", active: true },
      { title: "Main Stage UI", subtitle: "Right Diff & Terminal" },
    ],
  },
  {
    id: "mock-res-doc",
    type: "resource_link",
    name: "docs/cli-adapters/README.md",
    uri: "file:///Users/qianyu/Developer/Sololab-Rust/docs/cli-adapters/README.md",
    meta: "resource_link · 14 KB",
  },
  {
    id: "mock-audio-note",
    type: "audio",
    name: "voice-walkthrough.wav",
    durationLabel: "audio/wav · 00:18",
  },
];

export const MOCK_QUESTION: ElicitationQuestionRequest = {
  questionId: "mock-q-1",
  sessionId: MOCK_SHOWCASE_SESSION_ID,
  header: "需要确认实现偏好",
  question: "对于 Grok 推送的 x.ai/session_notification 扩展流，子代理进度默认如何展示？",
  options: [
    {
      id: "compact-card",
      label: "折叠在单行子代理卡片中实时跳动计数",
      description: "保持主对话区低噪音，点击卡片再展开子代理内部明细",
      recommended: true,
    },
    {
      id: "auto-expand",
      label: "默认展开所有子代理内部工具调用轨迹",
      description: "适合深度协议调试，但长任务会产生较多滚动内容",
    },
  ],
};

export const MOCK_PERMISSION: PendingPermissionRequest = {
  approvalId: "mock-perm-github",
  sessionId: MOCK_SHOWCASE_SESSION_ID,
  toolCallId: "mock-curl-release",
  title:
    "curl -sL https://api.github.com/repos/agentclientprotocol/codex-acp/releases/latest",
  kind: "execute",
  locations: [{ path: "/Users/qianyu/Developer/Sololab-Rust" }],
  autoReview: {
    approved: false,
    trigger: "请求访问沙盒外网络 api.github.com",
  },
  options: [
    { optionId: "allow-once", name: "允许一次 ↵", kind: "allow_once" },
    { optionId: "allow-session", name: "本会话始终允许", kind: "allow_always" },
    { optionId: "reject-once", name: "拒绝 (Esc)", kind: "reject_once" },
  ],
  createdAt: "2026-12-16T01:46:00Z",
};

export const MOCK_RETRY_NOTICE: StreamNoticeInfo = {
  id: "mock-notice-retry",
  severity: "warning",
  title: "模型流连接短暂波动，已完成第 2 / 3 次自动重连并恢复输出",
  actionLabel: "知道了",
  actionKind: "dismiss",
};

export const MOCK_ERROR_NOTICE: StreamNoticeInfo = {
  id: "mock-notice-auth",
  severity: "error",
  title: "会话鉴权已过期（Authentication required · -32000）",
  description:
    "官方 CLI 登录态已失效，请在系统终端完成官方重登录，无需在工作台输入任何密钥。",
  actionLabel: "打开环境中心登录 ↗",
  actionKind: "doctor",
};

export const MOCK_USAGE: ContextUsageSnapshot = {
  used: 90_400,
  size: 200_000,
  costUsd: 0.0428,
  turnTokens: {
    inputTokens: 14_200,
    cachedReadTokens: 73_800,
    outputTokens: 1_560,
    thoughtTokens: 840,
  },
};
