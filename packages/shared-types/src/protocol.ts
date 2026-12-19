export type BuiltinAgentId = "agy" | "grok" | "codex" | "pi";
export type AgentProviderId = BuiltinAgentId | { custom: string };

export type ThinkingEffortLevel = "low" | "medium" | "high";

export interface CustomAgentConfig {
  id: string;
  displayName: string;
  acpCommand: string;
  acpArgs: string[];
  env: Record<string, string>;
}

export interface AgentHealthStatus {
  provider: AgentProviderId;
  displayName: string;
  cliInstalled: boolean;
  cliPath: string | null;
  cliVersion: string | null;
  acpReady: boolean;
  acpResolvedPath?: string | null;
  acpCommand: string;
  acpArgs: string[];
  requiresAdapterPkg: string | null;
  loginCommandHint?: string | null;
  handshakeOk?: boolean | null;
  agentServerName?: string | null;
  agentServerVersion?: string | null;
  diagnosticMessage?: string | null;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  rootPath: string;
  createdAt?: string;
}

export interface AcpSessionInfo {
  archived?: boolean;
  sessionId: string;
  cwd: string;
  title: string | null;
  updatedAt: string | null;
}

export interface LoadedSession {
  summary: ActiveSessionSummary;
  history: WorkbenchEvent[];
}

export interface SessionModeInfo {
  id: string;
  name: string;
  description?: string | null;
}

export interface SessionModesState {
  currentModeId: string;
  availableModes: SessionModeInfo[];
}

export interface SessionModelInfo {
  modelId: string;
  name: string;
  description?: string | null;
  badge?: string | null;
  supportsThinkingEffort?: boolean;
}

export interface SessionModelsState {
  currentModelId: string;
  availableModels: SessionModelInfo[];
}

export interface SessionSpeedOption {
  value: string;
  name: string;
  description?: string | null;
}

export interface SessionSpeedState {
  configId: string;
  currentValue: string;
  availableOptions: SessionSpeedOption[];
}

export interface ActiveSessionSummary {
  readOnly: boolean;
  sessionId: string;
  acpSessionId: string;
  provider: AgentProviderId;
  cwd: string;
  agentInfo?: { name: string; title?: string | null; version?: string | null } | null;
  modes?: SessionModesState | null;
  models?: SessionModelsState | null;
  speed?: SessionSpeedState | null;
}

export type PermissionOptionKind =
  | "allow_once"
  | "allow_always"
  | "reject_once"
  | "reject_always"
  | "other";

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: PermissionOptionKind;
}

export interface ToolCallLocation {
  path: string;
  line?: number | null;
}

export interface AutoReviewBadgeInfo {
  decision?: "approved" | "escalated";
  approved: boolean;
  trigger?: string | null;
}

export type MessagePhase = "commentary" | "partial_answer" | "final_answer";

export interface ToolCallSnapshot {
  isMcp?: boolean;
  toolName?: string;
  outputDelta?: string;
  exitStatus?: TerminalExitStatus;
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: string | null;
  locations: ToolCallLocation[];
  textOutput?: string | null;
  imageUrls?: string[];
  terminalId?: string | null;
  rawInput?: unknown;
  cwd?: string | null;
  durationMs?: number | null;
  fileChangeId?: string | null;
  additions?: number | null;
  deletions?: number | null;
  autoReview?: AutoReviewBadgeInfo | null;
}

export interface PlanEntry {
  content: string;
  priority?: string | null;
  status: string;
}

export interface AvailableCommandInfo {
  name: string;
  description?: string | null;
  inputHint?: string | null;
}

export interface PendingPermissionRequest {
  approvalId: string;
  sessionId: string;
  toolCallId?: string | null;
  title: string;
  kind?: string | null;
  locations: ToolCallLocation[];
  rawInput?: unknown;
  options: PermissionOption[];
  autoReview?: AutoReviewBadgeInfo | null;
  createdAt: string;
}

export type RequestPermissionOutcome =
  | { outcome: "cancelled" }
  | { outcome: "selected"; optionId: string };

export interface FileChangeRecord {
  id: string;
  sessionId: string;
  filePath: string;
  oldContent?: string | null;
  newContent: string;
  unifiedDiff: string;
  additions: number;
  deletions: number;
  source: "acp_fs_write" | "agent_tool_diff";
  autoApproved?: boolean;
  createdAt: string;
}

export interface TerminalExitStatus {
  exitCode?: number | null;
  signal?: string | null;
}

export interface ContextUsageSnapshot {
  used: number;
  size: number;
  costUsd?: number | null;
  turnTokens?: {
    inputTokens?: number;
    outputTokens?: number;
    thoughtTokens?: number;
    cachedReadTokens?: number;
  } | null;
}

export interface PromptResult {
  stopReason: string;
  usage?: ContextUsageSnapshot["turnTokens"];
}

