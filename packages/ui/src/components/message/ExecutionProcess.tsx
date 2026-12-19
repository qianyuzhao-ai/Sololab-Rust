import { Button } from "../../ui/button";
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
                  done || skipped
                    ? "text-content-secondary line-through"
                    : "wrap-anywhere"
                }
              >
                {content}
              </span>
              {active && !running && (
                <span className="shrink-0 text-caption text-content-secondary">
                  已中断
                </span>
              )}
              {skipped && (
                <span className="shrink-0 text-caption text-content-secondary">
                  已跳过
                </span>
              )}
              {failed && (
                <span className="shrink-0 text-caption text-status-error">失败</span>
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
  const commands = steps.filter((step) =>
    step.kind === "tool" && (step.toolCall.kind === "execute" || step.toolCall.terminalId),
  ).length;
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
  const summary = plan?.length && duration
    ? `已执行 ${duration}`
    : ["执行过程", duration, count !== commands && `${count} 项`].filter(Boolean).join(" · ");
  const title = commands ? `${summary} · ${commands} 条命令` : summary;
  return (
    <ExecutionRow
      title={running && label ? `${title} · ${label}` : title}
      openTitle={title}
      status={running ? "running" : undefined}
      extraTrigger={
        plan?.length ? (
          <Button
            size="xs"
            variant="ghost"
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <Circle className="size-3.5" />
            {
              plan.filter(
                (e) => e.status === "completed" || e.status === "done",
              ).length
            }
            /{plan.length} 步
          </Button>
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
