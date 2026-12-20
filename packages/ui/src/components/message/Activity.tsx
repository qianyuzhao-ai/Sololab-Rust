import {
  Brain,
  Users,
  Plug,
  Search,
  ShieldCheck,
  CircleHelp,
  FileCode2,
  FileSearch,
  Globe,
  Image,
  Wrench,
} from "lucide-react";
import { MessageResponse } from "../../ai-elements/message";
import { CommitFiles } from "../../ai-elements/commit";
import { FileEditJumpCard } from "../FileEditJumpCard";
import { ExecutionRow } from "./ExecutionRow";
import { TerminalStreamCard } from "../TerminalStreamCard";
import {
  findChange,
  isEditKind,
  terminalForTool,
  type StreamChange,
  type TerminalLiveOutput,
} from "./results";
import {
  parseAskQuestionTool,
  stepAction,
  stepState,
  formatDuration,
  stateLabels,
  type ParsedAskQuestionItem,
} from "./execution";
import { TextActions } from "./TextActions";
import { ImagePreview } from "./MessageImage";
import { toolImages } from "./toolImages";
import { AgySubagentCluster } from "./AgySubagentCluster";
import { isAgySubagentTool } from "./agyStream";
import { activityRuns, commandInput, replacementInput, reviewReason, type TimelineAdapter } from "./adapters";
import { memo, useMemo, type ReactNode } from "react";
import type { ExecutionStep } from "./turns";

type ActivityStep = Exclude<ExecutionStep, { kind: "subagent" }>;

interface ActivityProps {
  steps: ExecutionStep[];
  adapter: TimelineAdapter;
  inlineDiff?: (id: string) => ReactNode;
  loadImage?: (path: string) => Promise<Blob>;
  stopped?: boolean;
  terminals?: Record<string, TerminalLiveOutput>;
  changes: StreamChange[];
  onJump?: (filePath: string) => void;
}