export type MultimodalStreamItem =
  | {
      id: string;
      type: "image";
      title: string;
      mimeType: string;
      sourceLabel?: string;
      dataUrl?: string;
      diagramNodes?: { title: string; subtitle: string; active?: boolean }[];
    }
  | {
      id: string;
      type: "resource_link";
      name: string;
      uri: string;
      meta?: string;
    }
  | {
      id: string;
      type: "audio";
      name: string;
      durationLabel: string;
    };

export interface SubagentProgressInfo {
  subagentId: string;
  role: string;
  status: "in_progress" | "completed" | "failed";
  turns: number;
  toolCalls: number;
  contextPct?: number | null;
  summary: string;
  detailSteps?: string[];
}

export interface ElicitationOptionItem {
  id: string;
  label: string;
  description?: string | null;
  recommended?: boolean;
}

export type ElicitationFieldKind =
  | "single_select"
  | "multi_select"
  | "text"
  | "boolean"
  | "number";

export interface ElicitationField {
  key: string;
  label: string;
  description?: string | null;
  kind: ElicitationFieldKind;
  required?: boolean;
  options?: ElicitationOptionItem[];
  otherKey?: string | null;
  otherPlaceholder?: string | null;
  defaultValue?: unknown;
  integerOnly?: boolean;
  minimum?: number | null;
  maximum?: number | null;
}

export type ElicitationAction = "accept" | "decline" | "cancel";

export interface ElicitationResult {
  action: ElicitationAction;
  content?: Record<string, unknown>;
}

export interface PendingElicitationRequest {
  elicitationId: string;
  sessionId: string;
  toolCallId?: string | null;
  message: string;
  fields: ElicitationField[];
  createdAt: string;
}

export interface ElicitationQuestionRequest extends PendingElicitationRequest {
  resolution?: ElicitationResult | null;
}

export interface StreamNoticeInfo {
  id: string;
  severity: "info" | "warning" | "error";
  title: string;
  description?: string | null;
  actionLabel?: string | null;
  actionKind?: "doctor" | "retry" | "dismiss";
}

export interface AdapterInstallOutcome {
  packageName: string;
  installDir: string;
  binDir: string;
  summary: string;
}

export type WorkbenchEvent =
  | {
      type: "session_initialized";
      sessionId: string;
      acpSessionId: string;
      provider: AgentProviderId;
      modes?: SessionModesState | null;
      models?: SessionModelsState | null;
      speed?: SessionSpeedState | null;
    }
  | {
      type: "message_image";
      sessionId: string;
      mimeType: string;
      data: string;
    }
  | {
      type: "message_delta";
      phase?: MessagePhase;
      sessionId: string;
      messageId?: string | null;
      text: string;
    }
  | {
      type: "thought_delta";
      sessionId: string;
      messageId?: string | null;
      text: string;
    }
  | {
      type: "user_message_delta";
      imageUrl?: string;
      sessionId: string;
      messageId?: string | null;
      text: string;
    }
  | {
      type: "tool_call_updated";
      sessionId: string;
      toolCall: ToolCallSnapshot;
    }
  | {
      type: "plan_updated";
      sessionId: string;
      entries: PlanEntry[];
    }
  | {
      type: "available_commands_updated";
      sessionId: string;
      commands: AvailableCommandInfo[];
    }
  | {
      type: "mode_changed";
      sessionId: string;
      modeId: string;
    }
  | {
      type: "speed_changed";
      sessionId: string;
      speed?: SessionSpeedState | null;
    }
  | {
      type: "permission_requested";
      sessionId: string;
      request: PendingPermissionRequest;
    }
  | {
      type: "permission_resolved";
      sessionId: string;
      approvalId: string;
      outcome: RequestPermissionOutcome;
    }
  | {
      type: "elicitation_requested";
      sessionId: string;
      request: PendingElicitationRequest;
    }
  | {
      type: "elicitation_resolved";
      sessionId: string;
      elicitationId: string;
      response: ElicitationResult;
    }
  | {
      type: "file_diff_recorded";
      sessionId: string;
      change: FileChangeRecord;
    }
  | {
      type: "terminal_output_updated";
      sessionId: string;
      terminalId: string;
      command: string;
      output: string;
      exitStatus?: TerminalExitStatus | null;
    }
  | {
      type: "usage_updated";
      sessionId: string;
      usage: ContextUsageSnapshot;
    }
  | {
      type: "session_title_updated";
      sessionId: string;
      title: string;
    }
  | {
      type: "turn_completed";
      sessionId: string;
      stopReason: string;
      turnTokens?: ContextUsageSnapshot["turnTokens"];
    }
  | {
      type: "session_error";
      sessionId: string;
      message: string;
    }
  | {
      type: "session_closed";
      sessionId: string;
    };
