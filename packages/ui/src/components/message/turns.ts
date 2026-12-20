import type {
  AgentProviderId,
  ContextUsageSnapshot,
  PendingPermissionRequest,
  ToolCallSnapshot,
  MessagePhase,
  PlanEntry,
  PromptAttachment,
  ElicitationQuestionRequest,
  MultimodalStreamItem,
  StreamNoticeInfo,
  SubagentProgressInfo,
} from "@sololab/shared-types";
export type TimelineEntry =
  | { id: string; kind: "approval"; approvalId: string; request?: PendingPermissionRequest; decision?: string }
  | {
      id: string;
      kind: "user";
      text: string;
      noteIds?: string[];
      preparedText?: string;
      replayText?: string;
      stopReason?: string;
      turnTokens?: ContextUsageSnapshot["turnTokens"];
      contextUsage?: ContextUsageSnapshot;
      modelId?: string;
      attachments?: (string | { name: string; imageUrl: string })[];
      createdAt: string;
      files?: PromptAttachment[];
    }
  | { id: string; kind: "plan"; entries: PlanEntry[] }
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
      phase?: MessagePhase;
      messageId?: string | null;
      text: string;
      streaming: boolean;
      model?: string;
      stopped?: boolean;
      completedAt?: number;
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
      title?: string;
      actionLabel?: string;
      message: string;
    };

export type ExecutionStep = Extract<
  TimelineEntry,
  { kind: "thought" | "tool" | "subagent" }
>;

type Group =
  | { type: "entry"; entry: Exclude<TimelineEntry, ExecutionStep> }
  | { type: "activity"; steps: ExecutionStep[]; id: string };

export type MessageTurn = {
  id: string;
  groups: Group[];
  answer?: string;
  createdAt?: string;
  failed: boolean;
};

// Codex sends an ordinary call_* text fallback immediately before its async form.
// Keep it on replay when no interactive request follows, or if it adds any prose.
function questionEcho(reply: TimelineEntry, next?: TimelineEntry) {
  if (reply.kind !== "assistant" || !reply.messageId?.startsWith("call_") ||
      next?.kind !== "question" || next.request.toolCallId) return false;
  const [field, second] = next.request.fields;
  if (!field || second || field.label !== next.request.message || !field.options?.length) return false;
  const options = field.options.filter((item) => item.id !== "None of the above");
  return reply.text.trim() === [field.label, ...options.map((item) => "- " + item.label)].join("\n");
}

// Only merge adjacent events. An approval, error or reply is an ordering boundary.
export function groupTurns(entries: TimelineEntry[], awaiting?: ReadonlySet<string>, provider?: AgentProviderId) {
  const questionToolIds = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === "question" && entry.request?.toolCallId) {
      questionToolIds.add(entry.request.toolCallId);
    }
  }
  const turns: MessageTurn[] = [];
  let turn: MessageTurn | undefined;
  for (const [index, entry] of entries.entries()) {
    if (provider === "codex" && questionEcho(entry, entries[index + 1])) continue;
    if (
      entry.kind === "tool" &&
      entry.toolCall.toolCallId &&
      // A server form can refer to a real MCP call with its own result.
      ((!entry.toolCall.isMcp && questionToolIds.has(entry.toolCall.toolCallId)) ||
        (entry.toolCall.status === "pending" && awaiting?.has(entry.toolCall.toolCallId)))
    ) {
      continue;
    }
    if (!turn || entry.kind === "user") {
      turn = {
        id: entry.id,
        groups: [],
        createdAt: entry.kind === "user" ? entry.createdAt : undefined,
        failed: false,
      };
      turns.push(turn);
    }
    if (entry.kind === "assistant") {
      if (!entry.text.trim() && !entry.stopped) continue;
      if (entry.phase !== "commentary" && entry.phase !== "partial_answer") {
        turn.answer = entry.id;
      }
    }
    if (entry.kind === "error") turn.failed = true;
    if (
      entry.kind === "thought" ||
      entry.kind === "tool" ||
      entry.kind === "subagent"
    ) {
      if (entry.kind === "thought" && !entry.text.trim()) continue;
      const previous: Group | undefined = turn.groups.at(-1);
      if (previous?.type === "activity") previous.steps.push(entry);
      else turn.groups.push({ type: "activity", id: entry.id, steps: [entry] });
    } else {
      turn.groups.push({ type: "entry", entry });
    }
  }
  return turns;
}

