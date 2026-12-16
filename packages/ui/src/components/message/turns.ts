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
      model?: string;
      stopped?: boolean;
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

type Group =
  | { type: "entry"; entry: TimelineEntry }
  | { type: "reads" | "edits"; tools: ToolCallSnapshot[]; id: string };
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
    if (entry.kind === "tool") {
      const tool = entry.toolCall;
      const type = ["read", "search", "fetch"].includes(tool.kind ?? "")
        ? "reads"
        : ["edit", "move", "delete"].includes(tool.kind ?? "") &&
            tool.locations.length
          ? "edits"
          : null;
      if (type && tool.status === "completed") {
        const prev: Group | undefined = turn.groups[turn.groups.length - 1];
        if (prev?.type === type) prev.tools.push(tool);
        else turn.groups.push({ type, id: entry.id, tools: [tool] });
        continue;
      }
    }
    turn.groups.push({ type: "entry", entry });
  }
  return turns;
}
