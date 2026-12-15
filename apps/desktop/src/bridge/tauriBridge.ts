import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AgentHealthStatus,
  HostBridge,
  UnsubscribeFn,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const WEB_FALLBACK_PRESETS: AgentHealthStatus[] = [
  {
    provider: "agy",
    displayName: "Antigravity (agy)",
    cliInstalled: false,
    cliPath: null,
    cliVersion: null,
    acpReady: false,
    acpCommand: "agy",
    acpArgs: ["acp"],
    requiresAdapterPkg: null,
  },
  {
    provider: "grok",
    displayName: "Grok Build (grok)",
    cliInstalled: false,
    cliPath: null,
    cliVersion: null,
    acpReady: false,
    acpCommand: "grok",
    acpArgs: ["agent", "stdio"],
    requiresAdapterPkg: null,
  },
  {
    provider: "codex",
    displayName: "OpenAI Codex (codex)",
    cliInstalled: false,
    cliPath: null,
    cliVersion: null,
    acpReady: false,
    acpCommand: "codex-acp",
    acpArgs: [],
    requiresAdapterPkg: "@agentclientprotocol/codex-acp",
  },
  {
    provider: "pi",
    displayName: "Pi Agent (pi)",
    cliInstalled: false,
    cliPath: null,
    cliVersion: null,
    acpReady: false,
    acpCommand: "pi-acp",
    acpArgs: [],
    requiresAdapterPkg: "pi-acp",
  },
];

export const tauriBridge: HostBridge = {
  async listAgentPresets(): Promise<AgentHealthStatus[]> {
    if (!isTauriRuntime()) {
      return WEB_FALLBACK_PRESETS;
    }
    return invoke<AgentHealthStatus[]>("list_agent_presets");
  },

  async listWorkspaces(): Promise<WorkspaceProject[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invoke<WorkspaceProject[]>("list_workspaces");
  },

  async subscribeEvents(
    listener: (event: WorkbenchEvent) => void,
  ): Promise<UnsubscribeFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    const unlisten = await listen<WorkbenchEvent>("sololab://acp-event", (ev) => {
      listener(ev.payload);
    });
    return unlisten;
  },
};
