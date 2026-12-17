import { useState } from "react";
import {
  AlertCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleSlashIcon,
  CheckIcon,
} from "lucide-react";
import { LoadingDots, LoadingSpinner } from "../../ui/loading";
import { cn } from "../../lib/utils";
import type { PlanEntry } from "@sololab/shared-types";
export function PromptStatus({
  planEntries,
  running,
}: {
  planEntries: PlanEntry[];
  running: boolean;
}) {
  const [tasksExpanded, setTasksExpanded] = useState(false);
  const donePlanCount = planEntries.filter(
    (e) => e.status === "completed" || e.status === "done",
  ).length;
  const hasActivePlan = planEntries.some((e) => e.status === "in_progress");
  return (
    <div className="flex w-full flex-col gap-2 rounded-2xl border border-oreo-border-subtle bg-oreo-elevated p-[11px]">
      <button
        className="flex w-full cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-left focus-visible:outline-status-progress"
        aria-expanded={tasksExpanded}
        onClick={() => setTasksExpanded((v) => !v)}
        type="button"
      >
        <span className="inline-flex size-5 shrink-0 items-center justify-center text-oreo-secondary">
          {tasksExpanded ? (
            <ChevronDownIcon className="size-4" />
          ) : hasActivePlan || running ? (
            <LoadingDots className="text-foreground" />
          ) : (
            <ChevronRightIcon className="size-4" />
          )}
        </span>
        <span className="tabular-nums flex-1 text-[13px] leading-5 font-medium text-foreground">
          {hasActivePlan || running
            ? `${donePlanCount}/${planEntries.length} 项任务进行中`
            : `${donePlanCount}/${planEntries.length} 项任务已完成`}
        </span>
        <span className="sr-only">{tasksExpanded ? "收起" : "展开清单"}</span>
      </button>

      {tasksExpanded ? (
        <div className="flex max-h-32 flex-col gap-1.5 overflow-auto pt-0.5">
          {planEntries.map((entry, idx) => {
            const done =
              entry.status === "completed" || entry.status === "done";
            const skipped =
              entry.status === "skipped" || entry.status === "cancelled";
            const failed = entry.status === "failed";
            const active = entry.status === "in_progress";
            return (
              <div
                className="flex items-center gap-1.5 text-[13px] leading-5"
                key={`${idx}-${entry.content}`}
              >
                <span className="inline-flex size-5 shrink-0 items-center justify-center">
                  {done ? (
                    <CheckIcon className="size-3.5 text-oreo-disabled" />
                  ) : skipped ? (
                    <CircleSlashIcon className="size-3.5 text-oreo-disabled" />
                  ) : failed ? (
                    <AlertCircleIcon className="size-3.5 text-status-error" />
                  ) : active && running ? (
                    <LoadingSpinner className="size-3.5 text-oreo-secondary" />
                  ) : active ? (
                    <AlertCircleIcon className="size-3.5 text-oreo-secondary" />
                  ) : (
                    <CircleDashedIcon className="size-3.5 text-oreo-tertiary" />
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate font-medium",
                    done || skipped
                      ? "text-oreo-disabled line-through"
                      : "text-foreground",
                  )}
                >
                  {entry.content}
                </span>
                {skipped ? (
                  <span className="shrink-0 text-xs text-oreo-tertiary">
                    已跳过
                  </span>
                ) : failed ? (
                  <span className="shrink-0 text-xs text-status-error">
                    失败
                  </span>
                ) : active && !running ? (
                  <span className="shrink-0 text-xs text-oreo-tertiary">
                    已中断
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
