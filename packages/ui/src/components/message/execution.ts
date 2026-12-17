import type { ToolCallSnapshot } from "@sololab/shared-types";
import type { ExecutionStep } from "./turns";

export interface ParsedAskQuestionOption {
  label: string;
  recommended: boolean;
}

export interface ParsedAskQuestionItem {
  question: string;
  options: ParsedAskQuestionOption[];
  multiSelect: boolean;
}

const RECOMMENDED_PREFIXES = [
  "(Recommended)",
  "(recommended)",
  "（Recommended）",
  "(推荐)",
  "（推荐）",
];

function stripRecommendedPrefix(raw: string): ParsedAskQuestionOption {
  const trimmed = raw.trim();
  for (const prefix of RECOMMENDED_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      const rest = trimmed.slice(prefix.length).trim();
      if (rest) return { label: rest, recommended: true };
    }
  }
  return { label: trimmed, recommended: false };
}

export function parseAskQuestionTool(
  tool: Pick<ToolCallSnapshot, "title" | "kind" | "rawInput">,
): ParsedAskQuestionItem[] | null {
  const input = tool.rawInput;
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const rawQuestions = (input as Record<string, unknown>).questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return null;

  const title = tool.title?.toLowerCase() ?? "";
  if (title && !title.includes("ask_question") && !title.includes("question")) {
    return null;
  }

  const parsed: ParsedAskQuestionItem[] = [];
  for (const item of rawQuestions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    if (typeof record.question !== "string" || !record.question.trim()) {
      return null;
    }
    const rawOptions = Array.isArray(record.options) ? record.options : [];
    const options = rawOptions
      .filter((opt): opt is string => typeof opt === "string" && !!opt.trim())
      .map(stripRecommendedPrefix);
    parsed.push({
      question: record.question.trim(),
      options,
      multiSelect: Boolean(record.is_multi_select ?? record.isMultiSelect),
    });
  }
  return parsed.length > 0 ? parsed : null;
}

const toolActions = new Map([
  ["read", "读取文件"],
  ["search", "搜索"],
  ["fetch", "获取网页"],
  ["edit", "编辑文件"],
  ["move", "移动文件"],
  ["delete", "删除文件"],
  ["execute", "执行命令"],
]);

export function stepAction(step: ExecutionStep) {
  if (step.kind === "thought") return "分析";
  if (step.kind === "subagent") return "子任务";
  if (parseAskQuestionTool(step.toolCall)) return "向你提问";
  return toolActions.get(step.toolCall.kind ?? "") ?? "调用工具";
}

export function stepState(step: ExecutionStep) {
  if (step.kind === "thought") return step.streaming ? "active" : "complete";
  const status =
    step.kind === "tool" ? step.toolCall.status : step.subagent.status;
  switch (status) {
    case "completed":
      return "complete";
    case "pending":
      return "pending";
    case "in_progress":
    case "running":
      return "active";
    case "failed":
    case "error":
      return "failed";
    case "cancelled":
    case "canceled":
      return "cancelled";
    default:
      return "unknown";
  }
}

export const stateLabels = {
  active: "进行中",
  complete: "已完成",
  failed: "失败",
  pending: "等待中",
  cancelled: "已取消",
  unknown: "状态未知",
};

export function executionSummary(steps: ExecutionStep[], stopped = false) {
  let current: ExecutionStep | undefined;
  let failures = 0;
  let completed = 0;
  let cancelled = 0;
  const actions = new Set<string>();
  for (const step of steps) {
    const state = stepState(step);
    if (state === "cancelled") cancelled++;
    if (state === "failed") failures++;
    if (state === "complete") completed++;
    if (state === "active" || (state === "pending" && !current)) current = step;
    actions.add(stepAction(step));
  }
  const count = steps.length;
  const summary = completed === count ? `已完成 ${count} 步` : `共 ${count} 步`;
  const detail = current
    ? stopped
      ? "已停止"
      : stepState(current) === "pending"
        ? `等待${stepAction(current)}`
        : `正在${stepAction(current)}`
    : [...actions].slice(0, 3).join("、") + (actions.size > 3 ? "等" : "");
  return [
    summary,
    detail,
    failures && `${failures} 步失败`,
    cancelled && `${cancelled} 步已取消`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function completionLabel(startedAt?: string, completedAt?: number) {
  const elapsed =
    startedAt && completedAt != null
      ? completedAt - Date.parse(startedAt)
      : NaN;
  if (!Number.isFinite(elapsed) || elapsed < 0) return "执行完成";
  if (elapsed < 1000) return "执行完成 · 耗时不到 1 秒";

  const seconds = Math.floor(elapsed / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const duration = [
    hours && `${hours} 小时`,
    minutes && `${minutes} 分`,
    seconds % 60 && `${seconds % 60} 秒`,
  ]
    .filter(Boolean)
    .join(" ");
  return `执行完成 · 耗时 ${duration}`;
}

export function stepTarget(step: ExecutionStep) {
  if (step.kind === "thought") return "";
  if (step.kind === "subagent") return step.subagent.role;
  const { kind, title, locations } = step.toolCall;
  if (["read", "edit", "move", "delete"].includes(kind ?? "")) {
    const path =
      locations[0]?.path ||
      title?.replace(/^(?:view[_ ]image|read)\s*:?\s+/i, "");
    const name = path
      ?.replace(/^["'`]|["'`]$/g, "")
      .split(/[\\/]/)
      .pop();
    if (name)
      return locations.length > 1 ? `${name} 等 ${locations.length} 处` : name;
  }
  return title === stepAction(step) ? "" : title || kind || "";
}

export function summarizeThought(text: string): string {
  for (const rawLine of text.split(/\r?\n/)) {
    const cleaned = rawLine
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+>]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/[*_`~]/g, "")
      .trim();
    if (cleaned) return cleaned;
  }
  return "";
}

export function formatDuration(ms: number) {
  const s = ms / 1000;
  if (s < 0.1) return "<0.1s";
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.min(59, Math.round(s))}s`;
  return `${Math.floor(s / 60)}分${Math.floor(s) % 60}秒`;
}
