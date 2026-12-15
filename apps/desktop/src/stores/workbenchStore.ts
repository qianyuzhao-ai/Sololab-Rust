import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type {
  ActiveSessionSummary,
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  ContextUsageSnapshot,
  ElicitationQuestionRequest,
  FileChangeRecord,
  HostBridge,
  MultimodalStreamItem,
  PendingPermissionRequest,
  PlanEntry,
  SavedSessionRecord,
  SessionModelsState,
  SessionModesState,
  StreamNoticeInfo,
  SubagentProgressInfo,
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
} from "@sololab/ui";
import {
  MOCK_ASSISTANT_MARKDOWN,
  MOCK_COMMANDS,
  MOCK_EDIT_TOOL_1,
  MOCK_EDIT_TOOL_2,
  MOCK_ERROR_NOTICE,
  MOCK_EXPLORATION_TOOLS,
  MOCK_FILE_CHANGES,
  MOCK_MEDIA_ITEMS,
  MOCK_MODELS,
  MOCK_MODES,
  MOCK_PERMISSION,
  MOCK_PLAN_ENTRIES,
  MOCK_QUESTION,
  MOCK_RETRY_NOTICE,
  MOCK_SHOWCASE_SESSION_ID,
  MOCK_SHOWCASE_WORKSPACE_ID,
  MOCK_SUBAGENT,
  MOCK_TERMINAL_ID,
  MOCK_TERMINAL_OUTPUT,
  MOCK_TERMINAL_TOOL,
  MOCK_THOUGHT_TEXT,
  MOCK_USAGE,
} from "../mocks/streamingShowcase";

