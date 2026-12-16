import { useCallback, useEffect, useMemo, useReducer } from "react";
import type {
  ActiveSessionSummary,
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  ContextUsageSnapshot,
  FileChangeRecord,
  HostBridge,
  PendingPermissionRequest,
  PromptAttachment,
  PlanEntry,
  SavedSessionRecord,
  SessionModelsState,
  SessionModesState,
  ThemePreference,
  ThinkingEffortLevel,
  ToolCallSnapshot,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";
import {
  providerDisplayName,
  providerKey,
  type TerminalLiveOutput,
  type TimelineEntry,
} from "@sololab/ui";

export type { TimelineEntry } from "@sololab/ui";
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
  stopReason?: string;
  autoApprove: boolean;
  thinkingEffort: ThinkingEffortLevel;
  contextUsage: ContextUsageSnapshot | null;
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

export type InspectorTab =
  "diffs" | "terminals" | "permissions" | "browser" | "launcher";

interface WorkbenchState {
  loading: boolean;
  agents: AgentHealthStatus[];
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: Record<string, SessionViewModel>;
  sessionOrder: string[];
  activeSessionId: string | null;
  selectedProvider: AgentProviderId;
  defaultThinkingEffort: ThinkingEffortLevel;
  theme: ThemePreference;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  focusedDiffChangeId: string | null;
  focusedTerminalId: string | null;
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
  | {
      type: "SET_THINKING_EFFORT";
      sessionId: string | null;
      effort: ThinkingEffortLevel;
    }
  | { type: "SELECT_WORKSPACE"; workspaceId: string | null }
  | { type: "UPSERT_WORKSPACE"; workspace: WorkspaceProject }
  | { type: "REMOVE_WORKSPACE"; workspaceId: string }
  | { type: "SELECT_SESSION"; sessionId: string | null }
  | {
      type: "UPSERT_LIVE_SESSION";
      summary: ActiveSessionSummary;
      workspaceId: string;
      title: string;
      autoApprove: boolean;
    }
  | { type: "REMOVE_SESSION"; sessionId: string }
  | {
      type: "APPEND_USER_TURN";
      sessionId: string;
      text: string;
      attachments?: string[];
    }
  | { type: "SET_TURN_RUNNING"; sessionId: string; running: boolean }
  | { type: "SET_SESSION_MODE_OPTIMISTIC"; sessionId: string; modeId: string }
  | { type: "SET_SESSION_MODEL_OPTIMISTIC"; sessionId: string; modelId: string }
  | { type: "SET_SESSION_AUTO_APPROVE"; sessionId: string; enabled: boolean }
  | {
      type: "ANSWER_QUESTION";
      sessionId: string;
      questionId: string;
      optionId: string;
      customNote?: string;
    }
  | { type: "DISMISS_NOTICE"; sessionId: string; noticeId: string }
  | { type: "SET_INSPECTOR_OPEN"; open: boolean }
  | { type: "SET_INSPECTOR_TAB"; tab: InspectorTab }
  | { type: "FOCUS_DIFF_IN_INSPECTOR"; changeId: string | null }
  | { type: "FOCUS_TERMINAL_IN_INSPECTOR"; terminalId: string | null }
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
  defaultThinkingEffort: "high",
  theme: "light",
  inspectorOpen: false,
  inspectorTab: "launcher",
  focusedDiffChangeId: null,
  focusedTerminalId: null,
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
    rawInput:
      incoming.rawInput !== undefined ? incoming.rawInput : prev.rawInput,
    cwd: incoming.cwd ?? prev.cwd,
    durationMs: incoming.durationMs ?? prev.durationMs,
    fileChangeId: incoming.fileChangeId ?? prev.fileChangeId,
    additions: incoming.additions ?? prev.additions,
    deletions: incoming.deletions ?? prev.deletions,
    autoReview: incoming.autoReview ?? prev.autoReview,
  };
}

