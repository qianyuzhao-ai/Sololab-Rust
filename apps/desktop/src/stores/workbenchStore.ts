import { useCallback, useEffect, useMemo, useReducer } from "react";
import type {
  ActiveSessionSummary,
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  FileChangeRecord,
  HostBridge,
  PendingPermissionRequest,
  PlanEntry,
  SavedSessionRecord,
  SessionModelsState,
  SessionModesState,
  ThemePreference,
  ToolCallSnapshot,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";
import {
  providerDisplayName,
  providerKey,
  type TerminalLiveOutput,
} from "@sololab/ui";

export type TimelineEntry =
  | {
      id: string;
      kind: "user";
      text: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "thought";
      messageId?: string | null;
      text: string;
      streaming: boolean;
    }
  | {
      id: string;
      kind: "assistant";
      messageId?: string | null;
      text: string;
      streaming: boolean;
    }
  | {
      id: string;
      kind: "tool";
      toolCall: ToolCallSnapshot;
    }
  | {
      id: string;
      kind: "error";
      message: string;
    };

export interface SessionViewModel {
  id: string;
  acpSessionId: string | null;
  workspaceId: string;
  cwd: string;
  provider: AgentProviderId;
  title: string;
  live: boolean;
  starting: boolean;
  runningTurn: boolean;
  autoApprove: boolean;
  modes: SessionModesState | null;
  models: SessionModelsState | null;
  availableCommands: AvailableCommandInfo[];
  planEntries: PlanEntry[];
  timeline: TimelineEntry[];
  terminals: Record<string, TerminalLiveOutput>;
  pendingPermissions: PendingPermissionRequest[];
  fileChanges: FileChangeRecord[];
  updatedAt: string;
}

export type InspectorTab = "permissions" | "diffs";

interface WorkbenchState {
  loading: boolean;
  agents: AgentHealthStatus[];
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: Record<string, SessionViewModel>;
  sessionOrder: string[];
  activeSessionId: string | null;
  selectedProvider: AgentProviderId;
  theme: ThemePreference;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  rollingBackIds: Record<string, boolean>;
  bannerError: string | null;
}

type Action =
  | {
      type: "BOOTSTRAPPED";
      agents: AgentHealthStatus[];
      workspaces: WorkspaceProject[];
      savedSessions: SavedSessionRecord[];
      theme: ThemePreference;
    }
  | { type: "SET_AGENTS"; agents: AgentHealthStatus[] }
  | { type: "UPDATE_ONE_AGENT"; agent: AgentHealthStatus }
  | { type: "SET_THEME"; theme: ThemePreference }
  | { type: "SET_SELECTED_PROVIDER"; provider: AgentProviderId }
  | { type: "SELECT_WORKSPACE"; workspaceId: string | null }
  | { type: "UPSERT_WORKSPACE"; workspace: WorkspaceProject }
  | { type: "REMOVE_WORKSPACE"; workspaceId: string }
  | { type: "SELECT_SESSION"; sessionId: string | null }
  | { type: "UPSERT_LIVE_SESSION"; summary: ActiveSessionSummary; workspaceId: string; title: string; autoApprove: boolean }
  | { type: "REMOVE_SESSION"; sessionId: string }
  | { type: "APPEND_USER_TURN"; sessionId: string; text: string }
  | { type: "SET_TURN_RUNNING"; sessionId: string; running: boolean }
  | { type: "SET_SESSION_MODE_OPTIMISTIC"; sessionId: string; modeId: string }
  | { type: "SET_SESSION_MODEL_OPTIMISTIC"; sessionId: string; modelId: string }
  | { type: "SET_SESSION_AUTO_APPROVE"; sessionId: string; enabled: boolean }
  | { type: "SET_INSPECTOR_OPEN"; open: boolean }
  | { type: "SET_INSPECTOR_TAB"; tab: InspectorTab }
  | { type: "SET_ROLLING_BACK"; changeId: string; active: boolean }
  | { type: "SET_BANNER_ERROR"; message: string | null }
  | { type: "ACP_EVENT"; event: WorkbenchEvent };

const initialState: WorkbenchState = {
  loading: true,
  agents: [],
  workspaces: [],
  activeWorkspaceId: null,
  sessions: {},
  sessionOrder: [],
  activeSessionId: null,
  selectedProvider: "agy",
  theme: "system",
  inspectorOpen: true,
  inspectorTab: "diffs",
  rollingBackIds: {},
  bannerError: null,
};

function mergeToolCall(
  prev: ToolCallSnapshot | undefined,
  incoming: ToolCallSnapshot,
): ToolCallSnapshot {
  if (!prev) return incoming;
  return {
    toolCallId: incoming.toolCallId,
    title: incoming.title ?? prev.title,
    kind: incoming.kind ?? prev.kind,
    status: incoming.status ?? prev.status,
    locations:
      incoming.locations.length > 0 ? incoming.locations : prev.locations,
    textOutput: incoming.textOutput ?? prev.textOutput,
    terminalId: incoming.terminalId ?? prev.terminalId,
    rawInput: incoming.rawInput !== undefined ? incoming.rawInput : prev.rawInput,
  };
}

function stopStreamingBlocks(timeline: TimelineEntry[]): TimelineEntry[] {
  return timeline.map((item) =>
    item.kind === "assistant" || item.kind === "thought"
      ? { ...item, streaming: false }
      : item,
  );
}

function reduceAcpEvent(state: WorkbenchState, event: WorkbenchEvent): WorkbenchState {
  const session = state.sessions[event.sessionId];
  if (!session) return state;

  const updateSession = (patch: Partial<SessionViewModel>): WorkbenchState => ({
    ...state,
    sessions: {
      ...state.sessions,
      [event.sessionId]: {
        ...session,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    },
  });

  switch (event.type) {
    case "session_initialized":
      return updateSession({
        acpSessionId: event.acpSessionId,
        live: true,
        starting: false,
        modes: event.modes ?? session.modes,
        models: event.models ?? session.models,
      });

    case "thought_delta": {
      const tl = [...session.timeline];
      const last = tl[tl.length - 1];
      if (
        last &&
        last.kind === "thought" &&
        last.streaming &&
        (!event.messageId || !last.messageId || last.messageId === event.messageId)
      ) {
        tl[tl.length - 1] = {
          ...last,
          messageId: event.messageId ?? last.messageId,
          text: last.text + event.text,
        };
      } else {
        tl.push({
          id: crypto.randomUUID(),
          kind: "thought",
          messageId: event.messageId,
          text: event.text,
          streaming: true,
        });
      }
      return updateSession({ timeline: tl });
    }

    case "message_delta": {
      const tl = session.timeline.map((item) =>
        item.kind === "thought" && item.streaming
          ? { ...item, streaming: false }
          : item,
      );
      const last = tl[tl.length - 1];
      if (
        last &&
        last.kind === "assistant" &&
        last.streaming &&
        (!event.messageId || !last.messageId || last.messageId === event.messageId)
      ) {
        tl[tl.length - 1] = {
          ...last,
          messageId: event.messageId ?? last.messageId,
          text: last.text + event.text,
        };
      } else {
        tl.push({
          id: crypto.randomUUID(),
          kind: "assistant",
          messageId: event.messageId,
          text: event.text,
          streaming: true,
        });
      }
      return updateSession({ timeline: tl });
    }

    case "user_message_delta":
      return state;

    case "tool_call_updated": {
      const tl = session.timeline.map((item) =>
        item.kind === "thought" && item.streaming
          ? { ...item, streaming: false }
          : item,
      );
      const existingIdx = tl.findIndex(
        (item) =>
          item.kind === "tool" &&
          item.toolCall.toolCallId === event.toolCall.toolCallId,
      );
      if (existingIdx >= 0) {
        const existing = tl[existingIdx];
        if (existing.kind === "tool") {
          tl[existingIdx] = {
            ...existing,
            toolCall: mergeToolCall(existing.toolCall, event.toolCall),
          };
        }
      } else {
        tl.push({
          id: `tool-${event.toolCall.toolCallId}`,
          kind: "tool",
          toolCall: event.toolCall,
        });
      }
      return updateSession({ timeline: tl });
    }

    case "plan_updated":
      return updateSession({ planEntries: event.entries });

    case "available_commands_updated":
      return updateSession({ availableCommands: event.commands });

    case "mode_changed":
      return updateSession({
        modes: session.modes
          ? { ...session.modes, currentModeId: event.modeId }
          : null,
      });

    case "permission_requested": {
      const nextState = updateSession({
        pendingPermissions: [...session.pendingPermissions, event.request],
      });
      return {
        ...nextState,
        inspectorOpen: true,
        inspectorTab: "permissions",
      };
    }

    case "permission_resolved":
      return updateSession({
        pendingPermissions: session.pendingPermissions.filter(
          (p) => p.approvalId !== event.approvalId,
        ),
      });

    case "file_diff_recorded":
      return updateSession({
        fileChanges: [event.change, ...session.fileChanges],
      });

    case "terminal_output_updated":
      return updateSession({
        terminals: {
          ...session.terminals,
          [event.terminalId]: {
            terminalId: event.terminalId,
            command: event.command,
            output: event.output,
            exitStatus: event.exitStatus,
          },
        },
      });

    case "turn_completed":
      return updateSession({
        runningTurn: false,
        timeline: stopStreamingBlocks(session.timeline),
      });

    case "session_error":
      return updateSession({
        runningTurn: false,
        timeline: [
          ...stopStreamingBlocks(session.timeline),
          {
            id: crypto.randomUUID(),
            kind: "error",
            message: event.message,
          },
        ],
      });

    case "session_closed":
      return updateSession({
        live: false,
        runningTurn: false,
        pendingPermissions: [],
        timeline: stopStreamingBlocks(session.timeline),
      });
  }
}

function reducer(state: WorkbenchState, action: Action): WorkbenchState {
  switch (action.type) {
    case "BOOTSTRAPPED": {
      const sessionsMap: Record<string, SessionViewModel> = {};
      const order: string[] = [];
      for (const rec of action.savedSessions) {
        sessionsMap[rec.id] = {
          id: rec.id,
          acpSessionId: rec.acpSessionId,
          workspaceId: rec.workspaceId,
          cwd: rec.cwd,
          provider: rec.provider,
          title: rec.title,
          live: false,
          starting: false,
          runningTurn: false,
          autoApprove: false,
          modes: null,
          models: null,
          availableCommands: [],
          planEntries: [],
          timeline: [],
          terminals: {},
          pendingPermissions: [],
          fileChanges: [],
          updatedAt: rec.updatedAt,
        };
        order.push(rec.id);
      }

      const readyAgent = action.agents.find((a) => a.acpReady);
      const firstWs = action.workspaces[0]?.id ?? null;
      const firstSess =
        order.find((id) => sessionsMap[id]?.workspaceId === firstWs) ?? null;

      return {
        ...state,
        loading: false,
        agents: action.agents,
        workspaces: action.workspaces,
        activeWorkspaceId: firstWs,
        sessions: sessionsMap,
        sessionOrder: order,
        activeSessionId: firstSess,
        selectedProvider: readyAgent?.provider ?? state.selectedProvider,
        theme: action.theme,
      };
    }

    case "SET_AGENTS": {
      const currentReady = action.agents.some(
        (a) =>
          providerKey(a.provider) === providerKey(state.selectedProvider) &&
          a.acpReady,
      );
      const fallbackReady = action.agents.find((a) => a.acpReady);
      return {
        ...state,
        agents: action.agents,
        selectedProvider:
          currentReady || !fallbackReady
            ? state.selectedProvider
            : fallbackReady.provider,
      };
    }

    case "UPDATE_ONE_AGENT":
      return {
        ...state,
        agents: state.agents.map((a) =>
          providerKey(a.provider) === providerKey(action.agent.provider)
            ? action.agent
            : a,
        ),
      };

    case "SET_THEME":
      return { ...state, theme: action.theme };

    case "SET_SELECTED_PROVIDER":
      return { ...state, selectedProvider: action.provider };

    case "SELECT_WORKSPACE": {
      const matchingSession =
        state.sessionOrder.find(
          (id) => state.sessions[id]?.workspaceId === action.workspaceId,
        ) ?? null;
      return {
        ...state,
        activeWorkspaceId: action.workspaceId,
        activeSessionId: matchingSession,
      };
    }

    case "UPSERT_WORKSPACE": {
      const exists = state.workspaces.some((w) => w.id === action.workspace.id);
      const nextWorkspaces = exists
        ? state.workspaces.map((w) =>
            w.id === action.workspace.id ? action.workspace : w,
          )
        : [...state.workspaces, action.workspace];
      return {
        ...state,
        workspaces: nextWorkspaces,
        activeWorkspaceId: action.workspace.id,
      };
    }

    case "REMOVE_WORKSPACE": {
      const nextWorkspaces = state.workspaces.filter(
        (w) => w.id !== action.workspaceId,
      );
      const nextSessions: Record<string, SessionViewModel> = {};
      const nextOrder: string[] = [];
      for (const id of state.sessionOrder) {
        const s = state.sessions[id];
        if (s && s.workspaceId !== action.workspaceId) {
          nextSessions[id] = s;
          nextOrder.push(id);
        }
      }
      const nextActiveWs =
        state.activeWorkspaceId === action.workspaceId
          ? (nextWorkspaces[0]?.id ?? null)
          : state.activeWorkspaceId;
      const nextActiveSession =
        state.activeSessionId && nextSessions[state.activeSessionId]
          ? state.activeSessionId
          : (nextOrder.find(
              (id) => nextSessions[id]?.workspaceId === nextActiveWs,
            ) ?? null);

      return {
        ...state,
        workspaces: nextWorkspaces,
        sessions: nextSessions,
        sessionOrder: nextOrder,
        activeWorkspaceId: nextActiveWs,
        activeSessionId: nextActiveSession,
      };
    }

    case "SELECT_SESSION": {
      const target = action.sessionId ? state.sessions[action.sessionId] : null;
      return {
        ...state,
        activeSessionId: action.sessionId,
        activeWorkspaceId: target ? target.workspaceId : state.activeWorkspaceId,
      };
    }

    case "UPSERT_LIVE_SESSION": {
      const id = action.summary.sessionId;
      const existing = state.sessions[id];
      const vm: SessionViewModel = {
        id,
        acpSessionId: action.summary.acpSessionId,
        workspaceId: action.workspaceId,
        cwd: action.summary.cwd,
        provider: action.summary.provider,
        title: action.title,
        live: true,
        starting: false,
        runningTurn: existing?.runningTurn ?? false,
        autoApprove: action.autoApprove,
        modes: action.summary.modes ?? existing?.modes ?? null,
        models: action.summary.models ?? existing?.models ?? null,
        availableCommands: existing?.availableCommands ?? [],
        planEntries: existing?.planEntries ?? [],
        timeline: existing?.timeline ?? [],
        terminals: existing?.terminals ?? {},
        pendingPermissions: existing?.pendingPermissions ?? [],
        fileChanges: existing?.fileChanges ?? [],
        updatedAt: new Date().toISOString(),
      };
      const nextOrder = state.sessionOrder.includes(id)
        ? state.sessionOrder
        : [id, ...state.sessionOrder];
      return {
        ...state,
        sessions: { ...state.sessions, [id]: vm },
        sessionOrder: nextOrder,
        activeSessionId: id,
        activeWorkspaceId: action.workspaceId,
      };
    }

    case "REMOVE_SESSION": {
      const nextSessions = { ...state.sessions };
      delete nextSessions[action.sessionId];
      const nextOrder = state.sessionOrder.filter((id) => id !== action.sessionId);
      const nextActive =
        state.activeSessionId === action.sessionId
          ? (nextOrder.find(
              (id) =>
                nextSessions[id]?.workspaceId === state.activeWorkspaceId,
            ) ?? null)
          : state.activeSessionId;
      return {
        ...state,
        sessions: nextSessions,
        sessionOrder: nextOrder,
        activeSessionId: nextActive,
      };
    }

    case "APPEND_USER_TURN": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      const isFirstUserTurn = !s.timeline.some((t) => t.kind === "user");
      const autoTitle = isFirstUserTurn
        ? action.text.trim().split("\n")[0].slice(0, 38) || s.title
        : s.title;

      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            title: autoTitle,
            runningTurn: true,
            timeline: [
              ...s.timeline,
              {
                id: crypto.randomUUID(),
                kind: "user",
                text: action.text,
                createdAt: new Date().toISOString(),
              },
            ],
            updatedAt: new Date().toISOString(),
          },
        },
      };
    }

    case "SET_TURN_RUNNING": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            runningTurn: action.running,
            timeline: action.running
              ? s.timeline
              : stopStreamingBlocks(s.timeline),
          },
        },
      };
    }

    case "SET_SESSION_MODE_OPTIMISTIC": {
      const s = state.sessions[action.sessionId];
      if (!s || !s.modes) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            modes: { ...s.modes, currentModeId: action.modeId },
          },
        },
      };
    }

    case "SET_SESSION_MODEL_OPTIMISTIC": {
      const s = state.sessions[action.sessionId];
      if (!s || !s.models) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            models: { ...s.models, currentModelId: action.modelId },
          },
        },
      };
    }

    case "SET_SESSION_AUTO_APPROVE": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: { ...s, autoApprove: action.enabled },
        },
      };
    }

    case "SET_INSPECTOR_OPEN":
      return { ...state, inspectorOpen: action.open };

    case "SET_INSPECTOR_TAB":
      return { ...state, inspectorTab: action.tab, inspectorOpen: true };

    case "SET_ROLLING_BACK":
      return {
        ...state,
        rollingBackIds: {
          ...state.rollingBackIds,
          [action.changeId]: action.active,
        },
      };

    case "SET_BANNER_ERROR":
      return { ...state, bannerError: action.message };

    case "ACP_EVENT":
      return reduceAcpEvent(state, action.event);
  }
}

