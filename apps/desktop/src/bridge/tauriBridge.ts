import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  ActiveSessionSummary,
  AdapterInstallOutcome,
  AgentHealthStatus,
  CustomAgentConfig,
  FileChangeRecord,
  HostBridge,
  SavedSessionRecord,
  StartSessionParams,
  ThemePreference,
  UnsubscribeFn,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const WEB_FALLBACK_PRESETS: AgentHealthStatus[] = [
  {
    provider: "agy",
    displayName: "Antigravity (agy)",
    cliInstalled: true,
    cliPath: "~/.local/bin/agy",
    cliVersion: "1.5.31",
    acpReady: true,
    acpCommand: "agy",
    acpArgs: ["acp"],
    requiresAdapterPkg: null,
    loginCommandHint: "agy login",
    diagnosticMessage: "Web 预览模式（启动 Tauri 桌面端以连接真实子进程）",
  },
  {
    provider: "grok",
    displayName: "Grok Build (grok)",
    cliInstalled: true,
    cliPath: "~/.local/bin/grok",
    cliVersion: "latest",
    acpReady: true,
    acpCommand: "grok",
    acpArgs: ["agent", "stdio"],
    requiresAdapterPkg: null,
    loginCommandHint: "grok login",
    diagnosticMessage: "Web 预览模式（启动 Tauri 桌面端以连接真实子进程）",
  },
  {
    provider: "codex",
    displayName: "OpenAI Codex (codex)",
    cliInstalled: true,
    cliPath: "~/.local/bin/codex",
    cliVersion: null,
    acpReady: false,
    acpCommand: "codex-acp",
    acpArgs: [],
    requiresAdapterPkg: "@agentclientprotocol/codex-acp",
    loginCommandHint: "codex login",
    diagnosticMessage: "需安装标准 ACP 桥接器 @agentclientprotocol/codex-acp",
  },
  {
    provider: "pi",
    displayName: "Pi Agent (pi)",
    cliInstalled: true,
    cliPath: "/opt/homebrew/bin/pi",
    cliVersion: null,
    acpReady: false,
    acpCommand: "pi-acp",
    acpArgs: [],
    requiresAdapterPkg: "pi-acp",
    loginCommandHint: "pi auth login",
    diagnosticMessage: "需安装标准 ACP 桥接器 pi-acp",
  },
];

export const tauriBridge: HostBridge = {
  async listAgentPresets(): Promise<AgentHealthStatus[]> {
    if (!isTauriRuntime()) return WEB_FALLBACK_PRESETS;
    return invoke<AgentHealthStatus[]>("list_agent_presets");
  },

  async probeAgentHandshake(agent: AgentHealthStatus): Promise<AgentHealthStatus> {
    if (!isTauriRuntime()) {
      return { ...agent, handshakeOk: agent.acpReady, diagnosticMessage: "Web 模拟握手" };
    }
    return invoke<AgentHealthStatus>("probe_agent_handshake", { agent });
  },

  async installAcpAdapter(packageName: string): Promise<AdapterInstallOutcome> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中安装 ACP 适配器");
    }
    return invoke<AdapterInstallOutcome>("install_acp_adapter", { packageName });
  },

  async launchCliLoginInTerminal(loginCommand: string): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中唤起终端登录");
    }
    await invoke("launch_cli_login_in_terminal", { loginCommand });
  },

  async upsertCustomAgent(agent: CustomAgentConfig): Promise<CustomAgentConfig> {
    if (!isTauriRuntime()) return agent;
    return invoke<CustomAgentConfig>("upsert_custom_agent", { agent });
  },

  async removeCustomAgent(agentId: string): Promise<boolean> {
    if (!isTauriRuntime()) return true;
    return invoke<boolean>("remove_custom_agent", { agentId });
  },

  async pickWorkspaceDirectory(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("pick_workspace_directory");
  },

  async listWorkspaces(): Promise<WorkspaceProject[]> {
    if (!isTauriRuntime()) return [];
    return invoke<WorkspaceProject[]>("list_workspaces");
  },

  async addWorkspace(rootPath: string, customName?: string): Promise<WorkspaceProject> {
    if (!isTauriRuntime()) {
      const parts = rootPath.split("/").filter(Boolean);
      return {
        id: crypto.randomUUID(),
        name: customName || parts[parts.length - 1] || "Workspace",
        rootPath,
      };
    }
    return invoke<WorkspaceProject>("add_workspace", {
      rootPath,
      customName: customName ?? null,
    });
  },

  async removeWorkspace(workspaceId: string): Promise<boolean> {
    if (!isTauriRuntime()) return true;
    return invoke<boolean>("remove_workspace", { workspaceId });
  },

  async listSavedSessions(workspaceId?: string): Promise<SavedSessionRecord[]> {
    if (!isTauriRuntime()) return [];
    return invoke<SavedSessionRecord[]>("list_saved_sessions", {
      workspaceId: workspaceId ?? null,
    });
  },

  async removeSavedSession(sessionId: string): Promise<boolean> {
    if (!isTauriRuntime()) return true;
    return invoke<boolean>("remove_saved_session", { sessionId });
  },

  async getThemePreference(): Promise<ThemePreference> {
    if (!isTauriRuntime()) {
      return (localStorage.getItem("sololab-theme") as ThemePreference) || "system";
    }
    const pref = await invoke<string>("get_theme_preference");
    if (pref === "light" || pref === "dark" || pref === "system") return pref;
    return "system";
  },

  async setThemePreference(theme: ThemePreference): Promise<void> {
    localStorage.setItem("sololab-theme", theme);
    if (!isTauriRuntime()) return;
    await invoke("set_theme_preference", { theme });
  },

  async startSession(params: StartSessionParams): Promise<ActiveSessionSummary> {
    if (!isTauriRuntime()) {
      throw new Error("请在 macOS Tauri 桌面客户端中启动真实 ACP 会话");
    }
    return invoke<ActiveSessionSummary>("start_acp_session", {
      workspaceId: params.workspaceId,
      workspaceRoot: params.workspaceRoot,
      provider: params.provider,
      title: params.title ?? null,
      autoApprove: params.autoApprove ?? false,
    });
  },

  async sendPrompt(sessionId: string, text: string): Promise<{ stopReason: string }> {
    return invoke<{ stopReason: string }>("send_acp_prompt", { sessionId, text });
  },

  async cancelPrompt(sessionId: string): Promise<void> {
    return invoke("cancel_acp_prompt", { sessionId });
  },

  async setMode(sessionId: string, modeId: string): Promise<void> {
    return invoke("set_acp_mode", { sessionId, modeId });
  },

  async setModel(sessionId: string, modelId: string): Promise<void> {
    return invoke("set_acp_model", { sessionId, modelId });
  },

  async setSessionAutoApprove(sessionId: string, enabled: boolean): Promise<void> {
    return invoke("set_session_auto_approve", { sessionId, enabled });
  },

  async resolvePermission(approvalId: string, optionId: string | null): Promise<boolean> {
    return invoke<boolean>("resolve_acp_permission", { approvalId, optionId });
  },

  async rollbackFileChange(sessionId: string, changeId: string): Promise<FileChangeRecord> {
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
    const unlisten = await listen<WorkbenchEvent>("sololab://acp-event", (ev) => {
      listener(ev.payload);
    });
    return unlisten;
  },
};
