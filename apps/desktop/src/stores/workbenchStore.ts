import { conversationExport } from "./conversationExport";
import { saveConversation } from "../bridge/tauriBridge";
import { applyDocumentTheme } from "../theme";
import { hasWorkspaceBrowserPage, onBrowserAction, type BrowserToolAction } from "../bridge/browser";
import { bindNativeBrowser, chromiumMode, closeNativeBrowser, onNativeBrowser, type NativeEvent, type NativePage } from "../bridge/nativeBrowser";
import { browserAction, completedBrowserAction, type BrowserAction } from "./browserReveal";
import { syncBrowserTabs as reconcileBrowserTabs } from "./browserTabs";
import { useSessionTitles } from "./useSessionTitles";
import { streamFrames } from "./streamFrames";
import { archiveTime, canArchive, setHidden } from "./sessionArchive";
import { workspaceActiveSessions } from "./workspaceRemoval";
import { useChatOptions } from "./useChatOptions";
import {
  resolveRestoreMode,
  resolveRestoreSpeed,
  saveSessionMode,
  saveSessionSpeed,
} from "./sessionModePreferences";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type {
  ActiveSessionSummary,
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  ContextUsageSnapshot,
  ElicitationResult,
  HostBridge,
  PendingElicitationRequest,
  PromptAttachment,
  NoteReference,
  AcpSessionInfo,
  LoadedSession,
  SessionModelsState,
  SessionModesState,
  SessionSpeedState,
  ThemePreference,
  ThinkingEffortLevel,
  ToolCallSnapshot,
  WorkbenchEvent,
  WorkspaceProject,
} from "@sololab/shared-types";
import {
  linkEditChanges,
  providerDisplayName,
  replayedPrompt,
  wirePrompt,
  visiblePrompt,
  providerKey,
  type StreamChange,
  type StreamPermission,
  type TerminalLiveOutput,
  type TimelineEntry,
} from "@sololab/ui";

export type { TimelineEntry } from "@sololab/ui";
export interface SessionViewModel {
  id: string;
  acpSessionId: string;
  readOnly?: boolean;
  preview?: boolean;
  indexed?: boolean;
  archivedAt?: number;
  stale?: boolean;
  workspaceId: string | null;
  cwd: string;
  provider: AgentProviderId;
  title: string;
  live: boolean;
  starting: boolean;
  switchingMode?: boolean;
  runningTurn: boolean;
  browserRevealMuted?: boolean;
  stopReason?: string;
  autoApprove: boolean;
  thinkingEffort: ThinkingEffortLevel;
  contextUsage: ContextUsageSnapshot | null;
  modes: SessionModesState | null;
  models: SessionModelsState | null;
  speed: SessionSpeedState | null;
  availableCommands: AvailableCommandInfo[];
  timeline: TimelineEntry[];
  terminals: Record<string, TerminalLiveOutput>;
  pendingPermissions: StreamPermission[];
  pendingElicitations: PendingElicitationRequest[];
  fileChanges: StreamChange[];
  // Keep the previous position until a live reply finishes.
  sidebarOrderAt?: string;
  unreadReply?: boolean;
  updatedAt: string;
}

export type InspectorView = "terminal" | "browser" | "canvas" | "git" | "notes" | "launcher";

export interface RemoteBrowserTab {
  id: string;
  label?: string | null;
  url: string;
  title: string;
  active: boolean;
}

export interface InspectorTab {
  id: number;
  view: InspectorView;
  terminalNumber?: number;
  browserUrl?: string;
  browserTitle?: string;
  browserTabId?: string;
  nativePage?: NativePage;
  browserSessionId?: string | null;
  browserActive?: boolean;
  browserIsolated?: boolean;
  existingOnly?: boolean;
  workspaceId?: string | null;
}

interface BrowserProbe extends BrowserAction {
  sessionId: string;
  workspaceId: string | null;
}

interface WorkbenchState {
  nativeBrowser: boolean;
  pendingCommands?: Map<string, AvailableCommandInfo[]>;
  browserProbe?: BrowserProbe;
  browserOwners?: Map<string | null, Record<string, string>>;
  loading: boolean;
  agents: AgentHealthStatus[];
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: Record<string, SessionViewModel>;
  activeSessionId: string | null;
  chatVisible: boolean;
  sessionOpenCount: number;
  defaultThinkingEffort: ThinkingEffortLevel;
  theme: ThemePreference;
  inspectorOpen: boolean;
  inspectorTabs: InspectorTab[];
  activeInspectorTabId: number;
  nextInspectorTabId: number;
  bannerError: string | null;
}

type Action =
  | {
      type: "BOOTSTRAPPED";
      agents: AgentHealthStatus[];
      workspaces: WorkspaceProject[];
      theme: ThemePreference;
    }
  | { type: "SET_AGENTS"; agents: AgentHealthStatus[] }
  | { type: "UPDATE_ONE_AGENT"; agent: AgentHealthStatus }
  | { type: "SET_THEME"; theme: ThemePreference }
  | {
      type: "SET_THINKING_EFFORT";
      sessionId: string | null;
      effort: ThinkingEffortLevel;
    }
  | { type: "SELECT_WORKSPACE"; workspaceId: string | null }
  | { type: "UPSERT_WORKSPACE"; workspace: WorkspaceProject }
  | { type: "REMOVE_WORKSPACE"; workspaceId: string }
  | { type: "SET_CHAT_VISIBLE"; visible: boolean }
  | { type: "SELECT_SESSION"; sessionId: string | null }
  | {
      type: "UPSERT_LIVE_SESSION";
      summary: ActiveSessionSummary;
      focus: boolean;
      workspaceId: string | null;
      title: string;
      autoApprove: boolean;
    }
  | {
      type: "SYNC_SESSIONS";
      provider: AgentProviderId;
      items: (AcpSessionInfo & { archivedAt: number })[];
      completedId?: string;
    }
  | { type: "ARCHIVE_CHANGED"; id: string; archivedAt: number }
  | { type: "LOAD_START"; sessionId: string }
  | { type: "LOAD_SUCCESS"; result: LoadedSession; preview: boolean }
  | { type: "LOAD_FAILED"; sessionId: string; message: string }
  | {
      type: "APPEND_USER_TURN";
      turnId: string;
      sessionId: string;
      text: string;
      noteIds?: string[];
      files?: PromptAttachment[];
      attachments?: Extract<TimelineEntry, { kind: "user" }>["attachments"];
    }
  | { type: "PROMPT_PREPARED"; sessionId: string; turnId: string; text: string }
  | { type: "SET_TURN_RUNNING"; sessionId: string; running: boolean }
  | { type: "SWITCHING_MODE"; sessionId: string; pending: boolean }
  | { type: "SET_SESSION_MODE"; sessionId: string; modeId: string }
  | { type: "SET_SESSION_MODEL"; sessionId: string; modelId: string; modes: SessionModesState | null }
  | { type: "SET_SESSION_SPEED"; sessionId: string; speed: SessionSpeedState | null }
  | { type: "SET_SESSION_AUTO_APPROVE"; sessionId: string; enabled: boolean }
  | { type: "DISMISS_NOTICE"; sessionId: string; noticeId: string }
  | { type: "SET_INSPECTOR_OPEN"; open: boolean }
  | { type: "NEW_INSPECTOR_TAB"; browserUrl?: string }
  | {
      type: "SYNC_BROWSER_TABS";
      workspaceId: string | null;
      tabs: RemoteBrowserTab[];
      resetBindings?: boolean;
      isolated?: boolean;
      focusActive?: boolean;
    }
  | { type: "BROWSER_OWNERS"; workspaceId: string | null; owners: Record<string, string> }
  | { type: "SELECT_INSPECTOR_TAB"; id: number }
  | { type: "CLOSE_INSPECTOR_TAB"; id: number }
  | { type: "SET_INSPECTOR_VIEW"; view: InspectorView; browserUrl?: string }
  | { type: "NATIVE_BROWSER"; event: NativeEvent }
  | { type: "BROWSER_ACTION"; event: BrowserToolAction }
  | { type: "BROWSER_PROBED"; probe: BrowserProbe; ready: boolean }
  | { type: "OPEN_BROWSER_IN_INSPECTOR" }
  | { type: "OPEN_GIT_IN_INSPECTOR" | "OPEN_NOTES_IN_INSPECTOR" }
  | { type: "SUBMIT_PERMISSION"; sessionId: string; approvalId: string; error?: string }
  | { type: "SET_ROLLBACK"; sessionId: string; changeId: string; rollback: StreamChange["rollback"] }
  | { type: "SET_BANNER_ERROR"; message: string | null }
  | { type: "ACP_EVENT"; event: WorkbenchEvent };

export const initialState: WorkbenchState = {
  nativeBrowser: !!chromiumMode?.active,
  loading: true,
  agents: [],
  workspaces: [],
  activeWorkspaceId: null,
  sessions: {},
  activeSessionId: null,
  chatVisible: true,
  sessionOpenCount: 0,
  defaultThinkingEffort: "high",
  theme: "system",
  inspectorOpen: false,
  inspectorTabs: [{ id: 0, view: "launcher" }],
  activeInspectorTabId: 0,
  nextInspectorTabId: 1,
  bannerError: null,
};

