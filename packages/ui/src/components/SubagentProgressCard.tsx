import { useState } from "react";
import { ChevronDown, ChevronRight, GitFork } from "lucide-react";
import type { SubagentProgressInfo } from "@sololab/shared-types";

export interface SubagentProgressCardProps {
  subagent: SubagentProgressInfo;
}

export function SubagentProgressCard({ subagent }: SubagentProgressCardProps) {
  const [expanded, setExpanded] = useState(false);

  const isRunning = subagent.status === "in_progress";
  const isFailed = subagent.status === "failed";
  const hasSteps = Boolean(subagent.detailSteps && subagent.detailSteps.length > 0);

  return (
    <div
      style={{
        borderRadius: "10px",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-card)",
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        gap: "6px",
      }}
    >
      <button
        type="button"
        onClick={() => hasSteps && setExpanded((v) => !v)}
        style={{
          width: "100%",
          padding: 0,
          border: "none",
          background: "transparent",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          cursor: hasSteps ? "pointer" : "default",
          textAlign: "left",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            minWidth: 0,
            flexWrap: "wrap",
          }}
        >
          <GitFork
            size={14}
            strokeWidth={1.75}
            color="var(--color-text-code-accent)"
          />
          <span
            style={{
              fontSize: "12.5px",
              fontWeight: 600,
              color: "var(--color-text-primary)",
            }}
          >
            Subagent · {subagent.role}
          </span>
          <span
            className="tabular-nums"
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              color: "var(--color-text-muted)",
            }}
          >
            已执行 {subagent.turns} 轮 · {subagent.toolCalls} 次工具调用
            {typeof subagent.contextPct === "number"
              ? ` · 上下文 ${subagent.contextPct}%`
              : ""}
          </span>
        </div>

        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            fontSize: "11.5px",
            fontWeight: 500,
            color: isFailed
              ? "var(--color-status-danger)"
              : isRunning
                ? "var(--color-text-code-accent)"
                : "var(--color-status-ready)",
            flexShrink: 0,
          }}
        >
          {isRunning ? <span className="sl-streaming-dot" /> : null}
          <span>{isFailed ? "失败" : isRunning ? "运行中" : "已完成"}</span>
          {hasSteps ? (
            expanded ? (
              <ChevronDown size={13} strokeWidth={1.75} />
            ) : (
              <ChevronRight size={13} strokeWidth={1.75} />
            )
          ) : null}
        </span>
      </button>

      <div
        style={{
          fontSize: "12px",
          lineHeight: 1.55,
          color: "var(--color-text-secondary)",
        }}
      >
        {subagent.summary}
      </div>

      {expanded && subagent.detailSteps ? (
        <div
          style={{
            marginTop: "4px",
            paddingTop: "7px",
            borderTop: "1px solid var(--color-border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            color: "var(--color-text-muted)",
          }}
        >
          {subagent.detailSteps.map((step, i) => (
            <div key={i}>• {step}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
