import type { FileChangeRecord, TerminalExitStatus, ToolCallSnapshot } from "@sololab/shared-types";
import type { MessageTurn, TimelineEntry, timelineGroups } from "./turns";

export type StreamChange = FileChangeRecord & {
  turnId?: string;
  rollback?: "pending" | "done" | { error: string };
};

export function isEditKind(kind?: string | null) {
  return kind === "edit" || kind === "move" || kind === "delete";
}

export interface TerminalLiveOutput {
  terminalId: string;
  command: string;
  output: string;
  exitStatus?: TerminalExitStatus | null;
  turnId?: string;
}

export function terminalForTool(
  tool: ToolCallSnapshot,
  terminals?: Record<string, TerminalLiveOutput>,
) {
  const id = tool.terminalId ?? (tool.kind === "execute" ? tool.toolCallId : undefined);
  return id ? terminals?.[id] : undefined;
}

interface CommandState {
  label: string;
  status?: "running" | "pending" | "error";
}

export function commandState(
  status?: string | null,
  exit?: TerminalExitStatus | null,
  stopped = false,
): CommandState {
  if (status === "cancelled" || status === "canceled") return { label: "已停止" };
  if (exit?.signal) return { label: exit.signal, status: "error" };
  if (exit?.exitCode != null) {
    return { label: `exit ${exit.exitCode}`, status: exit.exitCode === 0 ? undefined : "error" };
  }
  if (status === "failed" || status === "error") return { label: "执行失败", status: "error" };
  if (status === "completed" || exit) return { label: "已执行" };
  if (stopped) return { label: "已停止" };
  if (status === "pending") return { label: "等待执行", status: "pending" };
  return { label: "正在执行", status: "running" };
}

interface TurnResults {
  changes: StreamChange[];
  outputs: TerminalLiveOutput[];
}

export function groupResults(
  turns: MessageTurn[],
  changes: StreamChange[] = [],
  terminals?: Record<string, TerminalLiveOutput>,
) {
  const results = new Map<string | undefined, TurnResults>();
  const turnIds = new Set(turns.map((turn) => turn.id));
  const changeTurns = new Map<string, string>();
  const linked = new Set<string>();
  for (const turn of turns) {
    for (const group of turn.groups) {
      if (group.type !== "activity") continue;
      for (const step of group.steps) {
        if (step.kind !== "tool") continue;
        if (step.toolCall.fileChangeId) changeTurns.set(step.toolCall.fileChangeId, turn.id);
        const output = terminalForTool(step.toolCall, terminals);
        if (output) linked.add(output.terminalId);
      }
    }
  }

  function forTurn(id?: string) {
    const key = id && turnIds.has(id) ? id : undefined;
    let group = results.get(key);
    if (!group) {
      group = { changes: [], outputs: [] };
      results.set(key, group);
    }
    return group;
  }
  for (const change of changes) {
    const turnId = change.turnId ?? changeTurns.get(change.id);
    forTurn(turnId).changes.push(change);
  }
  for (const output of Object.values(terminals ?? {})) {
    if (!linked.has(output.terminalId)) forTurn(output.turnId).outputs.push(output);
  }
  return results;
}

// Only move a snapshot out of the turn summary when its edit is visible
// and unambiguous. A collapsed process must never hide the diff jump target.
export function inlineChanges(
  groups: ReturnType<typeof timelineGroups>,
  changes: StreamChange[] = [],
) {
  const inline = new Map<string, StreamChange>();
  if (!changes.length) return inline;
  const byId = new Map(changes.map((change) => [change.id, change]));
  for (const group of groups) {
    if (group.type !== "process" || group.folded) continue;
    for (const part of group.parts) {
      if (part.type !== "activity") continue;
      for (const step of part.steps) {
        if (step.kind !== "tool") continue;
        const tool = step.toolCall;
        if (!isEditKind(tool.kind) || tool.status !== "completed" ||
          !tool.fileChangeId || tool.locations.length !== 1 || tool.terminalId) continue;
        const change = byId.get(tool.fileChangeId);
        if (change) inline.set(change.id, change);
      }
    }
  }
  return inline;
}

function filePath(value: string) {
  const path = value.replace(/^file:\/\//, "").split(/[?#]/)[0].replace(/:\d+(?::\d+)?$/, "");
  try {
    return decodeURIComponent(path).replace(/^\.\//, "");
  } catch {
    return path;
  }
}

// Each turn keeps its own snapshots, newest first. Do not open a different
// file when a reference is missing or a short name is ambiguous.
export function findChange(changes: StreamChange[], reference: string, id?: string | null) {
  const path = filePath(reference);
  if (!path) return;
  const matches = changes.filter(({ filePath: file }) =>
    file === path || file.endsWith("/" + path) || path.endsWith("/" + file),
  );
  const exact = matches.find((change) => change.id === id) ??
    matches.find((change) => change.filePath === path);
  if (exact) return exact;
  if (new Set(matches.map((change) => change.filePath)).size === 1) return matches[0];
}

// Tool updates and their diffs can arrive in either order. Once a step owns a
// snapshot, a later write to that path must not move its jump target.
export function linkEditChanges(
  timeline: TimelineEntry[],
  changes: StreamChange[],
  turnId?: string,
  updatedTool?: ToolCallSnapshot,
) {
  if (!changes.length) return timeline;
  if (
    updatedTool &&
    (updatedTool.fileChangeId || !updatedTool.locations.length || !isEditKind(updatedTool.kind ?? "edit"))
  ) return timeline;
  const available = changes.filter((change) => change.turnId === turnId);
  if (!available.length) return timeline;

  const edits: number[] = [];
  for (let i = timeline.length - 1; i >= 0; i--) {
    const entry = timeline[i];
    if (entry.kind === "user") break;
    if (entry.kind !== "tool") continue;
    const { kind, fileChangeId, locations } = entry.toolCall;
    if (fileChangeId) {
      const index = available.findIndex((change) => change.id === fileChangeId);
      if (index >= 0) available.splice(index, 1);
    } else if (locations.length && isEditKind(kind ?? "edit")) {
      edits.push(i);
    }
  }

  let result = timeline;
  for (const i of edits) {
    if (!available.length) break;
    const entry = timeline[i];
    if (entry.kind !== "tool") continue;
    const tool = entry.toolCall;
    for (const { path } of tool.locations) {
      const change = findChange(available, path);
      if (!change) continue;
      if (result === timeline) result = [...timeline];
      result[i] = {
        ...entry,
        toolCall: {
          ...tool,
          kind: tool.kind ?? "edit",
          fileChangeId: change.id,
          additions: change.additions,
          deletions: change.deletions,
        },
      };
      available.splice(available.indexOf(change), 1);
      break;
    }
  }
  return result;
}