function mergeToolCall(
  prev: ToolCallSnapshot | undefined,
  incoming: ToolCallSnapshot,
): ToolCallSnapshot {
  // ACP content is a snapshot. Only the negotiated delta field is additive.
  let output = incoming.textOutput ?? prev?.textOutput;
  if (incoming.textOutput == null && incoming.outputDelta != null) {
    const limit = 1024 * 1024;
    output = (output ?? "") + incoming.outputDelta;
    if (output.length > limit) output = "…已省略较早的输出…\n" + output.slice(-limit);
  }
  if (!prev) return { ...incoming, outputDelta: undefined, textOutput: output };
  return {
    toolCallId: incoming.toolCallId,
    exitStatus: incoming.exitStatus ?? prev.exitStatus,
    isMcp: incoming.isMcp ?? prev.isMcp,
    toolName: incoming.toolName ?? prev.toolName,
    title: incoming.title ?? prev.title,
    kind: incoming.kind ?? prev.kind,
    status: incoming.status ?? prev.status,
    locations:
      incoming.locations.length > 0 ? incoming.locations : prev.locations,
    textOutput: output,
    imageUrls: incoming.imageUrls?.length ? incoming.imageUrls : prev.imageUrls,
    terminalId: incoming.terminalId ?? prev.terminalId,
    rawInput: incoming.rawInput ?? prev.rawInput,
    cwd: incoming.cwd ?? prev.cwd,
    durationMs: incoming.durationMs ?? prev.durationMs,
    fileChangeId: incoming.fileChangeId ?? prev.fileChangeId,
    additions: incoming.additions ?? prev.additions,
    deletions: incoming.deletions ?? prev.deletions,
    autoReview: incoming.autoReview ?? prev.autoReview,
  };
}

function stopStreamingBlocks(
  timeline: TimelineEntry[],
  mutateInPlace = false,
): TimelineEntry[] {
  let hasStreaming = false;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const item = timeline[i];
    if ((item.kind === "assistant" || item.kind === "thought") && item.streaming) {
      hasStreaming = true;
      break;
    }
  }
  if (!hasStreaming) return timeline;
  if (mutateInPlace) {
    for (let i = timeline.length - 1; i >= 0; i--) {
      const item = timeline[i];
      if ((item.kind === "assistant" || item.kind === "thought") && item.streaming) {
        timeline[i] = { ...item, streaming: false };
      }
    }
    return timeline;
  }
  return timeline.map((item) =>
    (item.kind === "assistant" || item.kind === "thought") && item.streaming
      ? { ...item, streaming: false }
      : item,
  );
}

function stopStreamingThoughts(
  timeline: TimelineEntry[],
  mutateInPlace = false,
): TimelineEntry[] {
  let hasStreamingThought = false;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const item = timeline[i];
    if (item.kind === "thought" && item.streaming) {
      hasStreamingThought = true;
      break;
    }
  }
  if (!hasStreamingThought) return timeline;
  if (mutateInPlace) {
    for (let i = timeline.length - 1; i >= 0; i--) {
      const item = timeline[i];
      if (item.kind === "thought" && item.streaming) {
        timeline[i] = { ...item, streaming: false };
      }
    }
    return timeline;
  }
  return timeline.map((item) =>
    item.kind === "thought" && item.streaming
      ? { ...item, streaming: false }
      : item,
  );
}

function findLastToolIndex(timeline: TimelineEntry[], toolCallId: string): number {
  for (let i = timeline.length - 1; i >= 0; i--) {
    const item = timeline[i];
    if (item.kind === "tool" && item.toolCall.toolCallId === toolCallId) {
      return i;
    }
  }
  return -1;
}

function attachmentLabel(src: string) {
  if (src.startsWith("data:")) return "用户发送的图片";
  const name = src.split("/").pop() || "用户发送的图片";
  try {
    return src.startsWith("file:///") ? decodeURIComponent(name) : name;
  } catch {
    return name;
  }
}

function workspaceBrowsers(state: WorkbenchState) {
  return state.inspectorTabs.filter((tab) => tab.view === "browser" && tab.workspaceId === state.activeWorkspaceId);
}

function canRevealBrowser(state: WorkbenchState) {
  return !workspaceBrowsers(state).some((tab) => tab.browserIsolated);
}

// Owner updates and tab snapshots arrive independently. Keep the association
// when an agent disconnects so returning to its chat still selects its page.
function bindBrowserOwners(state: WorkbenchState, workspaceId: string | null) {
  const owners = state.browserOwners?.get(workspaceId);
  if (!owners) return state;
  let changed = false;
  const inspectorTabs = state.inspectorTabs.map((tab) => {
    if (tab.workspaceId !== workspaceId || !tab.browserTabId) return tab;
    const owner = owners[tab.browserTabId];
    if (!owner || tab.browserSessionId === owner) return tab;
    changed = true;
    return { ...tab, browserSessionId: owner };
  });
  return changed ? { ...state, inspectorTabs } : state;
}

function chatBrowser(state: WorkbenchState) {
  const owned = workspaceBrowsers(state).filter((tab) => tab.browserSessionId === state.activeSessionId);
  return owned.find((tab) => tab.id === state.activeInspectorTabId)
    ?? owned.find((tab) => tab.browserActive) ?? owned.at(-1);
}

function newBrowser(state: WorkbenchState, id: number): InspectorTab {
  return { id, view: "browser", workspaceId: state.activeWorkspaceId, browserSessionId: state.activeSessionId };
}

function requestBrowserReveal(state: WorkbenchState, sessionId: string, action: BrowserAction | null) {
  if (state.nativeBrowser || !action || sessionId !== state.activeSessionId || !canRevealBrowser(state)) return state;
  const session = state.sessions[sessionId];
  if (!session.runningTurn || session.browserRevealMuted || session.workspaceId !== state.activeWorkspaceId) {
    return state;
  }
  if (state.inspectorOpen && chatBrowser(state)?.id === state.activeInspectorTabId) return state;
  if (state.browserProbe && state.browserProbe.session === action.session) return state;
  return { ...state, browserProbe: { ...action, sessionId, workspaceId: session.workspaceId } };
}

function syncNativeBrowser(state: WorkbenchState, event: NativeEvent): WorkbenchState {
  if (event.type === "popup") {
    const current = state.inspectorTabs.find((t) => t.id === state.activeInspectorTabId);
    const target = state.inspectorTabs.find((t) => t.nativePage?.id === event.id);
    if (!state.inspectorOpen || current?.nativePage?.id !== event.source || !target) return state;
    return { ...state, activeInspectorTabId: target.id };
  }

  const { page } = event;
  const tab = state.inspectorTabs.find((t) => t.view === "browser" &&
    t.workspaceId === page.workspaceId &&
    (event.type === "bound" ? t.browserSessionId === null : t.browserSessionId === page.sessionId) &&
    (t.browserTabId ? t.browserTabId === page.id : t.id === page.inspectorId));
  if (event.type === "closed") {
    return tab ? reduceWorkbench(state, { type: "CLOSE_INSPECTOR_TAB", id: tab.id }) : state;
  }
  // Only fresh agent/pop-up pages can create inspector tabs. A late callback
  // for a user-closed placeholder must never reopen it or claim a new one.
  if (!tab && (event.type !== "opened" || page.inspectorId !== null)) return state;
  if (tab?.nativePage && tab.nativePage.revision >= page.revision) return state;
  const next: InspectorTab = {
    id: tab?.id ?? state.nextInspectorTabId,
    view: "browser",
    nativePage: page,
    workspaceId: page.workspaceId,
    browserSessionId: page.sessionId,
    browserTabId: page.id,
    browserUrl: page.url === "about:blank" ? undefined : page.url,
    browserTitle: page.title === "about:blank" ? undefined : page.title || undefined,
    browserActive: tab?.browserActive,
  };
  if (tab) return { ...state, inspectorTabs: state.inspectorTabs.map((t) => t === tab ? next : t) };
  return { ...state, inspectorTabs: [...state.inspectorTabs, next], nextInspectorTabId: next.id + 1 };
}

function focusOrOpenBrowserInspector(state: WorkbenchState, existingOnly = false): WorkbenchState {
  const activeTab = state.inspectorTabs.find((t) => t.id === state.activeInspectorTabId);
  // An agent creates its own remote page. Never issue an extra newTab for that reveal.
  const tabs = workspaceBrowsers(state);
  const existingBrowser = chatBrowser(state) ?? (existingOnly
    ? tabs.find((tab) => tab.browserActive) ?? tabs[0]
    : undefined);
  if (existingBrowser) {
    return {
      ...state,
      inspectorOpen: true,
      activeInspectorTabId: existingBrowser.id,
    };
  }

  if (activeTab?.view === "launcher") {
    return {
      ...state,
      inspectorOpen: true,
      inspectorTabs: state.inspectorTabs.map((t) =>
        t.id === activeTab.id ? { ...newBrowser(state, activeTab.id), existingOnly } : t,
      ),
    };
  }

  const id = state.nextInspectorTabId;
  return {
    ...state,
    inspectorOpen: true,
    inspectorTabs: [...state.inspectorTabs, { ...newBrowser(state, id), existingOnly }],
    activeInspectorTabId: id,
    nextInspectorTabId: id + 1,
  };
}

// Outputs can arrive before the corresponding tool, or without a tool at all.
// Store the original turn on first receipt, not on each stdout update.
function currentTurnIndex(entries: TimelineEntry[]) {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].kind === "user") return i;
  }
  return -1;
}

function currentTurnId(entries: TimelineEntry[]) {
  return entries[currentTurnIndex(entries)]?.id ?? entries[0]?.id;
}

