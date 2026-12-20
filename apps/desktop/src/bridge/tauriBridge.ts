import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  ActiveSessionSummary,
  PromptResult,
  AdapterInstallOutcome,
  AgentHealthStatus,
  CustomAgentConfig,
  ElicitationResult,
  FileChangeRecord,
  HostBridge,
  PromptAttachment,
  NoteReference,
  ProjectContext,
  ProjectProcess,
  AcpSessionInfo,
  LoadedSession,
  SessionModesState,
  SessionSpeedState,
  StartSessionParams,
  ThemePreference,
  UnsubscribeFn,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function readMessageVideo(path: string, sessionId: string) {
  const bytes = await invoke<ArrayBuffer>("read_message_video", { path, sessionId });
  return new Blob([bytes], { type: /\.mov$/i.test(path) ? "video/quicktime" : "video/mp4" });
}

export async function readMessageImage(path: string, sessionId: string) {
  const bytes = await invoke<ArrayBuffer>("read_message_image", {
    path,
    sessionId,
  });
  // The host validates the signature and returns PNG bytes for ICNS previews.
  const mimeTypes: Record<number, string> = {
    0x89: "image/png",
    0xff: "image/jpeg",
    0x47: "image/gif",
    0x52: "image/webp",
    0x00: "image/avif",
  };
  const type = mimeTypes[new Uint8Array(bytes)[0]];
  return new Blob([bytes], { type });
}

