import { CheckIcon, ChevronRightIcon, CircleDashedIcon } from "lucide-react";
import { cn } from "../lib/utils";
import {
  Reasoning,
  ReasoningTrigger,
  useReasoning,
} from "../ai-elements/reasoning";
import { Shimmer } from "../ai-elements/shimmer";
import { CollapsibleContent } from "../ui/collapsible";
import { LoadingSpinner } from "../ui/loading";

export interface ThoughtProcessStep {
  id: string;
  label: string;
  status: "done" | "running" | "pending";
  duration?: string;
}

export interface ThoughtChainBlockProps {
  text: string;
  streaming?: boolean;
  durationSeconds?: number | null;
  summary?: string;
  processSteps?: ThoughtProcessStep[];
  defaultExpanded?: boolean;
}

function ThoughtTriggerInner({
  summary,
  durationSeconds,
}: {
  summary?: string;
  durationSeconds?: number | null;
}) {
  const { isStreaming, isOpen, duration } = useReasoning();
  const displayDuration =
    typeof durationSeconds === "number" && durationSeconds > 0
      ? durationSeconds
      : duration;

  const label =
    summary ??
    (isStreaming ? "正在思考与排查代码上下文…" : "已完成推理与代码排查");

  const durationText =
    typeof displayDuration === "number"
      ? `${displayDuration.toFixed(displayDuration % 1 === 0 ? 1 : 1)}s`
      : null;

  return (
    <ReasoningTrigger
      className={cn(
        "group/trigger inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-control py-0.5 text-caption leading-4.5 font-medium transition-colors",
        isStreaming || isOpen
          ? "text-content-primary"
          : "text-content-secondary hover:text-content-primary",
      )}
    >
      {isStreaming ? (
        <Shimmer className="text-caption font-medium text-content-primary" duration={1.4}>
          {label}
        </Shimmer>
      ) : (
        <span>{label}</span>
      )}
      {durationText ? (
        <span className="tabular-nums font-mono text-meta leading-4 font-normal text-content-tertiary">
          {durationText}
        </span>
      ) : null}
      <ChevronRightIcon
        className={cn(
          "size-3.25 text-content-tertiary transition-transform duration-toggle",
          isOpen && "rotate-90 text-content-secondary",
        )}
      />
    </ReasoningTrigger>
  );
}

export function ThoughtChainBlock({
  text,
  streaming = false,
  durationSeconds,
  summary,
  processSteps,
  defaultExpanded = false,
}: ThoughtChainBlockProps) {
  const hasSteps = Boolean(processSteps && processSteps.length > 0);
  if (!text.trim() && !streaming && !hasSteps) return null;

  return (
    <Reasoning
      className="mb-0 w-full"
      defaultOpen={defaultExpanded}
      duration={
        typeof durationSeconds === "number" && durationSeconds > 0
          ? durationSeconds
          : undefined
      }
      isStreaming={streaming}
    >
      <ThoughtTriggerInner
        durationSeconds={durationSeconds}
        summary={summary}
      />

      <CollapsibleContent className="mt-2.5">
        <div className="flex items-start gap-3.5 pb-1 pl-0.5 text-caption">
          <div
            aria-hidden="true"
            className="w-0.5 shrink-0 self-stretch rounded-pill bg-line-subtle"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {text.trim() ? (
              <div className="flex flex-col gap-1">
                <span className="text-meta leading-4 font-medium text-content-tertiary">
                  思维链
                </span>
                <p className="m-0 whitespace-pre-wrap text-caption leading-relaxed text-content-secondary">
                  {text}
                </p>
              </div>
            ) : null}

            {hasSteps ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-meta leading-4 font-medium text-content-tertiary">
                  处理过程
                </span>
                <div className="flex flex-col gap-1.5">
                  {processSteps!.map((step) => (
                    <div
                      className="flex items-center justify-between gap-3"
                      key={step.id}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {step.status === "done" ? (
                          <CheckIcon className="size-3 shrink-0 text-status-success" />
                        ) : step.status === "running" ? (
                          <LoadingSpinner size="sm" />
                        ) : (
                          <CircleDashedIcon className="size-3 shrink-0 text-content-tertiary" />
                        )}
                        <span
                          className={cn(
                            "truncate text-caption leading-4.5",
                            step.status === "running"
                              ? "font-medium text-content-primary"
                              : "text-content-secondary",
                          )}
                        >
                          {step.label}
                        </span>
                      </div>
                      {step.duration ? (
                        <span className="tabular-nums shrink-0 font-mono text-meta leading-4 text-content-tertiary">
                          {step.duration}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </CollapsibleContent>
    </Reasoning>
  );
}
