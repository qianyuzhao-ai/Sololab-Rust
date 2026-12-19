import {
  Bot,
  Brain,
  CircleHelp,
  FileCode2,
  FileSearch,
  Globe,
  Terminal,
  Image,
  Wrench,
} from "lucide-react";
import { MessageResponse } from "../../ai-elements/message";
import { CommitFiles } from "../../ai-elements/commit";
import { Button } from "../../ui/button";
import { FileEditJumpCard } from "../FileEditJumpCard";
import { SubagentDetails } from "../SubagentProgressCard";
import { ExecutionRow } from "./ExecutionRow";
import { ToolCallCard, type TerminalLiveOutput } from "../ToolCallCard";
import {
  parseAskQuestionTool,
  stepAction,
  stepState,
  stepTarget,
  summarizeThought,
  formatDuration,
  stateLabels,
  type ParsedAskQuestionItem,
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
    <div className="min-w-0 overflow-hidden rounded-card border bg-surface-panel/50">
      <div className="flex items-center justify-between border-b px-3 py-1 text-caption">
        {title}
        <TextActions text={text} />
      </div>
      <pre className="max-h-72 overflow-auto p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap wrap-anywhere text-content-primary">
        {text}
      </pre>
    </div>
  );
}

function AskQuestionDetail({ items }: { items: ParsedAskQuestionItem[] }) {
  return (
    <div className="divide-y divide-line-subtle/60 overflow-hidden rounded-card border border-line-subtle bg-surface-base">
      {items.map((item, idx) => (
        <div key={idx} className="px-3 py-2.5">
          <p className="font-medium leading-snug text-content-primary">
            {items.length > 1 ? `${idx + 1}. ` : ""}
            {item.question}
            {item.multiSelect && (
              <span className="ml-1.5 text-caption font-normal text-content-secondary">
                多选
              </span>
            )}
          </p>
          {item.options.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1 text-caption text-content-secondary">
              {item.options.map((opt, optIdx) => (
                <li key={optIdx} className="flex items-start gap-1.5">
                  <span className="shrink-0 tabular-nums text-content-tertiary">
                    {optIdx + 1}.
                  </span>
                  <span className="min-w-0 wrap-anywhere">
                    {opt.label}
                    {opt.recommended && (
                      <span className="ml-1.5 rounded-tiny bg-status-success-subtle px-1 py-0.5 text-micro font-medium text-status-success">
                        推荐
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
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
  const askedQuestions = parseAskQuestionTool(tool);
  if (askedQuestions) {
    return (
      <>
        <AskQuestionDetail items={askedQuestions} />
        {tool.textOutput && <Output title="结果" text={tool.textOutput} />}
      </>
    );
  }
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
          <p className="font-mono text-caption" key={index}>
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
        const askedQuestions = tool ? parseAskQuestionTool(tool) : null;
        const Icon = images.length
          ? Image
          : askedQuestions
            ? CircleHelp
            : stepIcon(step);
        const title =
          step.kind === "thought"
            ? ["思考过程", summarizeThought(step.text)]
                .filter(Boolean)
                .join(" · ")
            : askedQuestions
              ? askedQuestions.length > 1
                ? `向你提问（${askedQuestions.length} 题）`
                : "向你提问"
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
