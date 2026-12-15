export type BuiltinAgentId = "agy" | "grok" | "codex" | "pi";
export type AgentProviderId = BuiltinAgentId | { custom: string };

export interface AgentHealthStatus {
  provider: AgentProviderId;
  displayName: string;
  cliInstalled: boolean;
  cliPath: string | null;
  cliVersion: string | null;
  acpReady: boolean;
  acpCommand: string;
  acpArgs: string[];
  requiresAdapterPkg: string | null;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  rootPath: string;
}

export type WorkbenchEvent =
  | { type: "session_started"; session_id: string }
  | { type: "message_delta"; session_id: string; text: string }
  | { type: "thought_delta"; session_id: string; text: string }
  | {
      type: "permission_requested";
      session_id: string;
      approval_id: string;
      title: string;
    }
  | {
      type: "file_diff_recorded";
      session_id: string;
      file_path: string;
      unified_diff: string;
    };
