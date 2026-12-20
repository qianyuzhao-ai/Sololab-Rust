import type { NoteReference } from "./notes";
import type {
  ActiveSessionSummary,
  PromptResult,
  AdapterInstallOutcome,
  AgentHealthStatus,
  AgentProviderId,
  CustomAgentConfig,
  ElicitationResult,
  FileChangeRecord,
  AcpSessionInfo,
  LoadedSession,
  SessionModesState,
  SessionSpeedState,
  WorkbenchEvent,
  WorkspaceProject,
} from "./protocol";

export type UnsubscribeFn = () => void;
export type ThemePreference = "system" | "light" | "dark";

export type PromptAttachment = {
  name: string;
  size?: number;
  path?: string;
  previewImageUrl?: string;
  content:
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string };
};

export interface ProjectContext {
  branch: string | null;
  branches: string[];
  files: string[];
}

export interface StartSessionParams {
  workspaceId: string | null;
  preview?: boolean;
  modelId?: string;
  modeId?: string;
  speed?: string;
  provider: AgentProviderId;
  autoApprove?: boolean;
}

/**
 * Platform-agnostic host communication contract.
 * `apps/desktop` implements this over Tauri IPC; other clients can implement
 * this over WebSocket, FFI, or Mock transport without changing `@sololab/ui`.
 */
export interface HostBridge {
  // Environment & Doctor
  listAgentPresets(): Promise<AgentHealthStatus[]>;
  probeAgentHandshake(agent: AgentHealthStatus): Promise<AgentHealthStatus>;
  installAcpAdapter(packageName: string): Promise<AdapterInstallOutcome>;
  launchCliLoginInTerminal(loginCommand: string): Promise<void>;
  upsertCustomAgent(agent: CustomAgentConfig): Promise<CustomAgentConfig>;
  removeCustomAgent(agentId: string): Promise<boolean>;

  // Workspaces & CLI history
  pickWorkspaceDirectory(): Promise<string | null>;
  listWorkspaces(): Promise<WorkspaceProject[]>;
  addWorkspace(
    rootPath: string,
    customName?: string,
  ): Promise<WorkspaceProject>;
  removeWorkspace(workspaceId: string): Promise<boolean>;
  setCodexArchived(acpSessionId: string, archived: boolean): Promise<void>;
  listSessions(provider: AgentProviderId): Promise<AcpSessionInfo[]>;
  loadSession(
    provider: AgentProviderId,
    sessionId: string,
    acpSessionId: string,
    cwd: string,
    preview?: boolean,
    modeId?: string,
    speed?: string,
  ): Promise<LoadedSession>;

  // Theme preference
  getThemePreference(): Promise<ThemePreference>;
  setThemePreference(theme: ThemePreference): Promise<void>;

  // Live ACP Session Control
  startSession(params: StartSessionParams): Promise<ActiveSessionSummary>;
  sendPrompt(
    sessionId: string,
    text: string,
    attachments?: PromptAttachment[],
    notes?: NoteReference[],
    onPrepared?: (text: string) => void,
  ): Promise<PromptResult>;
  cancelPrompt(sessionId: string): Promise<void>;
  setMode(sessionId: string, modeId: string): Promise<void>;
  setModel(sessionId: string, modelId: string): Promise<SessionModesState | null>;
  setSpeed(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<SessionSpeedState | null>;
  setSessionAutoApprove(sessionId: string, enabled: boolean): Promise<void>;
  resolvePermission(
    approvalId: string,
    optionId: string | null,
  ): Promise<boolean>;
  resolveElicitation(
    elicitationId: string,
    response: ElicitationResult,
  ): Promise<boolean>;
  rollbackFileChange(
    sessionId: string,
    changeId: string,
  ): Promise<FileChangeRecord>;
  closeSession(sessionId: string): Promise<void>;

  // Event stream
  subscribeEvents(
    listener: (event: WorkbenchEvent) => void,
  ): Promise<UnsubscribeFn>;
}

export interface ProjectProcess {
  id: string;
  command: string;
  elapsedSeconds: number;
  output: string | null;
  url: string | null;
}
