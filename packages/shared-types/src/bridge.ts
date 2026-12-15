import type {
  AgentHealthStatus,
  WorkbenchEvent,
  WorkspaceProject,
} from "./protocol";

export type UnsubscribeFn = () => void;

/**
 * Platform-agnostic host communication contract.
 * `apps/desktop` implements this over Tauri IPC; other future clients can implement
 * this over WebSocket, FFI, or Mock transport without changing `@sololab/ui`.
 */
export interface HostBridge {
  listAgentPresets(): Promise<AgentHealthStatus[]>;
  listWorkspaces(): Promise<WorkspaceProject[]>;
  subscribeEvents(listener: (event: WorkbenchEvent) => void): Promise<UnsubscribeFn>;
}
