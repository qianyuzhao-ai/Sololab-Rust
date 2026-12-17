import { useEffect, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  CircleSlash,
  LoaderCircle,
} from "lucide-react";
import type { PlanEntry } from "@sololab/shared-types";
import { ExecutionRow } from "./ExecutionRow";
import {
  formatDuration,
  parseAskQuestionTool,
  stepAction,
  stepState,
} from "./execution";
import type { MessageTurn } from "./turns";

export function PlanCard({
  entries,
  running,
}: {
  entries: PlanEntry[];
  running: boolean;
}) {
  return (
    <section
      aria-label="任务计划"
      className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-foreground"
    >
      <ol className="flex flex-col gap-2 text-[13.5px]">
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
                      ? "text-destructive"
                      : "text-muted-foreground"
                }`}
              />
              <span
                className={
                  done || skipped
                    ? "text-muted-foreground line-through"
                    : "wrap-anywhere"
                }
              >
                {content}
              </span>
              {active && !running && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  已中断
                </span>
              )}
              {skipped && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  已跳过
                </span>
              )}
              {failed && (
                <span className="shrink-0 text-xs text-destructive">失败</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ExecutionProcess({
  parts,
  startedAt,
  completedAt,
  running,
  plan,
  children,
}: {
  parts: MessageTurn["groups"];
  startedAt?: string;
  completedAt?: number;
  running: boolean;
  plan?: PlanEntry[];
  children: () => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const steps = parts.flatMap((p) => (p.type === "activity" ? p.steps : []));
  const count = steps.length + parts.filter((p) => p.type === "entry").length;
  const active =
    [...steps]
      .reverse()
      .find((s) => ["active", "pending"].includes(stepState(s))) ??
    steps.at(-1);
  const label =
    active?.kind === "thought"
      ? "思考中"
      : active?.kind === "tool"
        ? parseAskQuestionTool(active.toolCall)
          ? "向你提问"
          : active.toolCall.title || stepAction(active)
        : active?.subagent.role;
  const elapsed =
    (running ? now : (completedAt ?? NaN)) - Date.parse(startedAt ?? "");
  const duration =
    elapsed >= 0
      ? running && elapsed < 60000
        ? `${Math.max(1, Math.floor(elapsed / 1000))}s`
        : formatDuration(elapsed)
      : undefined;
  const title =
    plan?.length && duration
      ? `已执行 ${duration}`
      : ["执行过程", duration, `${count} 项`].filter(Boolean).join(" · ");
  return (
    <ExecutionRow
      title={running && label ? `${title} · ${label}` : title}
      openTitle={title}
      status={running ? "in_progress" : undefined}
      extraTrigger={
        plan?.length ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-0.5 text-[13px] text-muted-foreground tabular-nums hover:bg-accent/60 hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
          >
            <Circle className="size-3.5" />
            {
              plan.filter(
                (e) => e.status === "completed" || e.status === "done",
              ).length
            }
            /{plan.length} 步
          </button>
        ) : null
      }
      afterTrigger={
        expanded && plan?.length ? (
          <div className="mt-2.5">
            <PlanCard entries={plan} running={false} />
          </div>
        ) : null
      }
    >
      <div className="flex min-w-0 flex-col gap-2">{children()}</div>
    </ExecutionRow>
  );
}