export type TimelineEntry =
  | {
      id: string;
      kind: "user";
      text: string;
      attachments?: string[];
      createdAt: string;
    }
  | {
      id: string;
      kind: "thought";
      messageId?: string | null;
      text: string;
      streaming: boolean;
      durationSeconds?: number | null;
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
      kind: "subagent";
      subagent: SubagentProgressInfo;
    }
  | {
      id: string;
      kind: "divider";
      dividerKind: "compaction" | "guardian";
      title: string;
      meta?: string;
      inProgress?: boolean;
    }
  | {
      id: string;
      kind: "media";
      items: MultimodalStreamItem[];
    }
  | {
      id: string;
      kind: "question";
      request: ElicitationQuestionRequest;
    }
  | {
      id: string;
      kind: "notice";
      notice: StreamNoticeInfo;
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
  isMockShowcase?: boolean;
  live: boolean;
  starting: boolean;
  runningTurn: boolean;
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

export type InspectorTab = "diffs" | "terminals" | "permissions" | "launcher";

function buildFullMockShowcaseSession(
  provider: AgentProviderId = "agy",
): SessionViewModel {
  return {
    id: MOCK_SHOWCASE_SESSION_ID,
    acpSessionId: "mock-acp-session",
    workspaceId: MOCK_SHOWCASE_WORKSPACE_ID,
    cwd: "/Users/qianyu/Developer/Sololab-Rust",
    provider,
    title: "修复非守护子代理回合收束与终端增量合并",
    isMockShowcase: true,
    live: true,
    starting: false,
    runningTurn: false,
    autoApprove: false,
    thinkingEffort: "high",
    contextUsage: MOCK_USAGE,
    modes: MOCK_MODES,
    models: MOCK_MODELS,
    availableCommands: MOCK_COMMANDS,
    planEntries: MOCK_PLAN_ENTRIES,
    timeline: [
      {
        id: "mock-tl-user",
        kind: "user",
        text: "帮我排查一下 session/prompt 在后台子代理运行时提前结束的问题，并补齐终端流式输出的增量合并测试。",
        attachments: ["session.rs:88-116", "transport.rs"],
        createdAt: "2026-12-16T01:44:00Z",
      },
      {
        id: "mock-tl-thought",
        kind: "thought",
        text: MOCK_THOUGHT_TEXT,
        streaming: false,
        durationSeconds: 6,
      },
      ...MOCK_EXPLORATION_TOOLS.map((tc) => ({
        id: `tool-${tc.toolCallId}`,
        kind: "tool" as const,
        toolCall: tc,
      })),
      {
        id: "mock-tl-subagent",
        kind: "subagent",
        subagent: MOCK_SUBAGENT,
      },
      {
        id: "mock-tl-guardian",
        kind: "divider",
        dividerKind: "guardian",
        title: "Guardian Review · 自动安全评估通过",
        meta: "Risk: low · Scope: workspace-write",
      },
      {
        id: `tool-${MOCK_EDIT_TOOL_1.toolCallId}`,
        kind: "tool",
        toolCall: MOCK_EDIT_TOOL_1,
      },
      {
        id: `tool-${MOCK_EDIT_TOOL_2.toolCallId}`,
        kind: "tool",
        toolCall: MOCK_EDIT_TOOL_2,
      },
      {
        id: `tool-${MOCK_TERMINAL_TOOL.toolCallId}`,
        kind: "tool",
        toolCall: MOCK_TERMINAL_TOOL,
      },
      {
        id: "mock-tl-compaction",
        kind: "divider",
        dividerKind: "compaction",
        title: "上下文已自动压缩（48.2k → 11.4k tokens · 摘要已保留）",
      },
      {
        id: "mock-tl-retry",
        kind: "notice",
        notice: MOCK_RETRY_NOTICE,
      },
      {
        id: "mock-tl-assistant",
        kind: "assistant",
        text: MOCK_ASSISTANT_MARKDOWN,
        streaming: false,
      },
      {
        id: "mock-tl-media",
        kind: "media",
        items: MOCK_MEDIA_ITEMS,
      },
      {
        id: "mock-tl-question",
        kind: "question",
        request: MOCK_QUESTION,
      },
    ],
    terminals: {
      [MOCK_TERMINAL_ID]: MOCK_TERMINAL_OUTPUT,
    },
    pendingPermissions: [MOCK_PERMISSION],
    fileChanges: MOCK_FILE_CHANGES,
    updatedAt: "2026-12-16T01:46:00Z",
  };
}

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
  | { type: "SET_THINKING_EFFORT"; sessionId: string | null; effort: ThinkingEffortLevel }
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
  | { type: "PATCH_SESSION"; sessionId: string; patch: Partial<SessionViewModel> }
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
  | { type: "TOGGLE_MOCK_ERROR_NOTICE" }
  | { type: "RESET_MOCK_SHOWCASE"; emptyForReplay?: boolean }
  | { type: "SET_INSPECTOR_OPEN"; open: boolean }
  | { type: "SET_INSPECTOR_TAB"; tab: InspectorTab }
  | { type: "FOCUS_DIFF_IN_INSPECTOR"; changeId: string | null }
  | { type: "FOCUS_TERMINAL_IN_INSPECTOR"; terminalId: string | null }
  | { type: "SET_ROLLING_BACK"; changeId: string; active: boolean }
  | { type: "SET_BANNER_ERROR"; message: string | null }
  | { type: "ACP_EVENT"; event: WorkbenchEvent };

const initialMock = buildFullMockShowcaseSession("agy");

const initialState: WorkbenchState = {
  loading: true,
  agents: [],
  workspaces: [],
  activeWorkspaceId: null,
  sessions: {
    [MOCK_SHOWCASE_SESSION_ID]: initialMock,
  },
  sessionOrder: [MOCK_SHOWCASE_SESSION_ID],
  activeSessionId: MOCK_SHOWCASE_SESSION_ID,
  selectedProvider: "agy",
  defaultThinkingEffort: "medium",
  theme: "dark",
  inspectorOpen: false,
  inspectorTab: "diffs",
  focusedDiffChangeId: MOCK_FILE_CHANGES[0]?.id ?? null,
  focusedTerminalId: MOCK_TERMINAL_ID,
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

    case "permission_requested":
      return updateSession({
        pendingPermissions: [...session.pendingPermissions, event.request],
      });

    case "permission_resolved":
      return updateSession({
        pendingPermissions: session.pendingPermissions.filter(
          (p) => p.approvalId !== event.approvalId,
        ),
      });

    case "file_diff_recorded": {
      const nextChanges = [event.change, ...session.fileChanges];
      // Also attach additions/deletions & changeId onto matching edit tool call if present
      const tl = session.timeline.map((item) => {
        if (
          item.kind === "tool" &&
          item.toolCall.locations.some((l) =>
            event.change.filePath.endsWith(l.path) ||
            l.path.endsWith(event.change.filePath),
          )
        ) {
          return {
            ...item,
            toolCall: {
              ...item.toolCall,
              kind: item.toolCall.kind ?? "edit",
              fileChangeId: event.change.id,
              additions: event.change.additions,
              deletions: event.change.deletions,
            },
          };
        }
        return item;
      });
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
      const mockSess =
        state.sessions[MOCK_SHOWCASE_SESSION_ID] ??
        buildFullMockShowcaseSession("agy");
      const sessionsMap: Record<string, SessionViewModel> = {
        [MOCK_SHOWCASE_SESSION_ID]: mockSess,
      };
      const order: string[] = [MOCK_SHOWCASE_SESSION_ID];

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
        // Default directly to the built-in Streaming UI Showcase so the user can inspect & tweak immediately
        activeSessionId: MOCK_SHOWCASE_SESSION_ID,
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
      const active = state.activeSessionId
        ? state.sessions[state.activeSessionId]
        : null;
      if (active?.isMockShowcase) {
        return {
          ...state,
          selectedProvider: action.provider,
          sessions: {
            ...state.sessions,
            [active.id]: { ...active, provider: action.provider },
          },
        };
      }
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
          (id) =>
            id !== MOCK_SHOWCASE_SESSION_ID &&
            state.sessions[id]?.workspaceId === action.workspaceId,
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
      const nextSessions: Record<string, SessionViewModel> = {
        [MOCK_SHOWCASE_SESSION_ID]: state.sessions[MOCK_SHOWCASE_SESSION_ID],
      };
      const nextOrder: string[] = [MOCK_SHOWCASE_SESSION_ID];
      for (const id of state.sessionOrder) {
        if (id === MOCK_SHOWCASE_SESSION_ID) continue;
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
          : MOCK_SHOWCASE_SESSION_ID;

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
        activeWorkspaceId:
          target && !target.isMockShowcase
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
      const withoutId = state.sessionOrder.filter(
        (sid) => sid !== id && sid !== MOCK_SHOWCASE_SESSION_ID,
      );
      const nextOrder = [MOCK_SHOWCASE_SESSION_ID, id, ...withoutId];
      return {
        ...state,
        sessions: { ...state.sessions, [id]: vm },
        sessionOrder: nextOrder,
        activeSessionId: id,
        activeWorkspaceId: action.workspaceId,
      };
    }

    case "PATCH_SESSION": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            ...action.patch,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    }

    case "REMOVE_SESSION": {
      if (action.sessionId === MOCK_SHOWCASE_SESSION_ID) return state;
      const nextSessions = { ...state.sessions };
      delete nextSessions[action.sessionId];
      const nextOrder = state.sessionOrder.filter(
        (id) => id !== action.sessionId,
      );
      const nextActive =
        state.activeSessionId === action.sessionId
          ? (nextOrder.find(
              (id) =>
                id !== MOCK_SHOWCASE_SESSION_ID &&
                nextSessions[id]?.workspaceId === state.activeWorkspaceId,
            ) ?? MOCK_SHOWCASE_SESSION_ID)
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
      const autoTitle =
        isFirstUserTurn && !s.isMockShowcase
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
      if (!s) return state;
      const baseModes = s.modes ?? MOCK_MODES;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            modes: { ...baseModes, currentModeId: action.modeId },
          },
        },
      };
    }

    case "SET_SESSION_MODEL_OPTIMISTIC": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      const baseModels = s.models ?? MOCK_MODELS;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            models: { ...baseModels, currentModelId: action.modelId },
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

    case "TOGGLE_MOCK_ERROR_NOTICE": {
      const s = state.sessions[MOCK_SHOWCASE_SESSION_ID];
      if (!s) return state;
      const exists = s.timeline.some(
        (item) =>
          item.kind === "notice" && item.notice.id === MOCK_ERROR_NOTICE.id,
      );
      const nextTl: TimelineEntry[] = exists
        ? s.timeline.filter(
            (item) =>
              !(
                item.kind === "notice" &&
                item.notice.id === MOCK_ERROR_NOTICE.id
              ),
          )
        : [
            ...s.timeline,
            {
              id: "mock-tl-auth-err",
              kind: "notice",
              notice: MOCK_ERROR_NOTICE,
            },
          ];
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [MOCK_SHOWCASE_SESSION_ID]: { ...s, timeline: nextTl },
        },
      };
    }

    case "RESET_MOCK_SHOWCASE": {
      const currentProv =
        state.sessions[MOCK_SHOWCASE_SESSION_ID]?.provider ??
        state.selectedProvider;
      const full = buildFullMockShowcaseSession(currentProv);
      if (!action.emptyForReplay) {
        return {
          ...state,
          activeSessionId: MOCK_SHOWCASE_SESSION_ID,
          sessions: {
            ...state.sessions,
            [MOCK_SHOWCASE_SESSION_ID]: full,
          },
        };
      }
      return {
        ...state,
        activeSessionId: MOCK_SHOWCASE_SESSION_ID,
        sessions: {
          ...state.sessions,
          [MOCK_SHOWCASE_SESSION_ID]: {
            ...full,
            runningTurn: true,
            planEntries: [],
            timeline: [full.timeline[0]],
            terminals: {},
            pendingPermissions: [],
            fileChanges: [],
            contextUsage: { used: 18_400, size: 200_000 },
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
  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
}

export function useWorkbenchController(bridge: HostBridge) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const replayTimersRef = useRef<number[]>([]);

  const clearReplayTimers = useCallback(() => {
    for (const id of replayTimersRef.current) {
      window.clearTimeout(id);
    }
    replayTimersRef.current = [];
  }, []);

  useEffect(() => {
    applyDocumentTheme(state.theme);
  }, [state.theme]);

  useEffect(() => {
    return () => clearReplayTimers();
  }, [clearReplayTimers]);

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
        // Even in plain Vite browser preview (without Tauri runtime), keep Mock Showcase interactive!
        if (!mounted) return;
        dispatch({
          type: "BOOTSTRAPPED",
          agents: [],
          workspaces: [],
          savedSessions: [],
          theme: "dark",
        });
      });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [bridge]);

  const replayMockShowcase = useCallback(() => {
    clearReplayTimers();
    dispatch({ type: "RESET_MOCK_SHOWCASE", emptyForReplay: true });

    const schedule = (ms: number, fn: () => void) => {
      const tid = window.setTimeout(fn, ms);
      replayTimersRef.current.push(tid);
    };

    // 1. Plan arrives
    schedule(260, () => {
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "plan_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          entries: MOCK_PLAN_ENTRIES.map((e, i) => ({
            ...e,
            status: i === 0 ? "in_progress" : "pending",
          })),
        },
      });
    });

    // 2. Thought streams in chunks
    const thoughtChunks = [
      "首先检查 session/prompt 结束条件：当主代理输出完首轮回复时，",
      "若存在非守护态（IsDaemon=false）子代理仍在运行，不能直接返回 PromptResponse。\n\n",
      "同时需要确保 _meta.terminal_output_delta 在收到 terminal_exit 前全部按序刷入前端缓冲区，并将文件 Diff 从主对话流剥离到右侧变更审查面板。",
    ];
    thoughtChunks.forEach((chunk, idx) => {
      schedule(550 + idx * 420, () => {
        dispatch({
          type: "ACP_EVENT",
          event: {
            type: "thought_delta",
            sessionId: MOCK_SHOWCASE_SESSION_ID,
            messageId: "mock-thought-1",
            text: chunk,
          },
        });
      });
    });

    // 3. Exploration Read/Search tools
    MOCK_EXPLORATION_TOOLS.forEach((tc, idx) => {
      schedule(1850 + idx * 140, () => {
        dispatch({
          type: "ACP_EVENT",
          event: {
            type: "tool_call_updated",
            sessionId: MOCK_SHOWCASE_SESSION_ID,
            toolCall: tc,
          },
        });
      });
    });

    // 4. Subagent + Guardian + File Edits (populating Right Sidebar Diffs!)
    schedule(2800, () => {
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "plan_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          entries: MOCK_PLAN_ENTRIES,
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "file_diff_recorded",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          change: MOCK_FILE_CHANGES[1],
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "file_diff_recorded",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          change: MOCK_FILE_CHANGES[0],
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "tool_call_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          toolCall: MOCK_EDIT_TOOL_1,
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "tool_call_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          toolCall: MOCK_EDIT_TOOL_2,
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "usage_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          usage: { used: 52_000, size: 200_000 },
        },
      });
    });

    // 5. Live Terminal running -> completed
    schedule(3350, () => {
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "tool_call_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          toolCall: { ...MOCK_TERMINAL_TOOL, status: "in_progress" },
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "terminal_output_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          terminalId: MOCK_TERMINAL_ID,
          command: MOCK_TERMINAL_OUTPUT.command,
          output:
            "   Compiling sololab-acp v0.1.0\nrunning 13 tests\ntest session::tests::drains_non_daemon_subagents ... running",
        },
      });
    });

    schedule(4050, () => {
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "terminal_output_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          terminalId: MOCK_TERMINAL_ID,
          command: MOCK_TERMINAL_OUTPUT.command,
          output: MOCK_TERMINAL_OUTPUT.output,
          exitStatus: { exitCode: 0, signal: null },
        },
      });
      dispatch({
        type: "ACP_EVENT",
        event: {
          type: "tool_call_updated",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          toolCall: MOCK_TERMINAL_TOOL,
        },
      });
    });

    // 6. Assistant Markdown streaming chunks
    const mdParts = [
      "已定位并修复非守护态后台任务提前结束回合的问题（详见 [crates/sololab-acp/src/session.rs:92](file:///crates/sololab-acp/src/session.rs#L92) 与 [crates/sololab-acp/src/transport.rs:141](file:///crates/sololab-acp/src/transport.rs#L141)）：\n\n",
      "```rust\npub async fn wait_turn_quiescent(&self, turn_id: &str) -> Result<TurnUsage> {\n    self.active_subagents.drain_non_daemon(turn_id).await?;\n",
      "    self.flush_pending_updates(turn_id).await;\n    Ok(self.collect_combined_usage(turn_id))\n}\n```\n\n",
      "- 守护态进程仍允许当前回合立即返回；\n- 主对话区仅保留紧凑文件变更跳转条，点击 **在右栏查看变更** 即可在右侧扩展栏打开完整 Unified Diff。",
    ];
    mdParts.forEach((part, idx) => {
      schedule(4350 + idx * 320, () => {
        dispatch({
          type: "ACP_EVENT",
          event: {
            type: "message_delta",
            sessionId: MOCK_SHOWCASE_SESSION_ID,
            messageId: "mock-msg-1",
            text: part,
          },
        });
      });
    });

    // 7. Restore full showcase extras (Subagent, Dividers, Media, Question, Permission, Final Usage)
    schedule(5800, () => {
      dispatch({ type: "RESET_MOCK_SHOWCASE", emptyForReplay: false });
    });
  }, [clearReplayTimers]);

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
      if (sessionId === MOCK_SHOWCASE_SESSION_ID) return;
      await bridge.removeSavedSession(sessionId);
      dispatch({ type: "REMOVE_SESSION", sessionId });
    },
    [bridge],
  );

  const sendPrompt = useCallback(
    async (rawText: string, attachments?: string[]) => {
      const text = rawText.trim();
      if (!text) return;

      // Simulated interactive reply when testing inside the Mock Showcase Session
      if (activeSession?.isMockShowcase) {
        dispatch({
          type: "APPEND_USER_TURN",
          sessionId: MOCK_SHOWCASE_SESSION_ID,
          text,
          attachments,
        });
        const msgId = crypto.randomUUID();
        window.setTimeout(() => {
          dispatch({
            type: "ACP_EVENT",
            event: {
              type: "thought_delta",
              sessionId: MOCK_SHOWCASE_SESSION_ID,
              messageId: `th-${msgId}`,
              text: `正在预览会话中模拟处理你的指令：「${text.slice(0, 36)}」…`,
            },
          });
        }, 250);
        window.setTimeout(() => {
          dispatch({
            type: "ACP_EVENT",
            event: {
              type: "message_delta",
              sessionId: MOCK_SHOWCASE_SESSION_ID,
              messageId: msgId,
              text: `这是 **流式 UI 预览会话** 的模拟响应（当前选择 CLI：**${providerDisplayName(activeSession.provider)}**，思考强度：**${activeSession.thinkingEffort}**）。\n\n你可以自由测试多行输入框自动撑高、二级菜单切换与点击文件卡片跳转右侧 Diff 面板。`,
            },
          });
        }, 900);
        window.setTimeout(() => {
          dispatch({
            type: "ACP_EVENT",
            event: {
              type: "turn_completed",
              sessionId: MOCK_SHOWCASE_SESSION_ID,
              stopReason: "end_turn",
            },
          });
        }, 1250);
        return;
      }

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
        attachments,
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
    if (!activeSession) return;
    if (activeSession.isMockShowcase) {
      clearReplayTimers();
      dispatch({
        type: "SET_TURN_RUNNING",
        sessionId: activeSession.id,
        running: false,
      });
      return;
    }
    if (!activeSession.live) return;
    await bridge.cancelPrompt(activeSession.id);
    dispatch({
      type: "SET_TURN_RUNNING",
      sessionId: activeSession.id,
      running: false,
    });
  }, [activeSession, bridge, clearReplayTimers]);

  const changeMode = useCallback(
    async (modeId: string) => {
      if (!activeSession) return;
      dispatch({
        type: "SET_SESSION_MODE_OPTIMISTIC",
        sessionId: activeSession.id,
        modeId,
      });
      if (activeSession.isMockShowcase || !activeSession.live) return;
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
      if (activeSession.isMockShowcase || !activeSession.live) return;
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
      if (!activeSession.isMockShowcase && activeSession.live) {
        await bridge.setSessionAutoApprove(activeSession.id, enabled);
      }
    },
    [activeSession, bridge],
  );

  const resolvePermission = useCallback(
    async (approvalId: string, optionId: string | null) => {
      if (activeSession?.isMockShowcase || approvalId.startsWith("mock-")) {
        dispatch({
          type: "ACP_EVENT",
          event: {
            type: "permission_resolved",
            sessionId: MOCK_SHOWCASE_SESSION_ID,
            approvalId,
            outcome: optionId
              ? { outcome: "selected", optionId }
              : { outcome: "cancelled" },
          },
        });
        return;
      }
      await bridge.resolvePermission(approvalId, optionId);
    },
    [activeSession?.isMockShowcase, bridge],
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

  const toggleMockErrorNotice = useCallback(() => {
    dispatch({ type: "TOGGLE_MOCK_ERROR_NOTICE" });
  }, []);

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
      if (sessionId === MOCK_SHOWCASE_SESSION_ID) {
        const s = state.sessions[MOCK_SHOWCASE_SESSION_ID];
        if (!s) return;
        dispatch({
          type: "PATCH_SESSION",
          sessionId,
          patch: {
            fileChanges: s.fileChanges.filter((c) => c.id !== changeId),
          },
        });
        return;
      }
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
    [bridge, state.sessions],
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
    replayMockShowcase,
    toggleMockErrorNotice,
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
