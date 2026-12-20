import type { AgentProviderId, AutoReviewBadgeInfo, ToolCallSnapshot } from "@sololab/shared-types";
import type { TimelineEntry, ExecutionStep } from "./turns";

type Reply = Extract<TimelineEntry, { kind: "assistant" }>;
type Presentation = "command" | "web" | "review" | "mcp" | "subagent" | "tool";

export interface TimelineAdapter {
  planTitle: string;
  groupSubagents?: boolean;
  dockedPlan?: boolean;
  toolTitle: (tool: ToolCallSnapshot) => string | null | undefined;
  classify: (tool: ToolCallSnapshot) => Presentation;
  preserve: (reply: Reply) => boolean;
  review: (tool: ToolCallSnapshot) => string | undefined;
}

export function commandInput(input: unknown) {
  if (!input || typeof input !== "object") return;
  const fields = input as Record<string, unknown>;
  const command = fields.command ?? fields.CommandLine;
  if (typeof command !== "string" || !command.trim()) return;
  const cwd = fields.cwd ?? fields.Cwd;
  return { command, cwd: typeof cwd === "string" ? cwd : undefined };
}

const standard: TimelineAdapter = {
  planTitle: "执行计划",
  toolTitle: (tool) => tool.title,
  classify: (tool) =>
    tool.kind === "execute" ? "command" : tool.kind === "fetch" ? "web" : "tool",
  preserve: () => false,
  review: () => undefined,
};

function toolInput(tool: ToolCallSnapshot) {
  return (tool.rawInput ?? {}) as Record<string, unknown>;
}

function codexSubagent(tool: ToolCallSnapshot) {
  const input = toolInput(tool);
  if (tool.kind !== "other") return;
  if (tool.title === "wait" && input.senderThreadId && Array.isArray(input.receiverThreadIds))
    return "等待子代理";
  if (!input.agentThreadId || typeof input.agentPath !== "string") return;
  const name = input.agentPath.split("/").pop();
  if (input.activityKind === "started") return "启动子代理 " + name;
  if (input.activityKind === "completed") return "子代理已完成 " + name;
}

const codex: TimelineAdapter = {
  ...standard,
  toolTitle(tool) {
    const action = codexSubagent(tool);
    if (action) return action;
    if (tool.kind !== "edit" || tool.title !== "Editing files") return tool.title;
    const file = tool.locations.length === 1 ? tool.locations[0].path.split("/").pop() : undefined;
    return [tool.status === "completed" ? "已修改" : "修改", file || "文件"].join(" ");
  },
  classify(tool) {
    if (tool.isMcp) return "mcp";
    if (codexSubagent(tool)) return "subagent";
    if (
      tool.toolCallId.startsWith("guardian_assessment:") ||
      (tool.kind === "think" && tool.title === "Guardian Review")
    )
      return "review";
    if (
      tool.kind === "search" &&
      /^(Web search:|Open page:|Find in page for )/i.test(tool.title ?? "")
    )
      return "web";
    return standard.classify(tool);
  },
  review: (tool) =>
    tool.autoReview ? (tool.autoReview.approved ? "已批准" : "已拒绝") : undefined,
  // A bridge without phase information can split one answer at a tool boundary.
  preserve: (reply) =>
    reply.phase === "partial_answer" ||
    reply.phase === "final_answer" ||
    (!reply.phase && /(^|\n)(?:```|#{1,6} |\|.+\|)/.test(reply.text)),
};

export function reviewReason(review?: AutoReviewBadgeInfo | null) {
  if (review?.decision === "escalated" && review.trigger === "default_fallback")
    return "自动审查未放行，已转人工确认";
  return review?.trigger;
}

const agy: TimelineAdapter = {
  planTitle: "任务清单",
  groupSubagents: true,
  dockedPlan: true,
  toolTitle(tool) {
    const input = toolInput(tool);
    if (tool.toolName === "invoke_subagent") {
      const role = input.Role || input.TypeName;
      return typeof role === "string" ? "子代理 " + role : "子代理";
    }
    if (tool.isMcp && typeof input.ServerName === "string" && typeof input.ToolName === "string")
      return input.ServerName + ": " + input.ToolName;
    if (!tool.title?.startsWith("File ")) return tool.title;
    const name = tool.title.slice(5);
    if (tool.kind === "read") return `读取 ${name}`;
    if (tool.kind === "edit") return `${tool.status === "completed" ? "已修改" : "修改"} ${name}`;
    return tool.title;
  },
  classify(tool) {
    if (tool.isMcp) return "mcp";
    if (tool.toolName === "invoke_subagent") return "subagent";
    if (tool.kind !== "execute") return standard.classify(tool);
    return tool.terminalId || commandInput(tool.rawInput) ? "command" : "tool";
  },
  // agy sends progress as ordinary step-N replies. Only fold short,
  // single-line progress updates. Keep unmarked replies and deliverables.
  preserve(reply) {
    const text = reply.text.trim();
    return (
      !/^step-\d+$/.test(reply.messageId ?? "") ||
      text.length > 160 ||
      /\n|\]\(|```/.test(text) ||
      !/^(计划[：:]|我先|我会|接下来)|接下来|更新步骤清单/.test(text)
    );
  },
  review({ autoReview }) {
    if (!autoReview) return;
    if (autoReview.decision === "escalated") return "已转人工确认";
    return autoReview.approved ? "自动放行" : "未自动放行";
  },
};

export function timelineAdapter(provider?: AgentProviderId) {
  return provider === "codex" ? codex : provider === "agy" ? agy : standard;
}

// Group consecutive successful local lookups, and (for adapters that opt in)
// consecutive parallel subagent invocations into a single wave.
export function activityRuns(steps: ExecutionStep[], adapter: TimelineAdapter) {
  const runs: ExecutionStep[][] = [];
  let lookups: ExecutionStep[] | undefined;
  let subagents: ExecutionStep[] | undefined;
  for (const step of steps) {
    const tool = step.kind === "tool" ? step.toolCall : undefined;
    if (
      tool &&
      (tool.kind === "read" || tool.kind === "search") &&
      tool.status === "completed" &&
      !tool.imageUrls?.length &&
      !tool.autoReview &&
      adapter.classify(tool) === "tool"
    ) {
      subagents = undefined;
      if (!lookups) {
        lookups = [];
        runs.push(lookups);
      }
      lookups.push(step);
    } else if (adapter.groupSubagents && tool?.toolName === "invoke_subagent") {
      lookups = undefined;
      if (!subagents) {
        subagents = [];
        runs.push(subagents);
      }
      subagents.push(step);
    } else {
      lookups = undefined;
      subagents = undefined;
      runs.push([step]);
    }
  }
  return runs;
}

// agy edit_file carries both a proposed replacement and a later ACP diff.
// Only use the compact preview when it accounts for the entire input.
export function replacementInput(input: unknown) {
  if (!input || typeof input !== "object") return;
  const fields = input as Record<string, unknown>;
  if (
    Object.keys(fields).length !== 3 ||
    typeof fields.Path !== "string" ||
    typeof fields.Target !== "string" ||
    typeof fields.Replacement !== "string"
  )
    return;
  return { path: fields.Path, before: fields.Target, after: fields.Replacement };
}