export const tauriBridge: HostBridge = {
  async listAgentPresets(): Promise<AgentHealthStatus[]> {
    if (!isTauriRuntime()) return [];
    return invoke<AgentHealthStatus[]>("list_agent_presets");
  },

  async probeAgentHandshake(
    agent: AgentHealthStatus,
  ): Promise<AgentHealthStatus> {
    if (!isTauriRuntime()) throw new Error("请在桌面端检查 CLI 连接");
    return invoke<AgentHealthStatus>("probe_agent_handshake", { agent });
  },

  async installAcpAdapter(packageName: string): Promise<AdapterInstallOutcome> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中安装 ACP 适配器");
    }
    return invoke<AdapterInstallOutcome>("install_acp_adapter", {
      packageName,
    });
  },

  async launchCliLoginInTerminal(loginCommand: string): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中唤起终端登录");
    }
    await invoke("launch_cli_login_in_terminal", { loginCommand });
  },

  async upsertCustomAgent(
    agent: CustomAgentConfig,
  ): Promise<CustomAgentConfig> {
    if (!isTauriRuntime()) throw new Error("请在桌面端配置 CLI");
    return invoke<CustomAgentConfig>("upsert_custom_agent", { agent });
  },

  async removeCustomAgent(agentId: string): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("remove_custom_agent", { agentId });
  },

  async pickWorkspaceDirectory(): Promise<string | null> {
    if (!isTauriRuntime()) throw new Error("请在桌面端打开项目文件夹");
    return invoke<string | null>("pick_workspace_directory");
  },

  async listWorkspaces(): Promise<WorkspaceProject[]> {
    if (!isTauriRuntime()) return [];
    return invoke<WorkspaceProject[]>("list_workspaces");
  },

  async addWorkspace(
    rootPath: string,
    customName?: string,
  ): Promise<WorkspaceProject> {
    if (!isTauriRuntime()) throw new Error("请在桌面端添加项目");

    return invoke<WorkspaceProject>("add_workspace", {
      rootPath,
      customName: customName ?? null,
    });
  },

  async removeWorkspace(workspaceId: string): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("remove_workspace", { workspaceId });
  },

  async setCodexArchived(acpSessionId, archived) {
    return invoke<void>("set_codex_archived", { acpSessionId, archived });
  },

  async listSessions(provider) {
    if (!isTauriRuntime()) return [];
    return invoke<AcpSessionInfo[]>("list_acp_sessions", { provider });
  },

  async loadSession(
    provider,
    sessionId,
    acpSessionId,
    cwd,
    preview = false,
    modeId,
    speed,
  ) {
    return invoke<LoadedSession>("load_acp_session", {
      provider,
      sessionId,
      acpSessionId,
      cwd,
      preview,
      modeId,
      speed,
    });
  },

  async getThemePreference(): Promise<ThemePreference> {
    const pref = isTauriRuntime()
      ? await invoke<string>("get_theme_preference")
      : localStorage.getItem("sololab-theme");
    const theme = pref === "light" || pref === "dark" ? pref : "system";
    if (isTauriRuntime()) cacheTheme(theme);
    return theme;
  },

  async setThemePreference(theme: ThemePreference): Promise<void> {
    cacheTheme(theme);
    if (isTauriRuntime()) await invoke("set_theme_preference", { theme });
  },

  async startSession(
    params: StartSessionParams,
  ): Promise<ActiveSessionSummary> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中启动真实 ACP 会话");
    }
    return invoke<ActiveSessionSummary>("start_acp_session", {
      options: params,
    });
  },

  async sendPrompt(
    sessionId: string,
    text: string,
    attachments: PromptAttachment[] = [],
    notes?: NoteReference[],
    onPrepared?: (text: string) => void,
  ): Promise<PromptResult> {
    const prepared = new Channel<string>();
    prepared.onmessage = text => onPrepared?.(text);
    return invoke<PromptResult>("send_acp_prompt", {
      prepared,
      sessionId,
      text,
      attachments: attachments.map((a) => a.content),
      notes,
    });
  },

  async cancelPrompt(sessionId: string): Promise<void> {
    return invoke("cancel_acp_prompt", { sessionId });
  },

  async setMode(sessionId: string, modeId: string): Promise<void> {
    return invoke("set_acp_mode", { sessionId, modeId });
  },

  async setModel(sessionId: string, modelId: string): Promise<SessionModesState | null> {
    return invoke("set_acp_model", { sessionId, modelId });
  },

  async setSpeed(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<SessionSpeedState | null> {
    return invoke("set_acp_speed", { sessionId, configId, value });
  },

  async setSessionAutoApprove(
    sessionId: string,
    enabled: boolean,
  ): Promise<void> {
    return invoke("set_session_auto_approve", { sessionId, enabled });
  },

  async resolvePermission(
    approvalId: string,
    optionId: string | null,
  ): Promise<boolean> {
    return invoke<boolean>("resolve_acp_permission", { approvalId, optionId });
  },

  async resolveElicitation(
    elicitationId: string,
    response: ElicitationResult,
  ): Promise<boolean> {
    return invoke<boolean>("resolve_acp_elicitation", {
      elicitationId,
      response,
    });
  },

  async rollbackFileChange(
    sessionId: string,
    changeId: string,
  ): Promise<FileChangeRecord> {
    return invoke<FileChangeRecord>("rollback_acp_file_change", {
      sessionId,
      changeId,
    });
  },

  async closeSession(sessionId: string): Promise<void> {
    return invoke("close_acp_session", { sessionId });
  },

  async subscribeEvents(
    listener: (event: WorkbenchEvent) => void,
  ): Promise<UnsubscribeFn> {
    if (!isTauriRuntime()) return () => {};
    const unlisten = await listen<WorkbenchEvent>(
      "sololab://acp-event",
      (ev) => {
        listener(ev.payload);
      },
    );
    return unlisten;
  },
};

export function projectContext(workspaceId: string, branch?: string) {
  return invoke<ProjectContext>(
    branch ? "switch_project_branch" : "project_context",
    {
      workspaceId,
      branch,
    },
  );
}

// A failed browser cache write must not block persistence in the native host.
function cacheTheme(theme: ThemePreference) {
  try {
    localStorage.setItem("sololab-theme", theme);
  } catch {
    // The current session can still change appearance.
  }
}

export function listProjectProcesses(workspaceId: string) {
  if (!isTauriRuntime()) return Promise.resolve<ProjectProcess[]>([]);
  return invoke<ProjectProcess[]>("list_project_processes", { workspaceId });
}

export function stopProjectProcess(workspaceId: string, id: string) {
  return invoke<void>("stop_project_process", { workspaceId, id });
}

export async function saveConversation(json: string) {
  if (isTauriRuntime()) return invoke<void>("export_conversation", { json });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.download = "SoloLab-" + Date.now() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
