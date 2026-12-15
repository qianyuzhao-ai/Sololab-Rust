import { CheckCircle2, Circle, Loader2, ListChecks } from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";

export function PlanChecklistCard({ entries }: { entries: PlanEntry[] }) {
  if (entries.length === 0) return null;

  return (
    <div
      style={{
        padding: "10px 12px",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-elevated)",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        maxWidth: "72ch",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          fontSize: "12px",
          fontWeight: 600,
          color: "var(--color-text-secondary)",
        }}
      >
        <ListChecks size={14} strokeWidth={1.75} />
        <span>执行计划</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
        {entries.map((entry, idx) => {
          const done = entry.status === "completed" || entry.status === "done";
          const active = entry.status === "in_progress";
          return (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "8px",
                fontSize: "12.5px",
                lineHeight: 1.45,
                color: done
                  ? "var(--color-text-muted)"
                  : "var(--color-text-primary)",
              }}
            >
              <span style={{ marginTop: "2px", flexShrink: 0 }}>
                {done ? (
                  <CheckCircle2
                    size={14}
                    strokeWidth={1.75}
                    color="var(--color-status-ready)"
                  />
                ) : active ? (
                  <Loader2
                    size={14}
                    strokeWidth={1.75}
                    color="var(--color-accent)"
                  />
                ) : (
                  <Circle
                    size={14}
                    strokeWidth={1.75}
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