function stepIcon(step: ActivityStep) {
  if (step.kind === "thought") return Brain;
  switch (step.toolCall.kind) {
    case "read":
      return FileSearch;
    case "search":
      return FileSearch;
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

function isEdit(step: ActivityStep) {
  return (
    step.kind === "tool" &&
    step.toolCall.status === "completed" &&
    isEditKind(step.toolCall.kind) &&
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
              <span className="ml-1.5 text-caption font-normal text-content-secondary">多选</span>
            )}
          </p>
          {item.options.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1 text-caption text-content-secondary">
              {item.options.map((opt, optIdx) => (
                <li key={optIdx} className="flex items-start gap-1.5">
                  <span className="shrink-0 tabular-nums text-content-tertiary">{optIdx + 1}.</span>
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

const StepDetail = memo(function StepDetail({
  step,
  onJump,
  changes,
}: Pick<ActivityProps, "onJump" | "changes"> & {
  step: ActivityStep;
}) {
  const tool = step.kind === "tool" ? step.toolCall : undefined;
  const input = useMemo(() => {
    if (!tool || tool.rawInput == null) return "";
    return typeof tool.rawInput === "string"
      ? tool.rawInput
      : JSON.stringify(tool.rawInput, null, 2);
  }, [tool?.rawInput]);

  if (step.kind === "thought") {
    return (
      <MessageResponse
        mode={step.streaming ? "streaming" : "static"}
        parseIncompleteMarkdown={step.streaming}
        isAnimating={step.streaming}
      >
        {step.text}
      </MessageResponse>
    );
  }
  if (!tool) return null;
  const askedQuestions = parseAskQuestionTool(tool);
  if (askedQuestions) {
    return (
      <>
        <AskQuestionDetail items={askedQuestions} />
        {tool.textOutput && <Output title="结果" text={tool.textOutput} />}
      </>
    );
  }
  const files = [...new Set(tool.locations.map((location) => location.path))];
  return (
    <>
      {isEdit(step) ? (
        <CommitFiles>
          {files.map((path) => {
            const change = findChange(changes, path, tool.fileChangeId);
            return (
              <FileEditJumpCard
                key={path}
                filePath={path}
                additions={change?.additions ?? (files.length === 1 ? tool.additions : null)}
                deletions={change?.deletions ?? (files.length === 1 ? tool.deletions : null)}
                autoApproved={change?.autoApproved ?? tool.autoReview?.approved}
                onJumpToDiff={onJump ? () => onJump(change?.filePath ?? path) : undefined}
              />
            );
          })}
        </CommitFiles>
      ) : (
        tool.locations.map(({ path, line }, index) => (
          <p className="font-mono text-caption" key={index}>
            {path}
            {line ? `:${line}` : ""}
          </p>
        ))
      )}
      {tool.autoReview?.trigger && <p className="wrap-anywhere">{reviewReason(tool.autoReview)}</p>}
      {input && <Output title="参数" text={input} />}
      {tool.textOutput && <Output title="结果" text={tool.textOutput} />}
    </>
  );
});

export const Activity = memo(function Activity(props: ActivityProps) {
  const runs = useMemo(
    () => activityRuns(props.steps, props.adapter),
    [props.steps, props.adapter],
  );
  return (
    <div className="relative flex min-w-0 flex-col gap-1 before:absolute before:inset-y-4 before:left-2 before:border-l before:border-line-subtle">
      {runs.map((run) => {
        const isSubagentWave =
          props.adapter.groupSubagents &&
          run.every((s) => s.kind === "tool" && isAgySubagentTool(s.toolCall));
        if (isSubagentWave) {
          return (
            <div key={run[0].id} className="relative min-w-0">
              <AgySubagentCluster
                steps={run as Extract<ExecutionStep, { kind: "tool" }>[]}
                stopped={props.stopped}
                loadImage={props.loadImage}
              />
            </div>
          );
        }
        const searches = run.filter(
          (s) => s.kind === "tool" && s.toolCall.kind === "search",
        ).length;
        const reads = run.length - searches;
        const title = [searches && `搜索 ${searches} 次`, reads && `读取 ${reads} 次`]
          .filter(Boolean)
          .join("，");
        return (
          <div key={run[0].id} className="relative min-w-0">
            {run.length === 1 ? (
              <ActivityRows {...props} steps={run} />
            ) : (
              <ExecutionRow icon={<Search />} title={title}>
                {() => <ActivityRows {...props} steps={run} />}
              </ExecutionRow>
            )}
          </div>
        );
      })}
    </div>
  );
});

function ActivityRows({ steps, stopped, adapter, inlineDiff, ...callbacks }: ActivityProps) {
  return (
    <>
      {steps.map((step) => {
        if (step.kind === "subagent") return null;
        const state = stepState(step);
        const active = state === "active" || state === "pending";
        const tool = step.kind === "tool" ? step.toolCall : undefined;
        const terminal = tool && terminalForTool(tool, callbacks.terminals);
        const type = tool && adapter.classify(tool);
        const review = tool && adapter.review(tool);
        const command = tool && commandInput(tool.rawInput);
        const askedQuestions = tool ? parseAskQuestionTool(tool) : null;
        if (tool && !askedQuestions && (type === "command" || terminal)) {
          return (
            <TerminalStreamCard
              key={step.id}
              tool={tool}
              commandInput={command}
              review={review}
              terminal={terminal}
              stopped={active && stopped}
            />
          );
        }
        const images = tool ? toolImages(tool) : [];
        const icons = { review: ShieldCheck, web: Globe, mcp: Plug, subagent: Users };
        const Icon = type && type !== "command" && type !== "tool"
          ? icons[type]
          : images.length ? Image : askedQuestions ? CircleHelp : stepIcon(step);
        const title =
          step.kind === "thought"
            ? "思考摘要"
            : type === "review"
              ? "自动安全审查"
              : askedQuestions
                ? askedQuestions.length > 1
                  ? `向你提问（${askedQuestions.length} 题）`
                  : "向你提问"
                : (tool && adapter.toolTitle(tool)) || stepAction(step);
        let detail: string | undefined;
        if (active && stopped) detail = "已停止";
        else if (active || state === "failed" || state === "cancelled") detail = stateLabels[state];
        else if (step.kind === "thought" && step.durationSeconds != null) {
          detail = formatDuration(step.durationSeconds * 1000);
        } else if (tool?.locations.length === 1) {
          const name = tool.locations[0].path.split("/").pop();
          if (name && !title.includes(name)) detail = name;
        } else if (tool?.locations.length) detail = `${tool.locations.length} 个位置`;
        const status =
          state === "failed"
            ? "error"
            : active && !stopped
              ? state === "pending"
                ? "pending"
                : "running"
              : undefined;
        const hasDetail =
          !tool ||
          tool.locations.length ||
          images.length ||
          tool.rawInput != null ||
          tool.textOutput ||
          tool.autoReview?.trigger;
        const diff = tool?.fileChangeId && inlineDiff?.(tool.fileChangeId);
        if (
          diff &&
          !tool?.textOutput &&
          (!tool?.rawInput || replacementInput(tool.rawInput)) &&
          !images.length &&
          !review
        ) {
          return (
            <div key={step.id} className="relative">
              {diff}
            </div>
          );
        }
        return (
          <div key={step.id}>
            <ExecutionRow
              icon={<Icon />}
              title={title}
              detail={[review, detail].filter(Boolean).join(" · ")}
              status={status}
            >
              {hasDetail
                ? () => (
                    <>
                      <StepDetail step={step} changes={callbacks.changes} onJump={callbacks.onJump} />
                      {images.map((src, index) => (
                        <ImagePreview
                          key={index}
                          src={src}
                          alt={
                            src.startsWith("data:") ? "工具输出的图片" : src.split("/").pop() || "图片"
                          }
                          loadImage={callbacks.loadImage}
                        />
                      ))}
                    </>
                  )
                : undefined}
            </ExecutionRow>
            {diff && <div className="ml-6">{diff}</div>}
          </div>
        );
      })}
    </>
  );
}
