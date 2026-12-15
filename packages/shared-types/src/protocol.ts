export type BuiltinAgentId = "agy" | "grok" | "codex" | "pi";
export type AgentProviderId = BuiltinAgentId | { custom: string };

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

export interface SavedSessionRecord {
  id: string;
  acpSessionId: string | null;
  workspaceId: string;
  provider: AgentProviderId;
  title: string;
  cwd: string;
  currentModeId: string | null;
  currentModelId: string | null;
  createdAt: string;
  updatedAt: string;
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
}

export interface SessionModelsState {
  currentModelId: string;
  availableModels: SessionModelInfo[];
}

export interface ActiveSessionSummary {
  sessionId: string;
  acpSessionId: string;
  provider: AgentProviderId;
  cwd: string;
  agentInfo?: { name: string; title?: string | null; version?: string | null } | null;
  modes?: SessionModesState | null;
  models?: SessionModelsState | null;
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

export interface ToolCallSnapshot {
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: string | null;
  locations: ToolCallLocation[];
  textOutput?: string | null;
  terminalId?: string | null;
  rawInput?: unknown;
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
  createdAt: string;
}

export interface TerminalExitStatus {
  exitCode?: number | null;
  signal?: string | null;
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
    }
  | {
      type: "message_delta";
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
      type: "turn_completed";
      sessionId: string;
      stopReason: string;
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