function reduceAcpEvent(
  state: WorkbenchState,
  event: WorkbenchEvent,
  replay = false,
  mutateInPlace = false,
): WorkbenchState {
  const session = state.sessions[event.sessionId];
  if (!session) {
    // A CLI can publish commands before startSession resolves. Preview sessions
    // also emit events, so discard closed entries and bound abandoned starts.
    if (event.type === "available_commands_updated") {
      const pendingCommands = new Map(state.pendingCommands);
      pendingCommands.set(event.sessionId, event.commands);
      if (pendingCommands.size > 32) pendingCommands.delete(pendingCommands.keys().next().value!);
      return { ...state, pendingCommands };
    }
    if (event.type === "session_closed" && state.pendingCommands?.has(event.sessionId)) {
      const pendingCommands = new Map(state.pendingCommands);
      pendingCommands.delete(event.sessionId);
      return { ...state, pendingCommands };
    }
    return state;
  }

  const updateSession = (patch: Partial<SessionViewModel>): WorkbenchState => {
    if (mutateInPlace) {
      Object.assign(session, patch);
      return state;
    }
    return {
      ...state,
      sessions: {
        ...state.sessions,
        [event.sessionId]: {
          ...session,
          ...patch,
          updatedAt:
            replay || !session.runningTurn
              ? session.updatedAt
              : new Date().toISOString(),
        },
      },
    };
  };

  const writableTimeline = (source: TimelineEntry[]) =>
    mutateInPlace ? source : source === session.timeline ? source.slice() : source;

  switch (event.type) {
    case "session_initialized":
      return updateSession({
        acpSessionId: event.acpSessionId,
        live: true,
        starting: false,
        modes: session.modes ?? event.modes ?? null,
        models: session.models ?? event.models ?? null,
        speed: session.speed ?? event.speed ?? null,
      });

    case "thought_delta": {
      const tl = writableTimeline(session.timeline);
      const last = tl[tl.length - 1];
      if (
        last &&
        last.kind === "thought" &&
        last.streaming &&
        (!event.messageId ||
          !last.messageId ||
          last.messageId === event.messageId)
      ) {
        if (mutateInPlace) {
          last.messageId = event.messageId ?? last.messageId;
          last.text += event.text;
        } else {
          tl[tl.length - 1] = {
            ...last,
            messageId: event.messageId ?? last.messageId,
            text: last.text + event.text,
          };
        }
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

    case "message_image": {
      const id = crypto.randomUUID();
      const tl = writableTimeline(stopStreamingBlocks(session.timeline, mutateInPlace));
      tl.push({
        kind: "media",
        id,
        items: [
          {
            id,
            type: "image",
            title: "智能体输出的图片",
            mimeType: event.mimeType,
            dataUrl: `data:${event.mimeType};base64,${event.data}`,
          },
        ],
      });
      return updateSession({ timeline: tl });
    }

    case "message_delta": {
      const tl = writableTimeline(stopStreamingThoughts(session.timeline, mutateInPlace));
      const last = tl[tl.length - 1];
      if (
        last &&
        last.kind === "assistant" &&
        last.streaming &&
        (!event.phase || !last.phase || last.phase === event.phase) &&
        (!event.messageId ||
          !last.messageId ||
          last.messageId === event.messageId)
      ) {
        if (mutateInPlace) {
          last.phase = event.phase ?? last.phase;
          last.messageId = event.messageId ?? last.messageId;
          last.text += event.text;
        } else {
          tl[tl.length - 1] = {
            ...last,
            phase: event.phase ?? last.phase,
            messageId: event.messageId ?? last.messageId,
            text: last.text + event.text,
          };
        }
      } else {
        tl.push({
          id: crypto.randomUUID(),
          kind: "assistant",
          phase: event.phase,
          messageId: event.messageId,
          text: event.text,
          streaming: true,
        });
      }
      return updateSession({ timeline: tl });
    }

    case "user_message_delta": {
      // Live sends already have an optimistic user bubble.
      if (!replay && session.runningTurn) return state;
      const timeline = writableTimeline(session.timeline);
      const last = timeline.at(-1);
      const id = event.messageId
        ? "user-" + event.messageId
        : crypto.randomUUID();
      const image = event.imageUrl
        ? { name: attachmentLabel(event.imageUrl), imageUrl: event.imageUrl }
        : undefined;
      // Some providers omit messageId on adjacent attachment chunks.
      if (
        last?.kind === "user" &&
        (last.id === id ||
          (!event.messageId &&
            (image || (!last.text && last.attachments?.length))))
      ) {
        const replayText = (last.replayText ?? last.text) + event.text;
        timeline[timeline.length - 1] = {
          ...last,
          replayText,
          ...replayedPrompt(replayText),
          attachments: image
            ? [...(last.attachments ?? []), image]
            : last.attachments,
        };
      } else {
        timeline.push({
          id,
          kind: "user",
          replayText: event.text,
          ...replayedPrompt(event.text),
          createdAt: "",
          attachments: image ? [image] : undefined,
        });
      }
      return updateSession({ timeline });
    }

    case "tool_call_updated": {
      const tl = writableTimeline(stopStreamingThoughts(session.timeline, mutateInPlace));
      const existingIdx = findLastToolIndex(tl, event.toolCall.toolCallId);
      const existing = existingIdx >= 0 ? tl[existingIdx] : undefined;
      const prevTool = existing?.kind === "tool" ? existing.toolCall : undefined;
      const mergedTool = mergeToolCall(prevTool, event.toolCall);
      if (existing?.kind === "tool") {
        tl[existingIdx] = { ...existing, toolCall: mergedTool };
      } else {
        tl.push({
          id: `tool-${event.toolCall.toolCallId}`,
          kind: "tool",
          toolCall: mergedTool,
        });
      }
      const timeline = linkEditChanges(tl, session.fileChanges, currentTurnId(tl), mergedTool);
      const nextState = updateSession({ timeline });
      if (!replay && !(prevTool && completedBrowserAction(prevTool))) {
        return requestBrowserReveal(nextState, event.sessionId, completedBrowserAction(mergedTool));
      }
      return nextState;
    }

    case "plan_updated": {
      // Keep the first plan event in sequence. Updating a checklist must not
      // move earlier messages or add another card on each step.
      const timeline = writableTimeline(session.timeline);
      let index = timeline.length - 1;
      while (index >= 0 && timeline[index].kind !== "plan" && timeline[index].kind !== "user") index--;
      if (timeline[index]?.kind !== "plan") index = -1;
      const previous = timeline[index];
      if (previous?.kind === "plan" && previous.entries.length === event.entries.length &&
        previous.entries.every((item, i) => item.content === event.entries[i].content &&
          item.status === event.entries[i].status && item.priority === event.entries[i].priority)) {
        return state;
      }
      const id = previous?.id ?? crypto.randomUUID();
      const plan = { id, kind: "plan" as const, entries: event.entries };
      if (index < 0 && event.entries.length) timeline.push(plan);
      else if (index >= 0 && event.entries.length) timeline[index] = plan;
      else if (index >= 0) timeline.splice(index, 1);
      return updateSession({ timeline });
    }

    case "available_commands_updated":
      return updateSession({ availableCommands: event.commands });

    case "mode_changed":
      return updateSession({
        modes: session.modes
          ? { ...session.modes, currentModeId: event.modeId }
          : null,
      });

    case "speed_changed": {
      const nextSpeed = event.speed ?? null;
      if (session.speed === null && nextSpeed === null) return state;
      return updateSession({ speed: nextSpeed });
    }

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
            request: event.request,
          },
        ],
        pendingPermissions: [
          ...session.pendingPermissions,
          {
            ...event.request,
            options: event.request.options.map((option) => ({
              ...option,
              name: session.provider === "agy" && option.kind === "allow_once" && option.name === "Allow"
                ? "允许一次"
                : session.provider === "agy" && option.kind === "reject_once" && option.name === "Deny"
                  ? "拒绝"
                  : option.name.replace(/\s*(↵|\(Esc\))\s*$/i, "") || option.name,
            })),
          },
        ],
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

    case "elicitation_requested":
      return updateSession({
        timeline: [
          ...stopStreamingBlocks(session.timeline),
          {
            id: "question-" + event.request.elicitationId,
            kind: "question",
            request: event.request,
          },
        ],
        pendingElicitations: [...session.pendingElicitations, event.request],
      });

    case "elicitation_resolved": {
      const timeline = session.timeline.map((e) =>
        e.kind === "question" &&
        e.request.elicitationId === event.elicitationId
          ? {
              ...e,
              request: {
                ...e.request,
                resolution: event.response,
              },
            }
          : e,
      );
      return updateSession({
        timeline,
        pendingElicitations: session.pendingElicitations.filter(
          (q) => q.elicitationId !== event.elicitationId,
        ),
      });
    }
    case "file_diff_recorded": {
      if (session.fileChanges.some((change) => change.id === event.change.id)) return state;
      const change = { ...event.change, turnId: currentTurnId(session.timeline) };
      const fileChanges = [change, ...session.fileChanges];
      return updateSession({
        fileChanges,
        timeline: linkEditChanges(session.timeline, fileChanges, change.turnId),
      });
    }

    case "terminal_output_updated": {
      const previous = session.terminals[event.terminalId];
      const finished = previous?.exitStatus;
      const nextState = updateSession({
        terminals: {
          ...session.terminals,
          [event.terminalId]: {
            terminalId: event.terminalId,
            turnId: previous ? previous.turnId : currentTurnId(session.timeline),
            command: event.command,
            output: event.output,
            exitStatus: event.exitStatus ?? finished,
          },
        },
      });
      if (!replay && !finished && event.exitStatus?.exitCode === 0 && !event.exitStatus.signal) {
        return requestBrowserReveal(nextState, event.sessionId, browserAction(event.command));
      }
      return nextState;
    }

    case "usage_updated": {
      const index = currentTurnIndex(session.timeline);
      const input = session.timeline[index];
      if (input?.kind !== "user") return updateSession({ contextUsage: event.usage });
      const timeline = writableTimeline(session.timeline);
      timeline[index] = { ...input, contextUsage: event.usage };
      return updateSession({ contextUsage: event.usage, timeline });
    }

    case "session_title_updated":
      return updateSession({ title: event.title });

    case "turn_completed": {
      const stopped = stopStreamingBlocks(session.timeline, mutateInPlace);
      let timeline = stopped;
      const completedAt = replay ? undefined : Date.now();
      for (let i = timeline.length - 1; i >= 0; i--) {
        const item = timeline[i];
        if (item.kind === "user") break;
        if (item.kind === "assistant") {
          timeline = writableTimeline(stopped);
          timeline[i] = {
            ...item,
            stopped: event.stopReason === "cancelled",
            completedAt: item.completedAt ?? completedAt,
            model: session.models?.availableModels.find(
              (m) => m.modelId === session.models?.currentModelId,
            )?.name,
          };
          break;
        }
      }
      const index = currentTurnIndex(timeline);
      const input = timeline[index];
      if (input?.kind === "user") {
        if (timeline === stopped) timeline = writableTimeline(stopped);
        timeline[index] = { ...input, stopReason: event.stopReason, turnTokens: event.turnTokens };
      }
      const finished = completedAt !== undefined && session.runningTurn && event.stopReason !== "cancelled";
      return updateSession({
        sidebarOrderAt: finished ? new Date(completedAt).toISOString() : session.sidebarOrderAt,
        unreadReply: finished
          ? event.sessionId !== state.activeSessionId || !state.chatVisible
          : session.unreadReply,
        contextUsage: session.contextUsage && event.turnTokens
          ? { ...session.contextUsage, turnTokens: event.turnTokens }
          : session.contextUsage,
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
      if (session.starting) return state;
      return updateSession({
        live: false,
        runningTurn: false,
        pendingPermissions: [],
        pendingElicitations: [],
        timeline: stopStreamingBlocks(session.timeline).map((e) =>
          e.kind === "question" && !e.request.resolution
            ? {
                ...e,
                request: {
                  ...e.request,
                  resolution: { action: "cancel" },
                },
              }
            : e,
        ),
      });
  }
}

function workspaceFor(cwd: string, projects: WorkspaceProject[]) {
  const path = cwd.replace(/\/+$/, "") || "/";
  return projects.find((ws) => ws.rootPath === path)?.id ?? null;
}

function regroup(
  state: WorkbenchState,
  workspaces: WorkspaceProject[],
): WorkbenchState {
  const sessions = { ...state.sessions };
  for (const session of Object.values(sessions)) {
    sessions[session.id] = {
      ...session,
      workspaceId: workspaceFor(session.cwd, workspaces),
    };
  }
  const activeWorkspaceId = state.activeSessionId
    ? (sessions[state.activeSessionId]?.workspaceId ?? null)
    : (workspaces.find((ws) => ws.id === state.activeWorkspaceId)?.id ?? null);
  return { ...state, workspaces, sessions, activeWorkspaceId };
}

function restoreHistory(
  state: WorkbenchState,
  { summary, history }: LoadedSession,
  preview: boolean,
): WorkbenchState {
  const id = summary.sessionId;
  const original = state.sessions[id];
  if (!original?.starting) return state;
  // Rebuild in isolation, so replay never appends to an earlier view or
  // triggers live side effects such as approval prompts or rollback actions.
  const base: SessionViewModel = {
    ...original,
    timeline: [],
    preview,
    readOnly: !preview && summary.readOnly,
    live: !preview && !summary.readOnly,
    stale: false,
    starting: false,
    modes: summary.modes ?? null,
    models: summary.models ?? null,
    speed: summary.speed ?? null,
    pendingPermissions: [],
    pendingElicitations: [],
    terminals: {},
    fileChanges: [],
    availableCommands: [],
    contextUsage: null,
    stopReason: undefined,
    autoApprove: false,
  };
  let replay = { ...initialState, sessions: { [id]: base } };
  for (const event of history) {
    replay = reduceAcpEvent(replay, event, true, true);
  }
  const restored = replay.sessions[id];
  return {
    ...state,
    sessions: {
      ...state.sessions,
      [id]: {
        ...restored,
        modes: summary.modes ?? restored.modes,
        speed: summary.speed ?? restored.speed,
        updatedAt: original.updatedAt,
        timeline: stopStreamingBlocks(restored.timeline, true),
      },
    },
  };
}

function cancelsBrowserProbe(probe: BrowserProbe, action: Action): boolean {
  switch (action.type) {
    case "APPEND_USER_TURN":
      return action.sessionId === probe.sessionId;
    case "SELECT_INSPECTOR_TAB":
    case "NEW_INSPECTOR_TAB":
    case "OPEN_BROWSER_IN_INSPECTOR":
    case "SET_INSPECTOR_VIEW":
    case "SET_INSPECTOR_OPEN":
    case "CLOSE_INSPECTOR_TAB":
      return true;
    case "ACP_EVENT": {
      const event = action.event;
      return event.sessionId === probe.sessionId && (
        event.type === "session_closed" || event.type === "session_error" ||
        (event.type === "turn_completed" && event.stopReason === "cancelled")
      );
    }
    default:
      return false;
  }
}

export function reducer(state: WorkbenchState, action: Action): WorkbenchState {
  let next = reduceWorkbench(state, action);
  // Only follow a chat with an existing preview. Leave other inspector tools alone.
  if (next.activeSessionId !== state.activeSessionId && next.activeSessionId &&
      next.inspectorTabs.some((tab) => tab.id === next.activeInspectorTabId && tab.view === "browser")) {
    const preview = chatBrowser(next);
    if (preview) next = { ...next, activeInspectorTabId: preview.id };
  }

  if (next.nativeBrowser && next.activeInspectorTabId !== state.activeInspectorTabId) {
    const selected = next.inspectorTabs.find((t) => t.id === next.activeInspectorTabId);
    if (selected?.view === "browser") {
      next = { ...next, inspectorTabs: next.inspectorTabs.map((t) =>
        t.view === "browser" && t.workspaceId === selected.workspaceId &&
          t.browserSessionId === selected.browserSessionId
          ? { ...t, browserActive: t === selected } : t) };
    }
  }

  const id = state.activeSessionId;
  const hidBrowser = (action.type === "SET_INSPECTOR_OPEN" && !action.open) ||
    (action.type === "CLOSE_INSPECTOR_TAB" &&
      state.inspectorTabs.some((t) => t.id === action.id && t.view === "browser"));
  if (hidBrowser && id && next.sessions[id]?.runningTurn) {
    const session = { ...next.sessions[id], browserRevealMuted: true };
    return {
      ...next,
      browserProbe: undefined,
      sessions: { ...next.sessions, [id]: session },
    };
  }

  // Discard late probe results when the user changes context during IPC.
  const probe = next.browserProbe;
  if (probe && (probe.sessionId !== next.activeSessionId || probe.workspaceId !== next.activeWorkspaceId ||
      !canRevealBrowser(next) || cancelsBrowserProbe(probe, action))) {
    return { ...next, browserProbe: undefined };
  }
  return next;
}

function reduceWorkbench(state: WorkbenchState, action: Action): WorkbenchState {
  switch (action.type) {
    case "BOOTSTRAPPED": {
      return {
        ...state,
        loading: false,
        agents: action.agents,
        workspaces: action.workspaces,
        theme: action.theme,
      };
    }

    case "ARCHIVE_CHANGED": {
      const session = state.sessions[action.id];
      if (!session) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.id]: { ...session, archivedAt: action.archivedAt },
        },
      };
    }

    case "SYNC_SESSIONS": {
      const sessions = { ...state.sessions };
      const provider = action.provider;
      const existing = new Map(
        Object.values(sessions)
          .filter((s) => providerKey(s.provider) === providerKey(provider))
          .map((s) => [s.acpSessionId, s]),
      );
      const seen = new Set<string>();
      for (const item of action.items) {
        if (seen.has(item.sessionId)) continue;
        seen.add(item.sessionId);
        const prior = existing.get(item.sessionId);
        const id = prior?.id ?? providerKey(provider) + ":" + item.sessionId;
        // CLI indexes can lag behind a live turn. Keep the newest known activity.
        const previousTime = prior ? Date.parse(prior.updatedAt) : 0;
        const listedTime = item.updatedAt ? Date.parse(item.updatedAt) : NaN;
        const updatedAt =
          item.updatedAt && listedTime > previousTime
            ? item.updatedAt
            : (prior?.updatedAt ?? new Date(0).toISOString());
        const metadata = {
          id,
          provider,
          acpSessionId: item.sessionId,
          cwd: item.cwd,
          workspaceId: workspaceFor(item.cwd, state.workspaces),
          title:
            item.title?.trim() ||
            prior?.title ||
            providerDisplayName(provider) + " 会话",
          indexed: true,
          // Codex reports archive state, not the time of the operation.
          archivedAt:
            provider === "codex" && item.archivedAt && prior?.archivedAt
              ? prior.archivedAt
              : item.archivedAt,
          updatedAt,
        };
        if (prior) {
          if (
            prior.runningTurn ||
            prior.starting ||
            prior.pendingPermissions.length ||
            prior.pendingElicitations.length
          )
            continue;
          const changed =
            action.completedId !== id &&
            (prior.live || prior.readOnly || prior.preview) &&
            prior.indexed &&
            (prior.cwd !== item.cwd || listedTime > previousTime);
          sessions[id] = {
            ...prior,
            ...metadata,
            stale: prior.stale || changed,
          };
        } else {
          sessions[id] = {
            ...metadata,
            live: false,
            starting: false,
            runningTurn: false,
            autoApprove: false,
            thinkingEffort: state.defaultThinkingEffort,
            contextUsage: null,
            modes: null,
            models: null,
            speed: null,
            availableCommands: [],
            timeline: [],
            terminals: {},
            pendingPermissions: [],
            pendingElicitations: [],
            fileChanges: [],
          };
        }
      }
      for (const session of existing.values()) {
        if (
          session.indexed &&
          !seen.has(session.acpSessionId) &&
          !session.live &&
          !session.starting &&
          session.id !== state.activeSessionId
        )
          delete sessions[session.id];
      }
      const activeWorkspaceId = state.activeSessionId
        ? (sessions[state.activeSessionId]?.workspaceId ?? null)
        : state.activeWorkspaceId;
      return { ...state, sessions, activeWorkspaceId };
    }

    case "LOAD_START":
    case "LOAD_FAILED": {
      const id = action.sessionId;
      const session = state.sessions[id];
      if (!session) return state;
      return {
        ...state,
        bannerError:
          id === state.activeSessionId
            ? action.type === "LOAD_FAILED"
              ? action.message
              : null
            : state.bannerError,
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            live: false,
            preview: false,
            starting: action.type === "LOAD_START",
            stale: false,
          },
        },
      };
    }
    case "LOAD_SUCCESS":
      return restoreHistory(state, action.result, action.preview);

    case "SET_AGENTS":
      return { ...state, agents: action.agents };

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

    case "SELECT_WORKSPACE":
      return {
        ...state,
        activeWorkspaceId: action.workspaceId,
        activeSessionId: null,
        bannerError: null,
      };

    case "UPSERT_WORKSPACE": {
      const exists = state.workspaces.some((w) => w.id === action.workspace.id);
      const nextWorkspaces = exists
        ? state.workspaces.map((w) =>
            w.id === action.workspace.id ? action.workspace : w,
          )
        : [...state.workspaces, action.workspace];
      return regroup(state, nextWorkspaces);
    }

    case "REMOVE_WORKSPACE":
      return regroup(
        state,
        state.workspaces.filter((w) => w.id !== action.workspaceId),
      );

    case "SET_CHAT_VISIBLE": {
      if (state.chatVisible === action.visible) return state;
      const active = state.activeSessionId && state.sessions[state.activeSessionId];
      return {
        ...state,
        chatVisible: action.visible,
        sessions: action.visible && active && active.unreadReply
          ? { ...state.sessions, [active.id]: { ...active, unreadReply: false } }
          : state.sessions,
      };
    }

    case "SELECT_SESSION": {
      const target = action.sessionId ? state.sessions[action.sessionId] : null;
      return {
        ...state,
        activeSessionId: action.sessionId,
        sessions: target?.unreadReply
          ? { ...state.sessions, [target.id]: { ...target, unreadReply: false } }
          : state.sessions,
        sessionOpenCount: state.sessionOpenCount + 1,
        bannerError: null,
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
        speed: action.summary.speed ?? existing?.speed ?? null,
        availableCommands: state.pendingCommands?.get(id) ?? existing?.availableCommands ?? [],
        timeline: existing?.timeline ?? [],
        terminals: existing?.terminals ?? {},
        pendingPermissions: existing?.pendingPermissions ?? [],
        pendingElicitations: existing?.pendingElicitations ?? [],
        fileChanges: existing?.fileChanges ?? [],
        updatedAt: new Date().toISOString(),
      };
      const sessions = { ...state.sessions };
      // A background list may already have observed session/new.
      delete sessions[providerKey(vm.provider) + ":" + vm.acpSessionId];
      sessions[id] = vm;
      const pendingCommands = new Map(state.pendingCommands);
      pendingCommands.delete(id);
      return {
        ...state,
        pendingCommands,
        sessions,
        activeSessionId: action.focus ? id : state.activeSessionId,
        activeWorkspaceId: action.focus
          ? action.workspaceId
          : state.activeWorkspaceId,
      };
    }

    case "APPEND_USER_TURN": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      const createdAt = new Date().toISOString();
      const isFirstUserTurn = !s.timeline.some((t) => t.kind === "user");
      const autoTitle = isFirstUserTurn
        ? visiblePrompt(action.text).trim().split("\n")[0].slice(0, 38) || s.title
        : s.title;

      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            title: autoTitle,
            runningTurn: true,
            unreadReply: false,
            browserRevealMuted: false,
            stopReason: undefined,
            timeline: [
              ...s.timeline,
              {
                id: action.turnId,
                modelId: s.models?.currentModelId,
                kind: "user",
                text: action.text,
                noteIds: action.noteIds,
                attachments: action.attachments,
                files: action.files,
                createdAt,
              },
            ],
            sidebarOrderAt: s.sidebarOrderAt ?? s.updatedAt,
            updatedAt: createdAt,
          },
        },
      };
    }

    case "PROMPT_PREPARED": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      const timeline = s.timeline.map(entry => entry.kind === "user" && entry.id === action.turnId
        ? { ...entry, preparedText: action.text } : entry);
      return { ...state, sessions: { ...state.sessions, [s.id]: { ...s, timeline } } };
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

    case "SWITCHING_MODE": {
      const session = state.sessions[action.sessionId];
      if (!session) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: { ...session, switchingMode: action.pending },
        },
      };
    }

    case "SET_SESSION_MODE": {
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

    case "SET_SESSION_MODEL": {
      const s = state.sessions[action.sessionId];
      if (!s?.models) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            models: { ...s.models, currentModelId: action.modelId },
            modes: action.modes ?? s.modes,
          },
        },
      };
    }

    case "SET_SESSION_SPEED": {
      const s = state.sessions[action.sessionId];
      if (!s) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            ...s,
            speed: action.speed,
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

    case "SELECT_INSPECTOR_TAB":
      return { ...state, activeInspectorTabId: action.id };

    case "CLOSE_INSPECTOR_TAB": {
      const index = state.inspectorTabs.findIndex((tab) => tab.id === action.id);
      if (index < 0) return state;
      const tabs = state.inspectorTabs.filter((tab) => tab.id !== action.id);
      if (!tabs.length) {
        const id = state.nextInspectorTabId;
        return {
          ...state,
          inspectorOpen: false,
          inspectorTabs: [{ id, view: "launcher" }],
          activeInspectorTabId: id,
          nextInspectorTabId: id + 1,
        };
      }
      const closing = state.inspectorTabs[index];
      const sibling = state.nativeBrowser && closing.view === "browser" ? tabs.filter((tab) =>
        tab.view === "browser" && tab.workspaceId === closing.workspaceId &&
        tab.browserSessionId === closing.browserSessionId).at(-1) : undefined;
      return {
        ...state,
        inspectorTabs: tabs,
        activeInspectorTabId: state.activeInspectorTabId === action.id
          ? (sibling ?? tabs[index] ?? tabs[index - 1]).id
          : state.activeInspectorTabId,
      };
    }

    case "SET_INSPECTOR_VIEW": {
      if (action.view === "canvas" || action.view === "git" || action.view === "notes") {
        const existing = state.inspectorTabs.find((tab) => tab.view === action.view);
        if (existing) return { ...state, activeInspectorTabId: existing.id };
      }
      const next: InspectorTab = { id: state.activeInspectorTabId, view: action.view };
      if (action.view === "terminal") {
        next.workspaceId = state.activeWorkspaceId;
        next.terminalNumber = 1 + state.inspectorTabs.reduce(
          (max, tab) => Math.max(max, tab.terminalNumber ?? 0),
          0,
        );
      } else if (action.view === "browser") {
        Object.assign(next, newBrowser(state, next.id));
        next.browserUrl = action.browserUrl;
      }
      return {
        ...state,
        inspectorTabs: state.inspectorTabs.map((tab) => tab.id === next.id ? next : tab),
      };
    }

    case "NATIVE_BROWSER":
      return state.nativeBrowser ? syncNativeBrowser(state, action.event) : state;

    case "SYNC_BROWSER_TABS":
      return bindBrowserOwners(reconcileBrowserTabs(state, action), action.workspaceId);

    case "BROWSER_OWNERS": {
      if (state.nativeBrowser) return state;
      const browserOwners = new Map(state.browserOwners);
      if (Object.keys(action.owners).length) browserOwners.set(action.workspaceId, action.owners);
      else browserOwners.delete(action.workspaceId);
      return bindBrowserOwners({ ...state, browserOwners }, action.workspaceId);
    }

    case "BROWSER_ACTION": {
      const { event } = action;
      const session = state.sessions[event.sessionId];
      if (!event.reveal || !canRevealBrowser(state) ||
          event.sessionId !== state.activeSessionId || event.workspaceId !== state.activeWorkspaceId ||
          !session?.runningTurn || session.readOnly || session.browserRevealMuted ||
          session.workspaceId !== state.activeWorkspaceId) return state;
      if (state.nativeBrowser) {
        if (!event.tabId || event.phase === "failed" || event.phase === "started") return state;
        const tab = workspaceBrowsers(state).find((t) =>
          t.nativePage?.id === event.tabId && t.browserSessionId === event.sessionId);
        return tab ? { ...state, inspectorOpen: true, activeInspectorTabId: tab.id } : state;
      }
      if (event.phase !== "started") return state;
      return focusOrOpenBrowserInspector({ ...state, browserProbe: undefined }, true);
    }

    case "BROWSER_PROBED": {
      if (state.browserProbe !== action.probe) return state;
      const next = { ...state, browserProbe: undefined };
      return action.ready ? focusOrOpenBrowserInspector(next, true) : next;
    }

    case "OPEN_BROWSER_IN_INSPECTOR":
      return focusOrOpenBrowserInspector(state);

    case "OPEN_GIT_IN_INSPECTOR":
    case "OPEN_NOTES_IN_INSPECTOR": {
      const view = action.type === "OPEN_GIT_IN_INSPECTOR" ? "git" : "notes";
      const existing = state.inspectorTabs.find((tab) => tab.view === view);
      if (existing) {
        return { ...state, inspectorOpen: true, activeInspectorTabId: existing.id };
      }
      const activeTab = state.inspectorTabs.find((t) => t.id === state.activeInspectorTabId);
      if (activeTab?.view === "launcher") {
        return {
          ...state,
          inspectorOpen: true,
          inspectorTabs: state.inspectorTabs.map((t) =>
            t.id === activeTab.id ? { id: activeTab.id, view } : t,
          ),
        };
      }
      const id = state.nextInspectorTabId;
      return {
        ...state,
        inspectorOpen: true,
        inspectorTabs: [...state.inspectorTabs, { id, view }],
        activeInspectorTabId: id,
        nextInspectorTabId: id + 1,
      };
    }

    case "NEW_INSPECTOR_TAB": {
      if (action.browserUrl) {
        const existing = workspaceBrowsers(state).find((tab) =>
          tab.browserSessionId === state.activeSessionId && tab.browserUrl === action.browserUrl,
        );
        if (existing) return { ...state, inspectorOpen: true, activeInspectorTabId: existing.id };
      }
      const id = state.nextInspectorTabId;
      const tab: InspectorTab = action.browserUrl === undefined
        ? { id, view: "launcher" }
        : { ...newBrowser(state, id), browserUrl: action.browserUrl || undefined };
      return {
        ...state,
        inspectorOpen: true,
        inspectorTabs: [...state.inspectorTabs, tab],
        activeInspectorTabId: id,
        nextInspectorTabId: id + 1,
      };
    }

    case "SUBMIT_PERMISSION": {
      const session = state.sessions[action.sessionId];
      if (!session) return state;
      const pendingPermissions = session.pendingPermissions.map((request) =>
        request.approvalId === action.approvalId
          ? { ...request, submitting: !action.error, error: action.error }
          : request,
      );
      return {
        ...state,
        sessions: { ...state.sessions, [session.id]: { ...session, pendingPermissions } },
      };
    }

    case "SET_ROLLBACK": {
      const session = state.sessions[action.sessionId];
      if (!session) return state;
      const fileChanges = session.fileChanges.map((change) =>
        change.id === action.changeId ? { ...change, rollback: action.rollback } : change,
      );
      return {
        ...state,
        sessions: { ...state.sessions, [session.id]: { ...session, fileChanges } },
      };
    }

    case "SET_BANNER_ERROR":
      return { ...state, bannerError: action.message };

    case "ACP_EVENT":
      return reduceAcpEvent(state, action.event);
  }
}

