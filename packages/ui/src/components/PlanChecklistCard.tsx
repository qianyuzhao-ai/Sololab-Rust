import { CheckCircle2Icon, CircleIcon, ListChecksIcon } from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";
import {
  Plan,
  PlanAction,
  PlanContent,
  PlanHeader,
  PlanTitle,
  PlanTrigger,
} from "../ai-elements/plan";
import { Badge } from "../ui/badge";

export function PlanChecklistCard({ entries }: { entries: PlanEntry[] }) {
  if (entries.length === 0) return null;

  const doneCount = entries.filter(
    (e) => e.status === "completed" || e.status === "done",
  ).length;
  const hasActive = entries.some((e) => e.status === "in_progress");

  return (
    <Plan defaultOpen={true} isStreaming={hasActive}>
      <PlanHeader>
        <div className="flex items-center gap-2">
          <ListChecksIcon className="size-4 shrink-0 text-[var(--color-status-ready)]" />
          <PlanTitle className="text-[12.5px]">执行计划</PlanTitle>
        </div>
        <PlanAction className="flex items-center gap-1.5">
          <Badge
            className="rounded-full px-2 py-0.5 font-mono text-[11px] font-normal tabular-nums"
            variant="secondary"
          >
            {doneCount} / {entries.length} 已完成
          </Badge>
          <PlanTrigger />
        </PlanAction>
      </PlanHeader>

      <PlanContent className="space-y-2">
        {entries.map((entry, idx) => {
          const done = entry.status === "completed" || entry.status === "done";
          const active = entry.status === "in_progress";

          return (
            <div
              key={`${idx}-${entry.content}`}
              className="flex items-center gap-2.5 text-[12.5px] leading-snug"
            >
              <span className="inline-flex shrink-0 items-center">
                {done ? (
                  <CheckCircle2Icon className="size-3.5 text-[var(--color-status-ready)]" />
                ) : active ? (
                  <span className="inline-flex size-3.5 items-center justify-center rounded-full border border-dashed border-[var(--color-text-code-accent)]">
                    <span className="sl-streaming-dot" />
                  </span>
                ) : (
                  <CircleIcon className="size-3.5 text-muted-foreground" />
                )}
              </span>
              <span
                className={
                  done
                    ? "text-muted-foreground line-through decoration-muted-foreground/40"
                    : active
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                }
              >
                {entry.content}
              </span>
            </div>
          );
        })}
      </PlanContent>
    </Plan>
  );
}