function stopStreamingBlocks(timeline: TimelineEntry[]): TimelineEntry[] {
  return timeline.map((item) =>
    item.kind === "assistant" || item.kind === "thought"
      ? { ...item, streaming: false }
      : item,
  );
}

function reduceAcpEvent(
  state: WorkbenchState,
  event: WorkbenchEvent,
): WorkbenchState {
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
        (!event.messageId ||
          !last.messageId ||
          last.messageId === event.messageId)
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
        (!event.messageId ||
          !last.messageId ||
          last.messageId === event.messageId)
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

    case "permission_requested":
      if (
        session.timeline.some(
          (e) =>
            e.kind === "approval" && e.approvalId === event.request.approvalId,
        )
      )
        return state;
      return updateSession({
        timeline: [
          ...session.timeline,
          {
            id: "approval-" + event.request.approvalId,
            kind: "approval",
            approvalId: event.request.approvalId,
          },
        ],
        pendingPermissions: [...session.pendingPermissions, event.request],
      });

    case "permission_resolved": {
      const request = session.pendingPermissions.find(
        (p) => p.approvalId === event.approvalId,
      );
      if (!request) return state;
      const outcome = event.outcome;
      const selected =
        outcome.outcome === "selected"
          ? request.options.find((o) => o.optionId === outcome.optionId)
          : null;
      const decision = selected ? "已选择 · " + selected.name : "授权已取消";
      const timeline = session.timeline.map((e) =>
        e.kind === "approval" && e.approvalId === event.approvalId
          ? { ...e, decision }
          : e,
      );
      if (
        !timeline.some(
          (e) => e.kind === "approval" && e.approvalId === event.approvalId,
        )
      ) {
        timeline.push({
          id: "approval-" + event.approvalId,
          kind: "approval",
          approvalId: event.approvalId,
          decision,
        });
      }
      return updateSession({
        timeline,
        pendingPermissions: session.pendingPermissions.filter(
          (p) => p.approvalId !== event.approvalId,
        ),
      });
    }
    case "file_diff_recorded": {
      const nextChanges = [event.change, ...session.fileChanges];
      // Never attach a later write to every historical edit of the same path.
      const tl = [...session.timeline];
      for (let i = tl.length - 1; i >= 0; i--) {
        const item = tl[i];
        if (item.kind === "user") break;
        if (
          item.kind !== "tool" ||
          !["edit", "move", "delete"].includes(item.toolCall.kind ?? "edit")
        )
          continue;
        if (
          !item.toolCall.locations.some(
            (l) =>
              event.change.filePath === l.path ||
              event.change.filePath.endsWith("/" + l.path) ||
              l.path.endsWith("/" + event.change.filePath),
          )
        )
          continue;
        tl[i] = {
          ...item,
          toolCall: {
            ...item.toolCall,
            kind: item.toolCall.kind ?? "edit",
            fileChangeId: event.change.id,
            additions: event.change.additions,
            deletions: event.change.deletions,
          },
        };
        break;
      }
      return updateSession({
        fileChanges: nextChanges,
        timeline: tl,
      });
    }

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

    case "usage_updated":
      return updateSession({ contextUsage: event.usage });

    case "session_title_updated":
      return updateSession({ title: event.title });

    case "turn_completed": {
      const timeline = stopStreamingBlocks(session.timeline);
      for (let i = timeline.length - 1; i >= 0; i--) {
        const item = timeline[i];
        if (item.kind === "user") break;
        if (item.kind === "assistant") {
          timeline[i] = {
            ...item,
            stopped: event.stopReason === "cancelled",
            model: session.models?.availableModels.find(
              (m) => m.modelId === session.models?.currentModelId,
            )?.name,
          };
          break;
        }
      }
      return updateSession({
        stopReason: event.stopReason,
        runningTurn: false,
        timeline,
      });
    }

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
          thinkingEffort: "medium",
          contextUsage: null,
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

      return {
        ...state,
        loading: false,
        agents: action.agents,
        workspaces: action.workspaces,
        activeWorkspaceId: firstWs,
        sessions: sessionsMap,
        sessionOrder: order,
        activeSessionId: null,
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

    case "SET_SELECTED_PROVIDER": {
      return { ...state, selectedProvider: action.provider };
    }

    case "SET_THINKING_EFFORT": {
      if (action.sessionId && state.sessions[action.sessionId]) {
        const s = state.sessions[action.sessionId];
        return {
          ...state,
          defaultThinkingEffort: action.effort,
          sessions: {
            ...state.sessions,
            [action.sessionId]: { ...s, thinkingEffort: action.effort },
          },
        };
      }
      return { ...state, defaultThinkingEffort: action.effort };
    }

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
          : null;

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
        activeWorkspaceId: target
          ? target.workspaceId
          : state.activeWorkspaceId,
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
        thinkingEffort: existing?.thinkingEffort ?? state.defaultThinkingEffort,
        contextUsage: existing?.contextUsage ?? null,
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
      const withoutId = state.sessionOrder.filter((sid) => sid !== id);
      const nextOrder = [id, ...withoutId];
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
      const nextOrder = state.sessionOrder.filter(
        (id) => id !== action.sessionId,
      );
      const nextActive =
        state.activeSessionId === action.sessionId
          ? (nextOrder.find(
              (id) => nextSessions[id]?.workspaceId === state.activeWorkspaceId,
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
            stopReason: undefined,
            timeline: [
              ...s.timeline,
              {
                id: crypto.randomUUID(),
                kind: "user",
                text: action.text,
                attachments: action.attachments,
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
      if (!s?.modes) return state;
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
      if (!s?.models) return state;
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

    case "ANSWER_QUESTION": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            timeline: s.timeline.map((item) =>
              item.kind === "question" &&
              item.request.questionId === action.questionId
                ? {
                    ...item,
                    request: {
                      ...item.request,
                      selectedOptionId: action.optionId,
                      customNote: action.customNote,
                    },
                  }
                : item,
            ),
          },
        },
      };
    }

    case "DISMISS_NOTICE": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            timeline: s.timeline.filter(
              (item) =>
                !(item.kind === "notice" && item.notice.id === action.noticeId),
            ),
          },
        },
      };
    }

    case "SET_INSPECTOR_OPEN":
      return { ...state, inspectorOpen: action.open };

    case "SET_INSPECTOR_TAB":
      return { ...state, inspectorTab: action.tab, inspectorOpen: true };

    case "FOCUS_DIFF_IN_INSPECTOR":
      return {
        ...state,
        inspectorOpen: true,
        inspectorTab: "diffs",
        focusedDiffChangeId: action.changeId,
      };

    case "FOCUS_TERMINAL_IN_INSPECTOR":
      return {
        ...state,
        inspectorOpen: true,
        inspectorTab: "terminals",
        focusedTerminalId: action.terminalId,
      };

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
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = theme === "dark" || (theme === "system" && prefersDark);

  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
  root.classList.toggle("dark", isDark);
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
      .catch(() => {
        if (!mounted) return;
        applyDocumentTheme("light");
        dispatch({
          type: "BOOTSTRAPPED",
          agents: [],
          workspaces: [],
          savedSessions: [],
          theme: "light",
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
      try {
        await bridge.setThemePreference(theme);
      } catch {
        // Ignore in browser-only preview
      }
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
    () =>
      state.activeSessionId
        ? (state.sessions[state.activeSessionId] ?? null)
        : null,
    [state.sessions, state.activeSessionId],
  );

  const setThinkingEffort = useCallback(
    (effort: ThinkingEffortLevel) => {
      dispatch({
        type: "SET_THINKING_EFFORT",
        sessionId: activeSession?.id ?? null,
        effort,
      });
    },
    [activeSession?.id],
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
          message: "请先在左侧添加或选择一个本地项目目录",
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
    async (
      rawText: string,
      files: PromptAttachment[] = [],
      onTarget?: (id: string) => void,
    ) => {
      const attachments = files.map((file) => file.name);
      const text = rawText.trim();
      if (!text && !files.length) return false;

      let targetSessionId = activeSession?.live ? activeSession.id : null;
      if (!targetSessionId) {
        const providerToUse = activeSession?.provider ?? state.selectedProvider;
        const created = await createNewSession(
          providerToUse,
          activeSession?.autoApprove ?? false,
        );
        if (!created) return false;
        targetSessionId = created.sessionId;
        onTarget?.(targetSessionId);
      }

      dispatch({
        type: "APPEND_USER_TURN",
        sessionId: targetSessionId,
        text,
        attachments,
      });

      try {
        await bridge.sendPrompt(targetSessionId, text, files);
        return true;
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
        return false;
      }
    },
    [activeSession, bridge, createNewSession, state.selectedProvider],
  );

  const cancelTurn = useCallback(async () => {
    if (!activeSession) return;
    if (!activeSession.live) return;
    // Acknowledging the cancellation request does not finish the ACP turn.
    await bridge.cancelPrompt(activeSession.id);
  }, [activeSession, bridge]);

  const changeMode = useCallback(
    async (modeId: string) => {
      if (!activeSession) return;
      dispatch({
        type: "SET_SESSION_MODE_OPTIMISTIC",
        sessionId: activeSession.id,
        modeId,
      });
      if (!activeSession.live) return;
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
      if (!activeSession) return;
      dispatch({
        type: "SET_SESSION_MODEL_OPTIMISTIC",
        sessionId: activeSession.id,
        modelId,
      });
      if (!activeSession.live) return;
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
      const ok = await bridge.resolvePermission(approvalId, optionId);
      if (!ok) throw Error("授权已失效，请刷新任务状态");
    },
    [bridge],
  );

  const answerQuestion = useCallback(
    (questionId: string, optionId: string, customNote?: string) => {
      if (!activeSession) return;
      dispatch({
        type: "ANSWER_QUESTION",
        sessionId: activeSession.id,
        questionId,
        optionId,
        customNote,
      });
    },
    [activeSession],
  );

  const dismissNotice = useCallback(
    (noticeId: string) => {
      if (!activeSession) return;
      dispatch({
        type: "DISMISS_NOTICE",
        sessionId: activeSession.id,
        noticeId,
      });
    },
    [activeSession],
  );

  const jumpToDiff = useCallback(
    (filePath: string, changeId?: string | null) => {
      const cleanPath = filePath.split(":")[0].split("#")[0];
      const changes = activeSession?.fileChanges ?? [];
      const matched =
        (changeId ? changes.find((c) => c.id === changeId) : undefined) ??
        changes.find(
          (c) =>
            c.filePath === cleanPath ||
            c.filePath.endsWith(cleanPath) ||
            cleanPath.endsWith(c.filePath),
        ) ??
        changes[0];
      dispatch({
        type: "FOCUS_DIFF_IN_INSPECTOR",
        changeId: matched?.id ?? changeId ?? null,
      });
    },
    [activeSession?.fileChanges],
  );

  const openTerminalInInspector = useCallback((terminalId: string) => {
    dispatch({ type: "FOCUS_TERMINAL_IN_INSPECTOR", terminalId });
  }, []);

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
    setThinkingEffort,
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
    answerQuestion,
    dismissNotice,
    jumpToDiff,
    openTerminalInInspector,
    rollbackChange,
    setInspectorOpen: (open: boolean) =>
      dispatch({ type: "SET_INSPECTOR_OPEN", open }),
    setInspectorTab: (tab: InspectorTab) =>
      dispatch({ type: "SET_INSPECTOR_TAB", tab }),
    clearBannerError: () =>
      dispatch({ type: "SET_BANNER_ERROR", message: null }),
  };
}