export function useWorkbenchController(bridge: HostBridge) {
  const [state, dispatch] = useReducer(reducer, initialState);
  useEffect(() => {
    if (state.nativeBrowser) return onNativeBrowser((event) => dispatch({ type: "NATIVE_BROWSER", event }));
  }, [state.nativeBrowser]);
  useEffect(() => onBrowserAction((event) => dispatch({ type: "BROWSER_ACTION", event })), []);
  useEffect(() => {
    const probe = state.browserProbe;
    if (!probe) return;
    let cancelled = false;
    // Coalesce the tool and terminal notifications of a single command.
    const timer = window.setTimeout(async () => {
      const ready = await hasWorkspaceBrowserPage(probe.workspaceId, probe.session).catch(() => false);
      if (!cancelled) dispatch({ type: "BROWSER_PROBED", probe, ready });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state.browserProbe]);

  const options = useChatOptions(bridge, state.agents);
  const navigation = useRef(0);
  const latestSessions = useRef(state.sessions);
  latestSessions.current = state.sessions;
  const archiveLocks = useRef(new Set<string>());
  const codexRevision = useRef(0);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const syncing = useRef(new Map<string, Promise<void>>());
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const [syncCount, setSyncCount] = useState(0);
  const syncProvider = useCallback(
    (provider: AgentProviderId, completedId?: string) => {
      if (typeof provider !== "string") return;
      const pending = syncing.current.get(provider);
      if (pending && !completedId) return pending;
      setSyncCount((n) => n + 1);
      const task = (async () => {
        if (pending) await pending;
        try {
          const revision = codexRevision.current;
          const listed = await bridge.listSessions(provider);
          // Never let an older index response overwrite a completed native change.
          if (provider === "codex" && revision !== codexRevision.current)
            return;
          const items = listed.map((item) => ({
            ...item,
            archivedAt: archiveTime(provider, item),
          }));
          dispatch({ type: "SYNC_SESSIONS", provider, items, completedId });
          setSyncErrors((errors) => ({ ...errors, [provider]: "" }));
        } catch (error) {
          setSyncErrors((errors) => ({
            ...errors,
            [provider]: providerDisplayName(provider) + "：" + String(error),
          }));
        } finally {
          setSyncCount((n) => n - 1);
        }
      })();
      syncing.current.set(provider, task);
      void task.then(() => {
        if (syncing.current.get(provider) === task)
          syncing.current.delete(provider);
      });
      return task;
    },
    [bridge],
  );

  const refreshSessions = useCallback(() => {
    for (const agent of state.agents) {
      if (agent.acpReady) syncProvider(agent.provider);
    }
  }, [state.agents, syncProvider]);

  useEffect(() => {
    window.addEventListener("focus", refreshSessions);
    return () => window.removeEventListener("focus", refreshSessions);
  }, [refreshSessions]);

  useEffect(() => {
    // Keep the pre-paint preference until the host has supplied its saved value.
    if (state.loading) return;
    applyDocumentTheme(state.theme);
    if (state.theme !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyDocumentTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [state.loading, state.theme]);

  const [indexed, setIndexed] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [skipSplash, setSkipSplash] = useState(false);
  const starting = !skipSplash && !(indexed && modelsReady && historyReady);
  const startup = !starting
    ? null
    : state.loading
      ? "正在检测本地 CLI"
      : !indexed
        ? "正在同步会话列表"
        : !historyReady
          ? "正在读取最近对话"
          : "正在读取模型配置";

  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => setSkipSplash(true), 12000);
    return () => window.clearTimeout(timer);
  }, [starting]);

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    const frames = streamFrames((event) => dispatch({ type: "ACP_EVENT", event }));
    void bridge
      .subscribeEvents((ev) => {
        if (mounted) frames.push(ev);
      })
      .then((unsub) => {
        if (mounted) {
          unsubscribe = unsub;
        } else {
          unsub();
        }
      });

    // Skip the discarded StrictMode mount before launching any CLI processes.
    queueMicrotask(async () => {
      if (!mounted) return;
      const [agents, workspaces, theme] = await Promise.all([
        bridge.listAgentPresets().catch(() => []),
        bridge.listWorkspaces().catch(() => []),
        bridge.getThemePreference().catch(() => "system" as const),
      ]);
      if (!mounted) return;
      applyDocumentTheme(theme);
      dispatch({ type: "BOOTSTRAPPED", agents, workspaces, theme });
      const installed = agents.filter((agent) => agent.acpReady);
      void Promise.all(
        installed.map((agent) => syncProvider(agent.provider)),
      ).then(() => mounted && setIndexed(true));
      void Promise.all(
        installed
          .filter((agent) => agent.handshakeOk !== false)
          .map((agent) => options.load(agent.provider)),
      ).then(() => mounted && setModelsReady(true));
    });

    return () => {
      mounted = false;
      frames.dispose();
      unsubscribe?.();
    };
  }, [bridge]);

  const refreshAgents = useCallback(async () => {
    const agents = await bridge.listAgentPresets();
    dispatch({ type: "SET_AGENTS", agents });
    for (const agent of agents) {
      if (!agent.acpReady) continue;
      syncProvider(agent.provider);
      if (agent.handshakeOk !== false) void options.load(agent.provider, true);
    }
    return agents;
  }, [bridge, syncProvider, options.load]);

  const updateOneAgent = useCallback((agent: AgentHealthStatus) => {
    dispatch({ type: "UPDATE_ONE_AGENT", agent });
  }, []);

  const setTheme = useCallback(
    async (theme: ThemePreference) => {
      applyDocumentTheme(theme);
      dispatch({ type: "SET_THEME", theme });
      try {
        await bridge.setThemePreference(theme);
        if (
          theme === "system" &&
          !document.documentElement.hasAttribute("data-theme")
        ) {
          applyDocumentTheme("system");
        }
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
      if (archiveLocks.current.size) {
        throw new Error("正在处理归档操作，请稍后再移除项目");
      }
      const remaining = workspaceActiveSessions(
        Object.values(latestSessions.current),
        workspaceId,
      );
      if (remaining.length) {
        throw new Error(
          `该项目下还有 ${remaining.length} 个未归档对话，请全部归档后再移除`,
        );
      }
      await bridge.removeWorkspace(workspaceId);
      dispatch({ type: "REMOVE_WORKSPACE", workspaceId });
    },
    [bridge],
  );

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const newChat = useCallback((workspaceId: string | null, provider?: AgentProviderId) => {
    navigation.current++;
    optionsRef.current.reset(provider);
    dispatch({ type: "SELECT_WORKSPACE", workspaceId });
  }, []);

  const selectDraftWorkspace = useCallback((workspaceId: string | null) => {
    navigation.current++;
    dispatch({ type: "SELECT_WORKSPACE", workspaceId });
  }, []);

  const activeWorkspace = useMemo(
    () =>
      state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? null,
    [state.workspaces, state.activeWorkspaceId],
  );
  const activeWorkspaceRef = useRef<WorkspaceProject | null>(null);
  activeWorkspaceRef.current = activeWorkspace;

  const activeSession = useMemo(
    () =>
      state.activeSessionId
        ? (state.sessions[state.activeSessionId] ?? null)
        : null,
    [state.sessions, state.activeSessionId],
  );
  const activeSessionRef = useRef<SessionViewModel | null>(null);
  activeSessionRef.current = activeSession;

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

  const restoring = useRef(new Set<string>());
  const restore = useCallback(
    async (session: SessionViewModel, preview = false) => {
      const { id, provider, acpSessionId, cwd } = session;
      if (
        archiveLocks.current.has(id) ||
        session.archivedAt ||
        restoring.current.has(id) ||
        session.runningTurn ||
        session.starting ||
        session.pendingPermissions.length ||
        session.pendingElicitations.length
      )
        return;
      restoring.current.add(id);
      dispatch({ type: "LOAD_START", sessionId: id });
      try {
        const modeId = preview ? undefined : resolveRestoreMode(session);
        const speed = preview ? undefined : resolveRestoreSpeed(session);
        if (session.live) await bridge.closeSession(id);
        const result = await bridge.loadSession(
          provider,
          id,
          acpSessionId,
          cwd,
          preview,
          modeId,
          speed,
        );
        dispatch({ type: "LOAD_SUCCESS", result, preview });
      } catch (error) {
        dispatch({
          type: "LOAD_FAILED",
          sessionId: id,
          message: "无法恢复会话：" + String(error),
        });
      } finally {
        restoring.current.delete(id);
      }
    },
    [bridge],
  );

  useEffect(() => {
    const current = activeSessionRef.current;
    if (current?.archivedAt) {
      newChat(current.workspaceId);
    } else if (current?.stale || current?.preview) {
      void restore(current);
    }
  }, [
    activeSession?.id,
    activeSession?.archivedAt,
    activeSession?.stale,
    activeSession?.preview,
    restore,
    newChat,
  ]);

  const changeArchive = useCallback(async (ids: string[], archived: boolean) => {
    if (archiveLocks.current.size) throw new Error("正在处理其他归档请求");
    const done: string[] = [];
    const failures: string[] = [];
    archiveLocks.current = new Set(ids);
    setArchiveBusy(true);
    try {
      for (const id of ids) {
        const session = latestSessions.current[id];
        if (!session || !!session.archivedAt === archived) continue;
        if (!canArchive(session) || restoring.current.has(id)) {
          failures.push(session.title + "：会话正在使用");
          continue;
        }
        try {
          if (session.provider === "codex") {
            if (session.live) await bridge.closeSession(id);
            await bridge.setCodexArchived(session.acpSessionId, archived);
            codexRevision.current++;
          } else {
            setHidden(session, archived);
          }
          dispatch({
            type: "ARCHIVE_CHANGED",
            id,
            archivedAt: archived ? Date.now() : 0,
          });
          done.push(id);
        } catch (error) {
          failures.push(session.title + "：" + String(error));
        }
      }
    } finally {
      archiveLocks.current.clear();
      setArchiveBusy(false);
    }
    return { done, failures };
  }, [bridge]);

  const setChatVisible = useCallback((visible: boolean) => {
    dispatch({ type: "SET_CHAT_VISIBLE", visible });
  }, []);

  const selectSession = useCallback(
    (sessionId: string | null) => {
      const currentSessions = latestSessions.current;
      if (
        sessionId &&
        (archiveLocks.current.has(sessionId) ||
          currentSessions[sessionId]?.archivedAt)
      )
        return;
      navigation.current++;
      dispatch({ type: "SELECT_SESSION", sessionId });
      const session = sessionId && currentSessions[sessionId];
      if (!session) return;
      if (!session.live || session.stale) void restore(session);
      else if (!session.runningTurn) syncProvider(session.provider);
    },
    [restore, syncProvider],
  );

  async function disconnectSession(sessionId: string) {
    const session = state.sessions[sessionId];
    if (
      !session?.live ||
      session.runningTurn ||
      session.pendingPermissions.length ||
      session.pendingElicitations.length
    )
      return;
    if (state.activeSessionId === sessionId) newChat(session.workspaceId);
    try {
      await bridge.closeSession(sessionId);
      syncProvider(session.provider);
    } catch (error) {
      dispatch({ type: "SET_BANNER_ERROR", message: String(error) });
    }
  }

  // A new conversation has no session ID until its first message. Only the
  // still-selected, unassigned preview may follow that newly created session.
  const draftPreview = useRef<InspectorTab | undefined>(undefined);
  draftPreview.current = state.nativeBrowser && state.inspectorOpen && !state.activeSessionId
    ? state.inspectorTabs.find(t => t.id === state.activeInspectorTabId && t.view === "browser" &&
      t.workspaceId === state.activeWorkspaceId && t.browserSessionId === null)
    : undefined;

  const sendPrompt = useCallback(
    async (
      rawText: string,
      files: PromptAttachment[] = [],
      onTarget?: (id: string) => void,
      sessionId?: string,
      notes?: NoteReference[],
    ) => {
      const attachments = files.map(({ name, content, previewImageUrl }) =>
        content.type === "image"
          ? {
              name,
              imageUrl: `data:${content.mimeType};base64,${content.data}`,
            }
          : previewImageUrl
            ? {
                name,
                imageUrl: previewImageUrl,
              }
            : name,
      );
      const text = rawText.trim();
      if (!text && !files.length) return false;

      const targetSession = sessionId
        ? (latestSessions.current[sessionId] ?? null)
        : activeSessionRef.current;
      if (sessionId && !targetSession) return false;
      if (
        targetSession &&
        (archiveLocks.current.has(targetSession.id) ||
          targetSession.archivedAt ||
          !targetSession.live ||
          targetSession.starting ||
          targetSession.switchingMode ||
          targetSession.stale)
      )
        return false;
      let targetSessionId = targetSession?.id ?? null;
      const currentOptions = optionsRef.current;
      const provider = targetSession?.provider ?? currentOptions.provider;
      if (!targetSessionId) {
        const workspaceId = activeWorkspaceRef.current?.id ?? null;
        const title =
          visiblePrompt(text).split("\n")[0].slice(0, 38) ||
          files[0]?.name ||
          providerDisplayName(provider);
        const position = navigation.current;
        const preview = draftPreview.current;
        try {
          dispatch({ type: "SET_BANNER_ERROR", message: null });
          const summary = await bridge.startSession({
            workspaceId,
            provider,
            modelId: currentOptions.modelId,
            modeId: currentOptions.modeId,
            speed: currentOptions.speedValue,
          });
          if (summary.modes?.currentModeId) {
            saveSessionMode(
              summary.provider,
              summary.acpSessionId,
              summary.modes.currentModeId,
            );
          }
          if (summary.speed?.currentValue) {
            saveSessionSpeed(
              summary.provider,
              summary.acpSessionId,
              summary.speed.currentValue,
            );
          }
          targetSessionId = summary.sessionId;
          if (preview && position === navigation.current && draftPreview.current?.id === preview.id) {
            await bindNativeBrowser(workspaceId, preview.id, draftPreview.current.browserTabId, targetSessionId)
              .catch((error) => console.warn("未能关联当前预览", error));
          }
          dispatch({
            type: "UPSERT_LIVE_SESSION",
            summary,
            workspaceId,
            title,
            autoApprove: false,
            focus: position === navigation.current,
          });
          onTarget?.(targetSessionId);
        } catch (err) {
          dispatch({ type: "SET_BANNER_ERROR", message: String(err) });
          return false;
        }
      }

      const turnId = crypto.randomUUID();
      dispatch({
        type: "APPEND_USER_TURN",
        turnId,
        sessionId: targetSessionId,
        text,
        noteIds: notes?.map(item => item.pageId),
        files,
        attachments,
      });

      try {
        const id = targetSessionId;
        await bridge.sendPrompt(id, wirePrompt(text), files, notes, prepared => {
          dispatch({ type: "PROMPT_PREPARED", sessionId: id, turnId, text: prepared });
        });
        syncProvider(provider, targetSessionId);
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
    [bridge, syncProvider],
  );

  const cancelTurn = useCallback(
    async (sessionId?: string) => {
      const target = sessionId
        ? (latestSessions.current[sessionId] ?? null)
        : activeSessionRef.current;
      if (!target?.live) return;
      // Acknowledging the cancellation request does not finish the ACP turn.
      await bridge.cancelPrompt(target.id);
    },
    [bridge],
  );

  const changeMode = useCallback(
    async (modeId: string) => {
      const current = activeSessionRef.current;
      if (
        !current?.live ||
        current.switchingMode ||
        current.runningTurn
      ) return;
      const sessionId = current.id;
      dispatch({ type: "SWITCHING_MODE", sessionId, pending: true });
      try {
        await bridge.setMode(sessionId, modeId);
        saveSessionMode(
          current.provider,
          current.acpSessionId,
          modeId,
        );
        optionsRef.current.rememberMode(current.provider, modeId);
        dispatch({
          type: "SET_SESSION_MODE",
          sessionId,
          modeId,
        });
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: `权限切换失败，仍使用原权限。${String(err)}`,
        });
      } finally {
        dispatch({ type: "SWITCHING_MODE", sessionId, pending: false });
      }
    },
    [bridge],
  );

  const changeModel = useCallback(
    async (modelId: string, modeId?: string) => {
      const current = activeSessionRef.current;
      if (!current?.live) return;
      try {
        let modes = current.modes;
        if (modelId !== current.models?.currentModelId) {
          const updated = await bridge.setModel(current.id, modelId);
          dispatch({
            type: "SET_SESSION_MODEL",
            sessionId: current.id,
            modelId,
            modes: updated,
          });
          modes = updated ?? modes;
        }
        if (modeId !== undefined && modeId !== modes?.currentModeId) {
          if (!modes?.availableModes.some((m) => m.id === modeId))
            throw new Error(`当前 Pi 模型不支持思考强度 ${modeId}，请重新选择`);
          await changeMode(modeId);
        }
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [bridge, changeMode],
  );

  const changeSpeed = useCallback(
    async (value: string) => {
      const current = activeSessionRef.current;
      if (
        !current?.live ||
        current.switchingMode ||
        current.runningTurn ||
        !current.speed
      )
        return;
      const sessionId = current.id;
      const currentSpeed = current.speed;
      if (currentSpeed.currentValue === value) return;
      try {
        const updated = await bridge.setSpeed(
          sessionId,
          currentSpeed.configId,
          value,
        );
        saveSessionSpeed(
          current.provider,
          current.acpSessionId,
          value,
        );
        optionsRef.current.rememberSpeed(current.provider, value);
        dispatch({
          type: "SET_SESSION_SPEED",
          sessionId,
          speed: updated ?? { ...currentSpeed, currentValue: value },
        });
      } catch (err) {
        dispatch({
          type: "SET_BANNER_ERROR",
          message: `速度模式切换失败，仍使用原模式。${String(err)}`,
        });
      }
    },
    [bridge],
  );

  const toggleAutoApprove = useCallback(
    async (enabled: boolean) => {
      const current = activeSessionRef.current;
      if (!current) return;
      dispatch({
        type: "SET_SESSION_AUTO_APPROVE",
        sessionId: current.id,
        enabled,
      });
      if (current.live) {
        await bridge.setSessionAutoApprove(current.id, enabled);
      }
    },
    [bridge],
  );

  // The request stays locked across session switches until the host resolves it.
  const resolvePermission = useCallback(
    async (approvalId: string, optionId: string | null) => {
      const current = activeSessionRef.current;
      if (!current?.live || current.readOnly) return;
      const request = current.pendingPermissions.find((p) => p.approvalId === approvalId);
      if (!request || request.submitting) return;
      const action = { type: "SUBMIT_PERMISSION", sessionId: current.id, approvalId } as const;
      dispatch(action);
      try {
        const ok = await bridge.resolvePermission(approvalId, optionId);
        if (!ok) throw Error("授权已失效，请刷新任务状态");
      } catch (error) {
        dispatch({ ...action, error: String(error) || "审批提交失败" });
      }
    },
    [bridge],
  );

  const answerQuestion = useCallback(
    async (elicitationId: string, response: ElicitationResult) => {
      const ok = await bridge.resolveElicitation(elicitationId, response);
      if (!ok) throw Error("提问已失效，请刷新任务状态");
    },
    [bridge],
  );

  const dismissNotice = useCallback(
    (noticeId: string) => {
      const current = activeSessionRef.current;
      if (!current) return;
      dispatch({
        type: "DISMISS_NOTICE",
        sessionId: current.id,
        noticeId,
      });
    },
    [],
  );

  const openBrowserTab = useCallback((browserUrl = "") => {
    dispatch({ type: "NEW_INSPECTOR_TAB", browserUrl });
  }, []);

  const openBrowserInInspector = useCallback(() => {
    dispatch({ type: "OPEN_BROWSER_IN_INSPECTOR" });
  }, []);

  const openGitInInspector = useCallback(() => {
    dispatch({ type: "OPEN_GIT_IN_INSPECTOR" });
  }, []);

  const openNotesInInspector = useCallback(() => {
    dispatch({ type: "OPEN_NOTES_IN_INSPECTOR" });
  }, []);

  const setInspectorOpen = useCallback((open: boolean) => {
    dispatch({ type: "SET_INSPECTOR_OPEN", open });
  }, []);

  const newInspectorTab = useCallback(() => {
    dispatch({ type: "NEW_INSPECTOR_TAB" });
  }, []);

  const selectInspectorTab = useCallback((id: number) => {
    dispatch({ type: "SELECT_INSPECTOR_TAB", id });
  }, []);

  const latestTabs = useRef(state.inspectorTabs);
  latestTabs.current = state.inspectorTabs;
  const closeInspectorTab = useCallback((id: number) => {
    const tab = latestTabs.current.find((t) => t.id === id);
    if (chromiumMode?.active && tab?.view === "browser") {
      void closeNativeBrowser(tab.workspaceId ?? null, id, tab.browserTabId)
        .catch((error) => console.warn("关闭原生标签页失败", error));
    }
    dispatch({ type: "CLOSE_INSPECTOR_TAB", id });
  }, []);

  const setInspectorView = useCallback((view: InspectorView, browserUrl?: string) => {
    dispatch({ type: "SET_INSPECTOR_VIEW", view, browserUrl });
  }, []);

  const clearBannerError = useCallback(() => {
    dispatch({ type: "SET_BANNER_ERROR", message: null });
  }, []);

  const syncBrowserOwners = useCallback((workspaceId: string | null, owners: Record<string, string>) => {
    dispatch({ type: "BROWSER_OWNERS", workspaceId, owners });
  }, []);

  const syncBrowserTabs = useCallback(
    (workspaceId: string | null, tabs: RemoteBrowserTab[], options?: { resetBindings?: boolean; focusActive?: boolean; isolated?: boolean }) => {
      dispatch({
        type: "SYNC_BROWSER_TABS",
        workspaceId,
        tabs,
        resetBindings: options?.resetBindings,
        isolated: options?.isolated,
        focusActive: options?.focusActive,
      });
    },
    [],
  );

  const rollbackChange = useCallback(
    async (sessionId: string, changeId: string) => {
      const action = { type: "SET_ROLLBACK", sessionId, changeId } as const;
      dispatch({ ...action, rollback: "pending" });
      try {
        await bridge.rollbackFileChange(sessionId, changeId);
        dispatch({ ...action, rollback: "done" });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        dispatch({ ...action, rollback: { error: message || "回滚失败" } });
      }
    },
    [bridge],
  );

  const { displaySession, renameSession, hasCustomTitle } = useSessionTitles();
  const exportSession = useCallback(async (id: string) => {
    try {
      let session = latestSessions.current[id];
      if (!session || session.starting) throw new Error("请在会话加载完成后重试");
      if (!session.runningTurn && (session.stale || (!session.timeline.length && !session.live))) {
        const result = await bridge.loadSession(session.provider, id, session.acpSessionId, session.cwd, true);
        const base = { ...initialState, sessions: { [id]: { ...session, starting: true } } };
        session = restoreHistory(base, result, true).sessions[id];
      }
      if (!session.timeline.length) throw new Error("没有可导出的对话记录");
      const snapshot = conversationExport(displaySession(session));
      await saveConversation(JSON.stringify(snapshot, null, 2));
    } catch (error) {
      dispatch({ type: "SET_BANNER_ERROR", message: "导出会话失败：" + String(error) });
    }
  }, [bridge, displaySession]);
  const sessionListCacheRef = useRef<{
    sessionMetas: Record<string, SessionViewModel>;
    orderedSessions: SessionViewModel[];
    archivedSessions: SessionViewModel[];
  }>({
    sessionMetas: {},
    orderedSessions: [],
    archivedSessions: [],
  });
  const { sessionMetas, orderedSessions, archivedSessions } = useMemo(() => {
    const prev = sessionListCacheRef.current;
    const prevMetas = prev.sessionMetas;
    const nextSessions = Object.values(state.sessions);
    let unchanged = nextSessions.length === Object.keys(prevMetas).length;
    const nextMetas: Record<string, SessionViewModel> = {};
    for (const raw of nextSessions) {
      const displayed = displaySession(raw);
      const existing = prevMetas[displayed.id];
      if (
        existing &&
        existing.acpSessionId === displayed.acpSessionId &&
        existing.title === displayed.title &&
        existing.workspaceId === displayed.workspaceId &&
        existing.cwd === displayed.cwd &&
        existing.provider === displayed.provider &&
        existing.live === displayed.live &&
        existing.starting === displayed.starting &&
        existing.switchingMode === displayed.switchingMode &&
        existing.runningTurn === displayed.runningTurn &&
        existing.unreadReply === displayed.unreadReply &&
        existing.readOnly === displayed.readOnly &&
        existing.preview === displayed.preview &&
        existing.indexed === displayed.indexed &&
        existing.stale === displayed.stale &&
        existing.archivedAt === displayed.archivedAt &&
        existing.stopReason === displayed.stopReason &&
        (existing.sidebarOrderAt ?? existing.updatedAt) ===
          (displayed.sidebarOrderAt ?? displayed.updatedAt) &&
        existing.pendingPermissions.length === displayed.pendingPermissions.length &&
        existing.pendingElicitations.length === displayed.pendingElicitations.length
      ) {
        nextMetas[displayed.id] = existing;
      } else {
        unchanged = false;
        nextMetas[displayed.id] = displayed;
      }
    }
    if (unchanged) return prev;
    const orderedSessions: SessionViewModel[] = [];
    const archivedSessions: SessionViewModel[] = [];
    for (const session of Object.values(nextMetas)) {
      (session.archivedAt ? archivedSessions : orderedSessions).push(session);
    }
    orderedSessions.sort(
      (a, b) =>
        Date.parse(b.sidebarOrderAt ?? b.updatedAt) -
        Date.parse(a.sidebarOrderAt ?? a.updatedAt),
    );
    archivedSessions.sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
    const next = { sessionMetas: nextMetas, orderedSessions, archivedSessions };
    sessionListCacheRef.current = next;
    return next;
  }, [state.sessions, displaySession]);

  // Don't let one slow session index consume the entire startup budget.
  const [partialIndex, setPartialIndex] = useState(false);
  useEffect(() => {
    if (indexed) return;
    const timer = window.setTimeout(() => setPartialIndex(true), 4000);
    return () => window.clearTimeout(timer);
  }, [indexed]);

  const historyStarted = useRef(false);
  useEffect(() => {
    if (historyStarted.current || (!indexed && !(partialIndex && orderedSessions.length)))
      return;
    historyStarted.current = true;
    // Each replay spawns a CLI. Limit both the retained history and concurrency.
    const queue = orderedSessions.filter((session) => session.indexed).slice(0, 5);
    async function worker() {
      while (queue.length) {
        const session = latestSessions.current[queue.shift()!.id];
        if (!session || session.live || session.readOnly || session.preview) continue;
        await restore(session, true);
      }
    }
    void Promise.all([worker(), worker()]).then(() => setHistoryReady(true));
  }, [indexed, partialIndex, orderedSessions, restore]);

  return {
    ...state,
    startup,
    activeWorkspace,
    activeSession: activeSession && displaySession(activeSession),
    renameSession,
    exportSession,
    hasCustomTitle,
    sessionMetas,
    orderedSessions,
    archivedSessions,
    archiveBusy,
    changeArchive,
    refreshAgents,
    updateOneAgent,
    setTheme,
    options,
    setThinkingEffort,
    pickAndAddWorkspace,
    addWorkspaceByPath,
    removeWorkspace,
    newChat,
    selectDraftWorkspace,
    setChatVisible,
    selectSession,
    disconnectSession,
    refreshSessions,
    syncing: syncCount > 0,
    syncError: Object.values(syncErrors).filter(Boolean).join("\n"),
    sendPrompt,
    cancelTurn,
    changeMode,
    changeModel,
    changeSpeed,
    toggleAutoApprove,
    resolvePermission,
    answerQuestion,
    dismissNotice,
    openBrowserTab,
    openBrowserInInspector,
    openGitInInspector,
    openNotesInInspector,
    syncBrowserTabs,
    syncBrowserOwners,
    rollbackChange,
    setInspectorOpen,
    newInspectorTab,
    selectInspectorTab,
    closeInspectorTab,
    setInspectorView,
    clearBannerError,
  };
}
