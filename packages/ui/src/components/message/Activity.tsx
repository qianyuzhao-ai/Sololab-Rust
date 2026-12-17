import { useId } from "react";
import {
  Bot,
  Brain,
  FilePenLine,
  FileText,
  Globe,
  Search,
  Wrench,
} from "lucide-react";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
} from "../../ai-elements/chain-of-thought";
import { CommitFiles } from "../../ai-elements/commit";
import { Button } from "../../ai-elements/ui/button";
import { FileEditJumpCard } from "../FileEditJumpCard";
import { SubagentDetails } from "../SubagentProgressCard";
import { ExecutionRow } from "./ExecutionRow";
import {
  ToolCallCard,
  ToolCallDetails,
  type TerminalLiveOutput,
} from "../ToolCallCard";
import {
  executionSummary,
  stepAction,
  stepState,
  stepTarget,
  stateLabels,
} from "./execution";
import { ImagePreview } from "./MessageImage";
import { toolImages } from "./toolImages";
import type { ExecutionStep } from "./turns";

interface ActivityProps {
  steps: ExecutionStep[];
  loadImage?: (path: string) => Promise<Blob>;
  stopped?: boolean;
  terminals?: Record<string, TerminalLiveOutput>;
  onOpenTerminal?: (id: string) => void;
  onViewAll?: () => void;
  onJump?: (path: string, id?: string | null) => void;
}

function stepIcon(step: ExecutionStep) {
  if (step.kind === "thought") return Brain;
  if (step.kind === "subagent") return Bot;
  switch (step.toolCall.kind) {
    case "read":
      return FileText;
    case "search":
      return Search;
    case "fetch":
      return Globe;
    case "edit":
    case "delete":
    case "move":
      return FilePenLine;
    default:
      return Wrench;
  }
}

function isEdit(step: ExecutionStep) {
  return (
    step.kind === "tool" &&
    step.toolCall.status === "completed" &&
    ["edit", "move", "delete"].includes(step.toolCall.kind ?? "") &&
    step.toolCall.locations.length > 0
  );
}

function StepDetail({
  step,
  onJump,
}: Pick<ActivityProps, "onJump"> & {
  step: ExecutionStep;
}) {
  if (step.kind === "thought")
    return <p className="whitespace-pre-wrap wrap-anywhere">{step.text}</p>;
  if (step.kind === "subagent")
    return (
      <>
        <p>
          {step.subagent.role} · {step.subagent.turns} 轮 ·{" "}
          {step.subagent.toolCalls} 次工具调用
        </p>
        <SubagentDetails subagent={step.subagent} />
      </>
    );
  const tool = step.toolCall;
  if (isEdit(step)) {
    const files = [...new Set(tool.locations.map((location) => location.path))];
    return (
      <CommitFiles>
        {files.map((path) => (
          <FileEditJumpCard
            key={path}
            filePath={path}
            changeId={tool.fileChangeId}
            additions={files.length === 1 ? tool.additions : null}
            deletions={files.length === 1 ? tool.deletions : null}
            autoApproved={tool.autoReview?.approved}
            onJumpToDiff={onJump}
          />
        ))}
      </CommitFiles>
    );
  }
  const paths = tool.locations.map(({ path, line }) =>
    line ? `${path}:${line}` : path,
  );
  return (
    <>
      {tool.title && <p>{tool.title}</p>}
      {paths
        .filter((path) => !tool.title?.includes(path))
        .map((path, index) => (
          <p key={index}>{path}</p>
        ))}
      <ToolCallDetails toolCall={tool} />
    </>
  );
}

export function Activity({
  steps,
  stopped,
  onViewAll,
  ...callbacks
}: ActivityProps) {
  const contentId = useId();
  return (
    <ChainOfThought>
      <ChainOfThoughtHeader aria-controls={contentId}>
        {executionSummary(steps, stopped)}
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent
        id={contentId}
        className="relative space-y-2 pl-6 before:absolute before:inset-y-0 before:left-2 before:w-px before:bg-border"
      >
        {steps.map((step) => {
          const state = stepState(step);
          const active = state === "active" || state === "pending";
          if (step.kind === "tool") {
            const tool = step.toolCall;
            const terminal = tool.terminalId
              ? callbacks.terminals?.[tool.terminalId]
              : undefined;
            if (tool.kind === "execute" || terminal) {
              return (
                <ToolCallCard
                  key={step.id}
                  toolCall={tool}
                  terminal={terminal}
                  stopped={active && stopped}
                  onOpenTerminalInRightPanel={callbacks.onOpenTerminal}
                />
              );
            }
          }
          const images = step.kind === "tool" ? toolImages(step.toolCall) : [];
          const duration =
            step.kind === "tool" && step.toolCall.durationMs != null
              ? `${step.toolCall.durationMs} ms`
              : step.kind === "thought" && step.durationSeconds != null
                ? `${step.durationSeconds} s`
                : null;
          const status = active && stopped ? "已停止" : stateLabels[state];
          const action = stepAction(step);
          const target = stepTarget(step);
          const label =
            state === "complete" && step.kind === "tool"
              ? `已${action}`
              : `${action} · ${status}`;
          return (
            <ExecutionRow
              key={step.id}
              icon={stepIcon(step)}
              label={label}
              target={target}
              failed={state === "failed"}
              title={
                [
                  step.kind === "tool"
                    ? step.toolCall.title || step.toolCall.locations[0]?.path
                    : target,
                  duration,
                ]
                  .filter(Boolean)
                  .join("\n") || undefined
              }
            >
              <p className="text-xs">
                {[status, duration].filter(Boolean).join(" · ")}
              </p>
              <StepDetail step={step} onJump={callbacks.onJump} />
              {images.map((src, index) => (
                <ImagePreview
                  key={index}
                  src={src}
                  alt={
                    src.startsWith("data:")
                      ? "工具输出的图片"
                      : src.split("/").pop() || "图片"
                  }
                  loadImage={callbacks.loadImage}
                />
              ))}
            </ExecutionRow>
          );
        })}
        {onViewAll && steps.some(isEdit) && (
          <Button variant="outline" onClick={onViewAll}>
            查看全部变更
          </Button>
        )}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
