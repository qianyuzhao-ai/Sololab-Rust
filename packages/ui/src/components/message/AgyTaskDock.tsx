import { memo, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  ListChecks,
  LoaderCircle,
  X,
} from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";
import { Button } from "../../ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../ui/collapsible";
import { Progress } from "../../ui/progress";
import { conversationColumn } from "../conversationLayout";
import { ExecutionRow } from "./ExecutionRow";
import { summarizePlanEntries } from "./agyStream";

function PlanStepRows({
  entries,
  running,
  compact,
}: {
  entries: PlanEntry[];
  running: boolean;
  compact?: boolean;
}) {
  return (
    <ol className="flex flex-col gap-0.5">
      {entries.map((item, index) => {
        const done = item.status === "completed" || item.status === "done";
        const skipped = item.status === "skipped" || item.status === "cancelled";
        const failed = item.status === "failed";
        const active = item.status === "in_progress";

        return (
          <li
            key={index}
            className={`flex min-w-0 items-start gap-2 rounded-control px-2.5 py-1.5 ${
              active
                ? compact
                  ? "bg-surface-raised shadow-control"
                  : "bg-surface-faint"
                : failed
                  ? "bg-status-error-subtle/60"
                  : ""
            }`}
          >
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
              {done ? (
                <Check className="size-3.5 text-status-success" />
              ) : active && running ? (
                <LoaderCircle className="size-3.5 text-status-progress motion-safe:animate-spin" />
              ) : active || failed ? (
                <CircleAlert
                  className={`size-3.5 ${failed ? "text-status-error" : "text-status-warning"}`}
                />
              ) : skipped ? (
                <CircleSlash className="size-3.5 text-content-disabled" />
              ) : (
                <Circle className="size-3 text-content-disabled" />
              )}
            </span>

            <span
              className={`min-w-0 flex-1 leading-snug wrap-anywhere ${
                compact ? "text-caption" : "text-ui"
              } ${
                done
                  ? "text-content-tertiary"
                  : skipped
                    ? "text-content-disabled line-through"
                    : "text-content-primary"
              }`}
            >
              {item.content}
            </span>

            {active && !running && (
              <span className="mt-0.5 shrink-0 text-meta text-content-secondary">已中断</span>
            )}
            {skipped && (
              <span className="mt-0.5 shrink-0 text-meta text-content-disabled">已跳过</span>
            )}
            {failed && (
              <span className="mt-0.5 shrink-0 text-meta text-status-error">失败</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Compact in-stream milestone for Agy turns while the live checklist is docked above the composer. */
export const AgyPlanMilestone = memo(function AgyPlanMilestone({
  entries,
  running,
  docked,
}: {
  entries: PlanEntry[];
  running: boolean;
  docked: boolean;
}) {
  const { done, total } = useMemo(() => summarizePlanEntries(entries), [entries]);
  return (
    <ExecutionRow
      icon={<ListChecks />}
      title={docked ? `已同步 ${total} 步任务清单` : "任务清单"}
      detail={docked ? `底部实时跟踪 · ${done}/${total}` : `${done} / ${total}`}
    >
      {() => (
        <section
          aria-label="任务清单详情"
          className="rounded-card border border-line-subtle bg-surface-base p-1.5 text-content-primary"
        >
          <PlanStepRows entries={entries} running={running} />
        </section>
      )}
    </ExecutionRow>
  );
});

export interface AgyTaskDockProps {
  planId: string;
  entries: PlanEntry[];
  running: boolean;
  stopped?: boolean;
}

/** Persistent Task Todo HUD docked directly above the composer for active Agy sessions. */
export const AgyTaskDock = memo(function AgyTaskDock({
  planId,
  entries,
  running,
  stopped,
}: AgyTaskDockProps) {
  const [open, setOpen] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const summary = useMemo(() => summarizePlanEntries(entries), [entries]);
  const signature = useMemo(
    () => `${planId}:${entries.map((e) => `${e.status}:${e.content}`).join("|")}`,
    [planId, entries],
  );

  // Reset dismissal whenever the plan advances or changes.
  useEffect(() => {
    if (dismissedKey && dismissedKey !== signature) {
      setDismissedKey(null);
    }
  }, [dismissedKey, signature]);

  if (!entries.length || (!running && dismissedKey === signature)) {
    return null;
  }

  const headline = summary.failed > 0
    ? `${summary.failed} 项任务异常${summary.active ? ` · ${summary.active.content}` : ""}`
    : summary.active
      ? stopped && !running
        ? `已中断 · ${summary.active.content}`
        : summary.active.content
      : summary.allDone
        ? "全部步骤已完成"
        : `待执行 · ${entries[0]?.content ?? "任务清单"}`;

  const useSegments = entries.length <= 10;

  return (
    <div className={`${conversationColumn} mb-2`}>
      <section
        aria-label="实时任务清单"
        className="overflow-hidden rounded-panel border border-line-subtle bg-surface-raised shadow-control"
      >
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleContent>
            <div className="max-h-56 overflow-y-auto border-b border-line-subtle bg-surface-panel/70 p-2">
              <PlanStepRows entries={entries} running={running} compact />
            </div>
          </CollapsibleContent>

          <div className="flex min-w-0 items-center gap-1 pr-1.5">
            <CollapsibleTrigger variant="row" className="min-w-0 flex-1">
              <span className="flex size-4 shrink-0 items-center justify-center">
                {summary.failed > 0 ? (
                  <CircleAlert className="size-4 text-status-error" />
                ) : summary.allDone ? (
                  <CircleCheck className="size-4 text-status-success" />
                ) : running ? (
                  <LoaderCircle className="size-4 text-status-progress motion-safe:animate-spin" />
                ) : (
                  <ListChecks className="size-4 text-content-secondary" />
                )}
              </span>

              <span
                title={headline}
                className={`min-w-0 flex-1 truncate text-caption font-medium ${
                  summary.failed > 0 ? "text-status-error" : "text-content-primary"
                }`}
              >
                {headline}
              </span>

              {useSegments ? (
                <span
                  aria-hidden="true"
                  className="hidden items-center gap-0.5 sm:inline-flex"
                >
                  {entries.map((item, idx) => (
                    <span
                      key={idx}
                      className={`h-1 w-3 rounded-pill ${
                        item.status === "completed" || item.status === "done"
                          ? "bg-status-success"
                          : item.status === "in_progress"
                            ? "bg-status-progress"
                            : item.status === "failed"
                              ? "bg-status-error"
                              : "bg-surface-muted"
                      }`}
                    />
                  ))}
                </span>
              ) : (
                <div className="hidden w-16 sm:block">
                  <Progress
                    aria-label="任务完成进度"
                    size="xs"
                    value={summary.done}
                    max={summary.total}
                  />
                </div>
              )}

              <span className="shrink-0 font-mono text-caption text-content-secondary tabular-nums">
                {summary.done}/{summary.total}
              </span>

              <ChevronUp
                className={`size-3.5 shrink-0 text-content-tertiary transition-transform duration-disclose ease-disclose ${
                  open ? "rotate-180" : ""
                }`}
              />
            </CollapsibleTrigger>

            {!running && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="隐藏任务清单"
                onClick={() => setDismissedKey(signature)}
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>
        </Collapsible>
      </section>
    </div>
  );
});
