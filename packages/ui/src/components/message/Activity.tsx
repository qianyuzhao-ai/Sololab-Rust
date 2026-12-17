import {
  Bot,
  Brain,
  FileCode2,
  FileSearch,
  Globe,
  Terminal,
  Image,
  Wrench,
} from "lucide-react";
import { MessageResponse } from "../../ai-elements/message";
import { CommitFiles } from "../../ai-elements/commit";
import { Button } from "../../ai-elements/ui/button";
import { FileEditJumpCard } from "../FileEditJumpCard";
import { SubagentDetails } from "../SubagentProgressCard";
import { ExecutionRow } from "./ExecutionRow";
import { ToolCallCard, type TerminalLiveOutput } from "../ToolCallCard";
import {
  stepAction,
  stepState,
  stepTarget,
  summarizeThought,
  formatDuration,
  stateLabels,
} from "./execution";
import { TextActions } from "./TextActions";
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
      return FileSearch;
    case "search":
      return FileSearch;
    case "execute":
      return Terminal;
    case "think":
      return Brain;
    case "fetch":
      return Globe;
    case "edit":
    case "delete":
    case "move":
      return FileCode2;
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

function Output({ title, text }: { title: string; text: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/50">
      <div className="flex items-center justify-between border-b px-3 py-1 text-xs">
        {title}
        <TextActions text={text} />
      </div>
      <pre className="max-h-72 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-foreground">
        {text}
      </pre>
    </div>
  );
}

function StepDetail({
  step,
  onJump,
}: Pick<ActivityProps, "onJump"> & {
  step: ExecutionStep;
}) {
  if (step.kind === "thought")
    return (
      <MessageResponse isAnimating={step.streaming}>
        {step.text}
      </MessageResponse>
    );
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
  const input =
    typeof tool.rawInput === "string"
      ? tool.rawInput
      : JSON.stringify(tool.rawInput, null, 2);
  const files = [...new Set(tool.locations.map((location) => location.path))];
  return (
    <>
      {isEdit(step) ? (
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
      ) : (
        tool.locations.map(({ path, line }, index) => (
          <p className="font-mono text-xs" key={index}>
            {path}
            {line ? `:${line}` : ""}
          </p>
        ))
      )}
      {input && <Output title="参数" text={input} />}
      {tool.textOutput && <Output title="结果" text={tool.textOutput} />}
    </>
  );
}

export function Activity({
  steps,
  stopped,
  onViewAll,
  ...callbacks
}: ActivityProps) {
  return (
    <>
      {steps.map((step) => {
        const state = stepState(step);
        const active = state === "active" || state === "pending";
        const tool = step.kind === "tool" ? step.toolCall : undefined;
        const terminal = tool?.terminalId
          ? callbacks.terminals?.[tool.terminalId]
          : undefined;
        if (tool && (tool.kind === "execute" || terminal)) {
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
        const images = tool ? toolImages(tool) : [];
        const Icon = images.length ? Image : stepIcon(step);
        const title =
          step.kind === "thought"
            ? ["思考过程", summarizeThought(step.text)]
                .filter(Boolean)
                .join(" · ")
            : tool?.title || stepAction(step);
        const detail =
          active && stopped
            ? "已停止"
            : state === "failed" || state === "pending" || state === "cancelled"
              ? stateLabels[state]
              : step.kind === "thought" && step.durationSeconds != null
                ? formatDuration(step.durationSeconds * 1000)
                : tool?.locations.length === 1
                  ? tool.locations[0].path.split("/").pop()
                  : tool?.locations.length
                    ? `${tool.locations.length} 个位置`
                    : step.kind === "subagent"
                      ? stepTarget(step)
                      : undefined;
        const hasDetail =
          !tool ||
          tool.locations.length ||
          images.length ||
          tool.rawInput != null ||
          tool.textOutput;
        return (
          <ExecutionRow
            key={step.id}
            icon={<Icon />}
            title={title}
            detail={detail}
            status={active && !stopped ? "in_progress" : state}
          >
            {hasDetail ? (
              <>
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
              </>
            ) : null}
          </ExecutionRow>
        );
      })}
      {onViewAll && steps.some(isEdit) && (
        <Button variant="outline" onClick={onViewAll}>
          查看全部变更
        </Button>
      )}
    </>
  );
}