function applyDocumentTheme(theme: ThemePreference) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
}

export function useWorkbenchController(bridge: HostBridge) {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    applyDocumentTheme(state.theme);
  }, [state.theme]);

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    void bridge
      .subscribeEvents((ev) => {
        if (mounted) {
          dispatch({ type: "ACP_EVENT", event: ev });
        }
      })
      .then((unsub) => {
        if (mounted) {
          unsubscribe = unsub;
        } else {
          unsub();
        }
      });

    Promise.all([
      bridge.listAgentPresets(),
      bridge.listWorkspaces(),
      bridge.listSavedSessions(),
      bridge.getThemePreference(),
    ])
      .then(([agents, workspaces, savedSessions, theme]) => {
        if (!mounted) return;
        applyDocumentTheme(theme);
        dispatch({
          type: "BOOTSTRAPPED",
          agents,
          workspaces,
          savedSessions,
          theme,
        });
      })
      .catch((err) => {
        if (!mounted) return;
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [bridge]);

  const refreshAgents = useCallback(async () => {
    const agents = await bridge.listAgentPresets();
    dispatch({ type: "SET_AGENTS", agents });
    return agents;
  }, [bridge]);

  const updateOneAgent = useCallback((agent: AgentHealthStatus) => {
    dispatch({ type: "UPDATE_ONE_AGENT", agent });
  }, []);

  const setTheme = useCallback(
    async (theme: ThemePreference) => {
      applyDocumentTheme(theme);
      dispatch({ type: "SET_THEME", theme });
      await bridge.setThemePreference(theme);
    },
    [bridge],
  );

  const pickAndAddWorkspace = useCallback(async () => {
    try {
      const picked = await bridge.pickWorkspaceDirectory();
      if (!picked) return null;
      const ws = await bridge.addWorkspace(picked);
      dispatch({ type: "UPSERT_WORKSPACE", workspace: ws });
      return ws;
    } catch (err) {
      dispatch({
        type: "SET_BANNER_ERROR",
        message: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }, [bridge]);

  const addWorkspaceByPath = useCallback(
    async (rootPath: string) => {
      const trimmed = rootPath.trim();
      if (!trimmed) return null;
      try {
        const ws = await bridge.addWorkspace(trimmed);
        dispatch({ type: "UPSERT_WORKSPACE", workspace: ws });
        return ws;
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },
    [bridge],
  );

  const removeWorkspace = useCallback(
    async (workspaceId: string) => {
      await bridge.removeWorkspace(workspaceId);
      dispatch({ type: "REMOVE_WORKSPACE", workspaceId });
    },
    [bridge],
  );

  const selectWorkspace = useCallback((workspaceId: string | null) => {
    dispatch({ type: "SELECT_WORKSPACE", workspaceId });
  }, []);

  const setSelectedProvider = useCallback((provider: AgentProviderId) => {
    dispatch({ type: "SET_SELECTED_PROVIDER", provider });
  }, []);

  const activeWorkspace = useMemo(
    () =>
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? null,
    [state.workspaces, state.activeWorkspaceId],
  );

  const activeSession = useMemo(
    () => (state.activeSessionId ? state.sessions[state.activeSessionId] ?? null : null),
    [state.sessions, state.activeSessionId],
  );

  const createNewSession = useCallback(
    async (
      providerOverride?: AgentProviderId,
      autoApprove = false,
      workspaceIdOverride?: string,
    ) => {
      const targetWorkspace = workspaceIdOverride
        ? (state.workspaces.find((w) => w.id === workspaceIdOverride) ??
          activeWorkspace)
        : activeWorkspace;

      if (!targetWorkspace) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: "请先在左侧添加或选择一个项目工作区目录",
        });
        return null;
      }

      const provider = providerOverride ?? state.selectedProvider;
      const title = `${providerDisplayName(provider)} 会话`;

      try {
        dispatch({ type: "SET_BANNER_ERROR", message: null });
        const summary = await bridge.startSession({
          workspaceId: targetWorkspace.id,
          workspaceRoot: targetWorkspace.rootPath,
          provider,
          title,
          autoApprove,
        });
        dispatch({
          type: "UPSERT_LIVE_SESSION",
          summary,
          workspaceId: targetWorkspace.id,
          title,
          autoApprove,
        });
        return summary;
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },
    [activeWorkspace, bridge, state.selectedProvider, state.workspaces],
  );

  const selectSession = useCallback((sessionId: string | null) => {
    dispatch({ type: "SELECT_SESSION", sessionId });
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      await bridge.removeSavedSession(sessionId);
      dispatch({ type: "REMOVE_SESSION", sessionId });
    },
    [bridge],
  );

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      let targetSessionId = activeSession?.live ? activeSession.id : null;
      if (!targetSessionId) {
        const providerToUse = activeSession?.provider ?? state.selectedProvider;
        const created = await createNewSession(
          providerToUse,
          activeSession?.autoApprove ?? false,
        );
        if (!created) return;
        targetSessionId = created.sessionId;
      }

      dispatch({
        type: "APPEND_USER_TURN",
        sessionId: targetSessionId,
        text,
      });

      try {
        await bridge.sendPrompt(targetSessionId, text);
      } catch (err) {
        dispatch({
          type: "SET_TURN_RUNNING",
          sessionId: targetSessionId,
          running: false,
        });
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [activeSession, bridge, createNewSession, state.selectedProvider],
  );

  const cancelTurn = useCallback(async () => {
    if (!activeSession?.live) return;
    await bridge.cancelPrompt(activeSession.id);
    dispatch({
      type: "SET_TURN_RUNNING",
      sessionId: activeSession.id,
      running: false,
    });
  }, [activeSession, bridge]);

  const changeMode = useCallback(
    async (modeId: string) => {
      if (!activeSession?.live) return;
      dispatch({
        type: "SET_SESSION_MODE_OPTIMISTIC",
        sessionId: activeSession.id,
        modeId,
      });
      try {
        await bridge.setMode(activeSession.id, modeId);
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [activeSession, bridge],
  );

  const changeModel = useCallback(
    async (modelId: string) => {
      if (!activeSession?.live) return;
      dispatch({
        type: "SET_SESSION_MODEL_OPTIMISTIC",
        sessionId: activeSession.id,
        modelId,
      });
      try {
        await bridge.setModel(activeSession.id, modelId);
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [activeSession, bridge],
  );

  const toggleAutoApprove = useCallback(
    async (enabled: boolean) => {
      if (!activeSession) return;
      dispatch({
        type: "SET_SESSION_AUTO_APPROVE",
        sessionId: activeSession.id,
        enabled,
      });
      if (activeSession.live) {
        await bridge.setSessionAutoApprove(activeSession.id, enabled);
      }
    },
    [activeSession, bridge],
  );

  const resolvePermission = useCallback(
    async (approvalId: string, optionId: string | null) => {
      await bridge.resolvePermission(approvalId, optionId);
    },
    [bridge],
  );

  const rollbackChange = useCallback(
    async (sessionId: string, changeId: string) => {
      dispatch({ type: "SET_ROLLING_BACK", changeId, active: true });
      try {
        await bridge.rollbackFileChange(sessionId, changeId);
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        dispatch({ type: "SET_ROLLING_BACK", changeId, active: false });
      }
    },
    [bridge],
  );

  const orderedSessions = useMemo(
    () =>
      state.sessionOrder
        .map((id) => state.sessions[id])
        .filter((s): s is SessionViewModel => Boolean(s)),
    [state.sessionOrder, state.sessions],
  );

  const allPendingPermissions = useMemo(
    () => orderedSessions.flatMap((s) => s.pendingPermissions),
    [orderedSessions],
  );

  return {
    ...state,
    activeWorkspace,
    activeSession,
    orderedSessions,
    allPendingPermissions,
    refreshAgents,
    updateOneAgent,
    setTheme,
    setSelectedProvider,
    pickAndAddWorkspace,
    addWorkspaceByPath,
    removeWorkspace,
    selectWorkspace,
    createNewSession,
    selectSession,
    deleteSession,
    sendPrompt,
    cancelTurn,
    changeMode,
    changeModel,
    toggleAutoApprove,
    resolvePermission,
    rollbackChange,
    setInspectorOpen: (open: boolean) =>
      dispatch({ type: "SET_INSPECTOR_OPEN", open }),
    setInspectorTab: (tab: InspectorTab) =>
      dispatch({ type: "SET_INSPECTOR_TAB", tab }),
    clearBannerError: () => dispatch({ type: "SET_BANNER_ERROR", message: null }),
  };
}
