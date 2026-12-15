import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import type { ToolCallSnapshot } from "@sololab/shared-types";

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
  const [expanded, setExpanded] = useState(defaultExpanded);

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
    <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
      <div>
        <button
          type="button"
          className="sl-compact-row tabular-nums"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <Search
            size={13.5}
            strokeWidth={1.75}
            color={
              summary.running
                ? "var(--color-text-code-accent)"
                : "var(--color-text-muted)"
            }
          />
          <span>{summary.label}</span>
          {summary.running ? <span className="sl-streaming-dot" /> : null}
          {expanded ? (
            <ChevronDown size={13.5} strokeWidth={1.75} color="var(--color-text-muted)" />
          ) : (
            <ChevronRight size={13.5} strokeWidth={1.75} color="var(--color-text-muted)" />
          )}
        </button>
      </div>

      {expanded ? (
        <div style={{ display: "flex", gap: "12px", paddingLeft: "6px" }}>
          <div
            aria-hidden="true"
            style={{
              width: "2px",
              borderRadius: "2px",
              background: "var(--color-border-subtle)",
              flexShrink: 0,
            }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: "5px", minWidth: 0 }}>
            {toolCalls.map((tc) => {
              const tag = classifyTag(tc);
              return (
                <div
                  key={tc.toolCallId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      padding: "1px 6px",
                      borderRadius: "4px",
                      background: "var(--color-bg-card)",
                      border: "1px solid var(--color-border-subtle)",
                      fontFamily: "var(--font-mono)",
                      fontSize: "10.5px",
                      color: "var(--color-text-muted)",
                      flexShrink: 0,
                    }}
                  >
                    {tag}
                  </span>
                  <code
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "12px",
                      color: "var(--color-text-secondary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {formatTarget(tc)}
                  </code>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
