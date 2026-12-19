import {
  AlertCircleIcon,
  CheckIcon,
  CircleDashedIcon,
  CircleSlashIcon,
} from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";
import { cn } from "../lib/utils";
import {
  Plan,
  PlanAction,
  PlanContent,
  PlanDescription,
  PlanHeader,
  PlanTitle,
  PlanTrigger,
} from "../ai-elements/plan";
import { LoadingSpinner } from "../ui/loading";

export function PlanChecklistCard({ entries }: { entries: PlanEntry[] }) {
  if (entries.length === 0) return null;

  const doneCount = entries.filter(
    (e) => e.status === "completed" || e.status === "done",
  ).length;
  const hasActive = entries.some((e) => e.status === "in_progress");

  return (
    <Plan
      className="gap-0 rounded-panel border-line-subtle bg-surface-panel py-0 shadow-none"
      defaultOpen={false}
      isStreaming={hasActive}
    >
      <PlanHeader className="items-center px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <PlanTitle className="text-ui font-medium text-content-primary">
            执行计划
          </PlanTitle>
          <PlanDescription className="tabular-nums font-mono text-meta text-content-tertiary">
            {`${doneCount} / ${entries.length}`}
          </PlanDescription>
        </div>
        <PlanAction>
          <PlanTrigger />
        </PlanAction>
      </PlanHeader>
      <PlanContent className="border-t border-line-subtle px-3.5 py-2.5">
        <div className="flex flex-col gap-1.5">
          {entries.map((entry, idx) => {
            const done =
              entry.status === "completed" || entry.status === "done";
            const skipped =
              entry.status === "skipped" || entry.status === "cancelled";
            const failed = entry.status === "failed";
            const active = entry.status === "in_progress";
            return (
              <div
                className="flex items-center gap-2 text-caption leading-5"
                key={`${idx}-${entry.content}`}
              >
                {done ? (
                  <CheckIcon className="size-3.5 shrink-0 text-status-success" />
                ) : skipped ? (
                  <CircleSlashIcon className="size-3.5 shrink-0 text-content-disabled" />
                ) : failed ? (
                  <AlertCircleIcon className="size-3.5 shrink-0 text-status-error" />
                ) : active ? (
                  <LoadingSpinner size="sm" />
                ) : (
                  <CircleDashedIcon className="size-3.5 shrink-0 text-content-tertiary" />
                )}
                <span
                  className={cn(
                    done || skipped
                      ? "text-content-disabled line-through"
                      : active
                        ? "font-medium text-content-primary"
                        : "text-content-secondary",
                  )}
                >
                  {entry.content}
                </span>
              </div>
            );
          })}
        </div>
      </PlanContent>
    </Plan>
  );
}
