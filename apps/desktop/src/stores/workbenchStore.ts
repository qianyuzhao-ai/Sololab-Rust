import { useEffect, useState } from "react";
import type {
  AgentHealthStatus,
  HostBridge,
  WorkspaceProject,
} from "@sololab/shared-types";

export interface WorkbenchBootstrapState {
  agents: AgentHealthStatus[];
  workspaces: WorkspaceProject[];
  loading: boolean;
}

export function useWorkbenchBootstrap(bridge: HostBridge): WorkbenchBootstrapState {
  const [agents, setAgents] = useState<AgentHealthStatus[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceProject[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([bridge.listAgentPresets(), bridge.listWorkspaces()])
      .then(([loadedAgents, loadedWorkspaces]) => {
        if (!active) return;
        setAgents(loadedAgents);
        setWorkspaces(loadedWorkspaces);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bridge]);

  return { agents, workspaces, loading };
}