// Keep deliverables and unresolved decisions visible even after a reply arrives.
type KeepReply = (entry: Extract<TimelineEntry, { kind: "assistant" }>) => boolean;

export function splitTurn(turn: MessageTurn, unfinished = false, preserve?: KeepReply) {
  const process: Group[] = [];
  const answer = turn.groups.find(
    (group) =>
      group.type === "entry" &&
      group.entry.kind === "assistant" &&
      group.entry.id === turn.answer,
  );
  if (
    unfinished ||
    turn.failed ||
    answer?.type !== "entry" ||
    answer.entry.kind !== "assistant" ||
    answer.entry.streaming ||
    turn.groups.slice(turn.groups.indexOf(answer) + 1).some((g) =>
      g.type === "activity" && g.steps.some((s) => s.kind === "tool")) ||
    answer.entry.stopped ||
    !answer.entry.text.trim()
  ) {
    return { visible: turn.groups, process };
  }

  // ACP may split a single answer into text, image and further text events.
  let answerStart = turn.groups.indexOf(answer);
  while (answerStart > 0) {
    const previous = turn.groups[answerStart - 1];
    const current = turn.groups[answerStart];
    if (previous.type !== "entry" || current.type !== "entry") break;
    if (
      previous.entry.kind === "media" ||
      (previous.entry.kind === "assistant" && current.entry.kind === "media")
    ) {
      answerStart--;
    } else break;
  }

  const visible: Group[] = [];
  for (const [index, group] of turn.groups.entries()) {
    if (group.type === "activity") {
      process.push(group);
      continue;
    }
    const entry = group.entry;
    const historical =
      (entry.kind === "assistant" && index < answerStart && !preserve?.(entry)) ||
      (entry.kind === "approval" && entry.decision) || entry.kind === "plan";
    (historical ? process : visible).push(group);
  }
  return { visible, process };
}

type ProcessGroup = { type: "process"; folded: boolean; id: string; parts: Group[] };

// Preserve boundaries such as media, notices and pending decisions in source order.
export function timelineGroups(turn: MessageTurn, unfinished = false, preserve?: KeepReply) {
  const folded = new Set(splitTurn(turn, unfinished, preserve).process);
  const agents = new Map<string, SubagentProgressInfo>();
  const result: (
    | ProcessGroup
    | Extract<Group, { type: "entry" }>
    | { type: "agents"; agents: SubagentProgressInfo[] }
  )[] = [];
  for (const group of turn.groups) {
    if (group.type === "entry" && !folded.has(group)) {
      result.push(group);
      continue;
    }
    let part = group;
    if (
      group.type === "activity" &&
      group.steps.some((s) => s.kind === "subagent")
    ) {
      const steps = group.steps.filter((step) => {
        if (step.kind !== "subagent") return true;
        agents.set(step.subagent.subagentId, step.subagent);
        return false;
      });
      if (!steps.length) continue;
      part = { ...group, id: steps[0].id, steps };
    }
    const previous = result.at(-1);
    if (previous?.type === "process") previous.parts.push(part);
    else
      result.push({
        type: "process",
        folded: folded.has(group),
        id: part.type === "activity" ? part.id : part.entry.id,
        parts: [part],
      });
  }
  if (agents.size) {
    const index = result.findIndex(
      (g) => g.type === "entry" && g.entry.id === turn.answer,
    );
    result.splice(index < 0 ? result.length : index, 0, {
      type: "agents",
      agents: [...agents.values()],
    });
  }
  return result;
}
