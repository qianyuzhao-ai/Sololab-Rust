import { CheckCircle2, Circle, ListChecks } from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";

export function PlanChecklistCard({ entries }: { entries: PlanEntry[] }) {
  if (entries.length === 0) return null;

  const doneCount = entries.filter(
    (e) => e.status === "completed" || e.status === "done",
  ).length;

  return (
    <div
      style={{
        padding: "12px 14px",
        borderRadius: "12px",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-card)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "7px",
            fontSize: "12.5px",
            fontWeight: 600,
            color: "var(--color-text-primary)",
          }}
        >
          <ListChecks
            size={15}
            strokeWidth={1.75}
            color="var(--color-status-ready)"
          />
          <span>执行计划</span>
        </div>

        <span
          className="tabular-nums"
          style={{
            padding: "2px 8px",
            borderRadius: "999px",
            background: "var(--color-bg-subtle)",
            fontFamily: "var(--font-mono)",
            fontSize: "11px",
            color: "var(--color-text-secondary)",
          }}
        >
          {doneCount} / {entries.length} 已完成
        </span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
        {entries.map((entry, idx) => {
          const done = entry.status === "completed" || entry.status === "done";
          const active = entry.status === "in_progress";

          return (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "9px",
                fontSize: "12.5px",
                lineHeight: 1.45,
                fontWeight: active ? 500 : 400,
                color: done
                  ? "var(--color-text-muted)"
                  : active
                    ? "var(--color-text-primary)"
                    : "var(--color-text-secondary)",
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  flexShrink: 0,
                }}
              >
                {done ? (
                  <CheckCircle2
                    size={15}
                    strokeWidth={1.75}
                    color="var(--color-status-ready)"
                  />
                ) : active ? (
                  <span
                    style={{
                      width: "15px",
                      height: "15px",
                      borderRadius: "999px",
                      border: "1.5px dashed var(--color-text-code-accent)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <span className="sl-streaming-dot" />
                  </span>
                ) : (
                  <Circle
                    size={15}
                    strokeWidth={1.5}
                    color="var(--color-text-muted)"
                  />
                )}
              </span>
              <span>{entry.content}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
