import type {
  ToolCallSnapshot,
  ElicitationQuestionRequest,
  MultimodalStreamItem,
  StreamNoticeInfo,
  SubagentProgressInfo,
} from "@sololab/shared-types";
export type TimelineEntry =
  | { id: string; kind: "approval"; approvalId: string; decision?: string }
  | {
      id: string;
      kind: "user";
      text: string;
      attachments?: (string | { name: string; imageUrl: string })[];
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

// Only merge adjacent events. An approval, error or reply is an ordering boundary.
export function groupTurns(entries: TimelineEntry[]) {
  const turns: MessageTurn[] = [];
  let turn: MessageTurn | undefined;
  for (const entry of entries) {
    if (!turn || entry.kind === "user") {
      turn = {
        id: entry.id,
        groups: [],
        createdAt: entry.kind === "user" ? entry.createdAt : undefined,
        failed: false,
      };
      turns.push(turn);
    }
    if (entry.kind === "assistant") turn.answer = entry.id;
    if (entry.kind === "error") turn.failed = true;
    if (
      entry.kind === "thought" ||
      entry.kind === "tool" ||
      entry.kind === "subagent"
    ) {
      if (entry.kind === "thought" && !entry.streaming && !entry.text.trim())
        continue;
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
export function splitTurn(turn: MessageTurn, unfinished = false) {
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
      (entry.kind === "assistant" && index < answerStart) ||
      (entry.kind === "approval" && entry.decision) ||
      (entry.kind === "question" && entry.request.selectedOptionId) ||
      entry.kind === "divider" ||
      (entry.kind === "notice" &&
        entry.notice.severity === "info" &&
        !entry.notice.actionLabel);
    (historical ? process : visible).push(group);
  }
  return { visible, process };
}
