import type { ExecutionStep } from "./turns";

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
