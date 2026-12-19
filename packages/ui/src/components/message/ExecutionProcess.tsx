import { memo, type ReactNode } from "react";
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  CircleSlash,
  LoaderCircle,
  ListChecks,
  History,
} from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";
import { ExecutionRow } from "./ExecutionRow";
import { formatDuration } from "./execution";
import type { TimelineAdapter } from "./adapters";
import type { MessageTurn } from "./turns";

export const PlanCard = memo(function PlanCard({
  entries,
  running,
  title,
}: {
  entries: PlanEntry[];
  running: boolean;
  title: string;
}) {
  const completed = entries.filter((step) => ["completed", "done"].includes(step.status)).length;
  return (
    <ExecutionRow icon={<ListChecks />} title={title} detail={`${completed} / ${entries.length}`}>
      {() => (
        <section
          aria-label="任务计划"
          className="rounded-panel border border-line-subtle bg-surface-base px-3.5 py-2.5 text-content-primary"
        >
          <ol className="flex flex-col gap-2 text-body">
            {entries.map(({ content, status }, index) => {
              const done = status === "completed" || status === "done";
              const skipped = status === "skipped" || status === "cancelled";
              const failed = status === "failed";
              const active = status === "in_progress";
              const Icon = done
                ? CheckCircle2
                : skipped
                  ? CircleSlash
                  : active && running
                    ? LoaderCircle
                    : active || failed
                      ? CircleAlert
                      : Circle;
              return (
                <li key={index} className="flex items-start gap-2.5 leading-snug">
                  <Icon
                    className={`mt-0.5 size-4 shrink-0 ${
                      active && running
                        ? "motion-safe:animate-spin"
                        : failed
                          ? "text-status-error"
                          : "text-content-secondary"
                    }`}
                  />
                  <span
                    className={
                      done || skipped ? "text-content-secondary line-through" : "wrap-anywhere"
                    }
                  >
                    {content}
                  </span>
                  {active && !running && (
                    <span className="shrink-0 text-caption text-content-secondary">已中断</span>
                  )}
                  {skipped && (
                    <span className="shrink-0 text-caption text-content-secondary">已跳过</span>
                  )}
                  {failed && <span className="shrink-0 text-caption text-status-error">失败</span>}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </ExecutionRow>
  );
});

export const ExecutionProcess = memo(function ExecutionProcess({
  parts,
  startedAt,
  completedAt,
  adapter,
  children,
}: {
  parts: MessageTurn["groups"];
  startedAt?: string;
  completedAt?: number;
  adapter: TimelineAdapter;
  children: () => ReactNode;
}) {
  const steps = parts.flatMap((part) => (part.type === "activity" ? part.steps : []));
  const commands = steps.filter(
    (step) =>
      step.kind === "tool" &&
      (step.toolCall.terminalId || adapter.classify(step.toolCall) === "command"),
  ).length;
  const elapsed = (completedAt ?? NaN) - Date.parse(startedAt ?? "");
  const title = ["执行过程", commands && `${commands} 条命令`].filter(Boolean).join(" · ");
  return (
    <ExecutionRow
      icon={<History />}
      title={title}
      detail={elapsed >= 0 ? formatDuration(elapsed) : undefined}
    >
      {() => <div className="flex min-w-0 flex-col gap-2">{children()}</div>}
    </ExecutionRow>
  );
});
