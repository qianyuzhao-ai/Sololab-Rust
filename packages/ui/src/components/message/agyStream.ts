import type {
  AutoReviewBadgeInfo,
  PlanEntry,
  ToolCallLocation,
  ToolCallSnapshot,
} from "@sololab/shared-types";
import type { TimelineEntry } from "./turns";

export type AgySubagentStatus =
  | "running"
  | "pending"
  | "completed"
  | "failed"
  | "cancelled";

export interface ParsedAgySubagent {
  id: string;
  role: string;
  typeName?: string;
  typeLabel?: string;
  typeBadgeVariant: "purple" | "blue" | "orange" | "default";
  model?: string;
  workspace?: string;
  prompt?: string;
  output?: string;
  status: AgySubagentStatus;
  durationMs?: number;
  locations: ToolCallLocation[];
  autoReview?: AutoReviewBadgeInfo | null;
}

export interface PlanSummary {
  total: number;
  done: number;
  failed: number;
  skipped: number;
  active?: PlanEntry;
  allDone: boolean;
}

export function isAgySubagentTool(tool: ToolCallSnapshot): boolean {
  return tool.toolName === "invoke_subagent";
}

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function mapTypePresentation(typeName?: string): {
  label?: string;
  variant: "purple" | "blue" | "orange" | "default";
} {
  if (!typeName) return { variant: "default" };
  switch (typeName) {
    case "image-generator":
      return { label: "图像生成", variant: "purple" };
    case "research":
      return { label: "调研", variant: "blue" };
    case "self":
      return { label: "通用代理", variant: "default" };
    default:
      return { label: typeName, variant: "orange" };
  }
}

export function parseAgySubagent(
  id: string,
  tool: ToolCallSnapshot,
  stopped = false,
): ParsedAgySubagent {
  const input = asRecord(tool.rawInput);
  const typeName = nonEmptyString(input.TypeName ?? input.typeName);
  const explicitRole = nonEmptyString(input.Role ?? input.role);
  const fallbackTitle = nonEmptyString(tool.title)?.replace(/^子代理\s*/, "");
  const role = explicitRole ?? typeName ?? fallbackTitle ?? "子代理";

  const rawModel = nonEmptyString(input.Model ?? input.model);
  const model = rawModel && rawModel !== "inherit" ? rawModel : undefined;

  const rawWorkspace = nonEmptyString(input.Workspace ?? input.workspace);
  const workspace =
    rawWorkspace && rawWorkspace !== "inherit" ? rawWorkspace : undefined;

  const prompt = nonEmptyString(input.Prompt ?? input.prompt);
  const output = nonEmptyString(tool.textOutput);

  let status: AgySubagentStatus;
  switch (tool.status) {
    case "completed":
      status = "completed";
      break;
    case "failed":
    case "error":
      status = "failed";
      break;
    case "cancelled":
    case "canceled":
      status = "cancelled";
      break;
    case "pending":
      status = stopped ? "cancelled" : "pending";
      break;
    case "in_progress":
    case "running":
      status = stopped ? "cancelled" : "running";
      break;
    default:
      status = stopped ? "cancelled" : "running";
      break;
  }

  const { label: typeLabel, variant: typeBadgeVariant } =
    mapTypePresentation(typeName);

  const seenPaths = new Set<string>();
  const locations = tool.locations.filter((loc) => {
    const key = `${loc.path}:${loc.line ?? ""}`;
    if (seenPaths.has(key)) return false;
    seenPaths.add(key);
    return true;
  });

  return {
    id,
    role,
    typeName,
    typeLabel,
    typeBadgeVariant,
    model,
    workspace,
    prompt,
    output,
    status,
    durationMs: tool.durationMs ?? undefined,
    locations,
    autoReview: tool.autoReview,
  };
}

export function extractLatestTurnPlan(
  entries: readonly TimelineEntry[],
): { id: string; entries: PlanEntry[] } | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === "user") return null;
    if (entry.kind === "plan" && entry.entries.length > 0) {
      return { id: entry.id, entries: entry.entries };
    }
  }
  return null;
}

export function summarizePlanEntries(
  entries: readonly PlanEntry[],
): PlanSummary {
  let done = 0;
  let failed = 0;
  let skipped = 0;
  let active: PlanEntry | undefined;

  for (const item of entries) {
    if (item.status === "completed" || item.status === "done") {
      done++;
    } else if (item.status === "failed") {
      failed++;
    } else if (item.status === "skipped" || item.status === "cancelled") {
      skipped++;
    } else if (item.status === "in_progress" && !active) {
      active = item;
    }
  }

  return {
    total: entries.length,
    done,
    failed,
    skipped,
    active,
    allDone: entries.length > 0 && done + skipped === entries.length && failed === 0,
  };
}
