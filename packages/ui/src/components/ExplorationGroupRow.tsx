import { useMemo } from "react";
import { FileTextIcon, GlobeIcon, SearchIcon } from "lucide-react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtSearchResult,
  ChainOfThoughtStep,
} from "../ai-elements/chain-of-thought";
import { Shimmer } from "../ai-elements/shimmer";

export interface ExplorationGroupRowProps {
  toolCalls: ToolCallSnapshot[];
  defaultExpanded?: boolean;
}

function classifyTag(tc: ToolCallSnapshot): "Read" | "Search" | "Web" {
  const titleLower = (tc.title ?? "").toLowerCase();
  if (
    tc.kind === "fetch" ||
    titleLower.startsWith("web search") ||
    titleLower.startsWith("open page") ||
    titleLower.startsWith("find in page")
  ) {
    return "Web";
  }
  if (tc.kind === "search" || titleLower.includes("search")) {
    return "Search";
  }
  return "Read";
}

function formatTarget(tc: ToolCallSnapshot): string {
  if (tc.locations.length > 0) {
    const loc = tc.locations[0];
    return loc.line ? `${loc.path}:${loc.line}` : loc.path;
  }
  return tc.title || tc.toolCallId;
}

export function ExplorationGroupRow({
  toolCalls,
  defaultExpanded = false,
}: ExplorationGroupRowProps) {
  const summary = useMemo(() => {
    let reads = 0;
    let searches = 0;
    let webs = 0;
    let running = false;
    for (const tc of toolCalls) {
      const tag = classifyTag(tc);
      if (tag === "Read") reads++;
      else if (tag === "Search") searches++;
      else webs++;
      if (tc.status === "in_progress" || tc.status === "pending") {
        running = true;
      }
    }
    const parts: string[] = [];
    if (reads > 0) parts.push(`查阅 ${reads} 个文件`);
    if (searches > 0) parts.push(`${searches} 次代码搜索`);
    if (webs > 0) parts.push(`${webs} 次网页检索`);
    const prefix = running ? "正在" : "已";
    return {
      label: `${prefix}${parts.join("，") || "执行上下文探索"}`,
      running,
    };
  }, [toolCalls]);

  if (toolCalls.length === 0) return null;

  return (
    <ChainOfThought defaultOpen={defaultExpanded}>
      <ChainOfThoughtHeader className="tabular-nums" icon={SearchIcon}>
        {summary.running ? (
          <Shimmer duration={1.5}>{summary.label}</Shimmer>
        ) : (
          summary.label
        )}
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent>
        {toolCalls.map((tc) => {
          const tag = classifyTag(tc);
          const stepIcon =
            tag === "Web"
              ? GlobeIcon
              : tag === "Search"
                ? SearchIcon
                : FileTextIcon;
          const status =
            tc.status === "in_progress"
              ? "active"
              : tc.status === "pending"
                ? "pending"
                : "complete";

          return (
            <ChainOfThoughtStep
              icon={stepIcon}
              key={tc.toolCallId}
              status={status}
              label={
                <span className="inline-flex min-w-0 items-center gap-2">
                  <ChainOfThoughtSearchResult className="px-1.5 py-0 text-[10.5px]">
                    {tag}
                  </ChainOfThoughtSearchResult>
                  <code className="truncate font-mono text-xs text-muted-foreground">
                    {formatTarget(tc)}
                  </code>
                </span>
              }
            />
          );
        })}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
