import { Fragment, useMemo, type ComponentProps } from "react";
import { Shimmer } from "../../ai-elements/shimmer";
import type {
  PendingPermissionRequest,
  PromptAttachment,
  StreamNoticeInfo,
} from "@sololab/shared-types";
import { ConversationStream } from "../ConversationStream";
import { MarkdownContent } from "../MarkdownContent";
import type { TerminalLiveOutput } from "../ToolCallCard";
import { Approval } from "./Approval";
import { QuestionFormCard } from "../QuestionFormCard";
import { MultimodalMediaBlock } from "../MultimodalMediaBlock";
import { StreamNoticeBanner } from "../StreamNoticeBanner";
import { SystemStreamDivider } from "../SystemStreamDivider";
import {
  groupTurns,
  timelineGroups,
  type MessageTurn,
  type TimelineEntry,
} from "./turns";
import { UserMessage } from "./UserMessage";
import { ReadingTools } from "./ReadingTools";
import { SubagentList } from "../SubagentProgressCard";
import { Activity } from "./Activity";
import { ExecutionProcess, PlanCard } from "./ExecutionProcess";
import { extractTurnNavItems } from "./CodingTurnNav";

export interface MessageStreamProps {
  entries: TimelineEntry[];
  openKey?: number;
  loadImage?: (path: string) => Promise<Blob>;
  running?: boolean;
  stopped?: boolean;
  terminals?: Record<string, TerminalLiveOutput>;
  permissions?: PendingPermissionRequest[];
  onQuote?: (text: string) => void;
  onResend?: (text: string, files: PromptAttachment[]) => Promise<boolean>;
  onJumpToDiff?: (path: string, changeId?: string | null) => void;
  onOpenTerminal?: (id: string) => void;
  onNotice?: (notice: StreamNoticeInfo) => void;
  onApprove?: ComponentProps<typeof Approval>["onSelectOption"];
  onAnswer?: ComponentProps<typeof QuestionFormCard>["onSubmit"];
  onPreviewChanges?: () => void;
  onResume?: () => void;
}

export function MessageStream({
  entries,
  openKey,
  loadImage,
  running,
  stopped,
  terminals,
  permissions,
  onQuote,
  onResend,
  onJumpToDiff,
  onOpenTerminal,
  onNotice,
  onApprove,
  onAnswer,
  onPreviewChanges,
  onResume,
}: MessageStreamProps) {
  const inline = new Set(
    entries.flatMap((e) => (e.kind === "approval" ? [e.approvalId] : [])),
  );
  const turns = useMemo(() => groupTurns(entries), [entries]);
  const navigation = useMemo(
    () => extractTurnNavItems(turns, running, stopped),
    [turns, running, stopped],
  );
  return (
    <ReadingTools onQuote={onQuote}>
      <ConversationStream
        navigation={navigation}
        running={running}
        watchKey={`${openKey ?? 0}:${turns.at(-1)?.id ?? ""}`}
      >
        {turns.map((turn, index) => {
          const latest = index === turns.length - 1;
          const live = Boolean(latest && running);
          const groups = timelineGroups(turn, live || (latest && stopped));
          const first = turn.groups[0];
          const plan =
            first?.type === "entry" && first.entry.kind === "user"
              ? first.entry.plan
              : undefined;
          const lastProcess = [...groups]
            .reverse()
            .find((g) => g.type === "process");
          const answer = turn.groups.find(
            (g) => g.type === "entry" && g.entry.id === turn.answer,
          );
          const completedAt =
            answer?.type === "entry" && answer.entry.kind === "assistant"
              ? answer.entry.completedAt
              : undefined;
          function renderGroup(
            group: MessageTurn["groups"][number],
          ): React.ReactNode {
            if (group.type === "activity")
              return (
                <Activity
                  key={group.id}
                  steps={group.steps}
                  loadImage={loadImage}
                  terminals={terminals}
                  onOpenTerminal={onOpenTerminal}
                  stopped={latest && stopped}
                  onJump={onJumpToDiff}
                  onViewAll={onPreviewChanges}
                />
              );
            const e = group.entry;
            switch (e.kind) {
              case "user":
                return (
                  <UserMessage
                    key={e.id}
                    entry={e}
                    loadImage={loadImage}
                    onResend={onResend}
                    disabled={running}
                  />
                );
              case "assistant": {
                const final = turn.answer === e.id;
                const progress =
                  !final ||
                  groups
                    .slice(groups.indexOf(group) + 1)
                    .some((g) => g.type === "process");
                return (
                  <div key={e.id}>
                    {progress && (
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                        进度更新
                      </p>
                    )}
                    <MarkdownContent
                      completedAt={e.completedAt}
                      text={e.text}
                      loadImage={loadImage}
                      streaming={e.streaming}
                      stopped={e.stopped || (latest && final && stopped)}
                      showActions={!progress && !turn.failed && !live}
                      onClickFileRef={onJumpToDiff}
                      onResumeStopped={latest ? onResume : undefined}
                    />
                  </div>
                );
              }
              case "divider":
                return e.dividerKind === "compaction" ? (
                  <SystemStreamDivider
                    key={e.id}
                    kind="compaction"
                    label={e.title}
                    inProgress={e.inProgress}
                  />
                ) : (
                  <SystemStreamDivider
                    key={e.id}
                    kind="guardian"
                    title={e.title}
                    meta={e.meta}
                  />
                );
              case "media":
                return <MultimodalMediaBlock key={e.id} items={e.items} />;
              case "approval": {
                const request = permissions?.find(
                  (p) => p.approvalId === e.approvalId,
                );
                if (request && onApprove && !e.decision)
                  return (
                    <Approval
                      key={e.id}
                      request={request}
                      onPreviewChanges={onPreviewChanges}
                      onSelectOption={onApprove}
                    />
                  );
                return (
                  <p key={e.id} className="text-xs text-muted-foreground">
                    {e.decision ?? "授权请求已失效"}
                  </p>
                );
              }
              case "question":
                return (
                  <QuestionFormCard
                    key={e.id}
                    request={e.request}
                    onSubmit={onAnswer}
                  />
                );
              case "notice":
                return (
                  <StreamNoticeBanner
                    key={e.id}
                    notice={e.notice}
                    onAction={onNotice}
                  />
                );
              case "error":
                return (
                  <StreamNoticeBanner
                    key={e.id}
                    notice={{
                      id: e.id,
                      severity: "error",
                      title: e.title ?? "任务没有完成",
                      description: e.message,
                      actionLabel: e.actionLabel ?? "检查环境",
                      actionKind: e.actionLabel ? undefined : "doctor",
                    }}
                    onAction={onNotice}
                  />
                );
            }
          }
          return (
            <section
              key={turn.id}
              data-turn-id={turn.id}
              className="min-w-0 shrink-0 scroll-mt-5"
            >
              <ol aria-label="对话时间线" className="flex flex-col gap-5">
                {groups.map((group, i) => {
                  if (group.type === "agents")
                    return (
                      <li key="agents">
                        <SubagentList agents={group.agents} />
                      </li>
                    );
                  if (group.type === "entry")
                    return (
                      <Fragment key={group.entry.id}>
                        <li className="min-w-0">{renderGroup(group)}</li>
                        {group.entry.kind === "user" &&
                          !!plan?.length &&
                          (live || !lastProcess) && (
                            <li>
                              <PlanCard entries={plan} running={live} />
                            </li>
                          )}
                      </Fragment>
                    );
                  const main = group === lastProcess;
                  const active =
                    live &&
                    main &&
                    !groups
                      .slice(i + 1)
                      .some(
                        (g) =>
                          g.type === "entry" && g.entry.kind === "assistant",
                      );
                  return (
                    <li key={group.id} className="min-w-0">
                      <ExecutionProcess
                        key={live ? "live" : "history"}
                        parts={group.parts}
                        startedAt={turn.createdAt}
                        completedAt={main ? completedAt : undefined}
                        running={active}
                        plan={main && !live ? plan : undefined}
                      >
                        {() => group.parts.map(renderGroup)}
                      </ExecutionProcess>
                    </li>
                  );
                })}
              </ol>
              {latest && stopped && !turn.answer && (
                <p
                  role="status"
                  className="mt-4 text-[13px] text-muted-foreground"
                >
                  已停止生成
                </p>
              )}
              {live && (
                <p
                  role="status"
                  className="mt-4 w-fit text-[13px] text-muted-foreground"
                >
                  {permissions?.length ? (
                    "等待审批"
                  ) : (
                    <Shimmer as="span">模型回复中</Shimmer>
                  )}
                </p>
              )}
            </section>
          );
        })}
        {onApprove &&
          permissions
            ?.filter((p) => !inline.has(p.approvalId))
            .map((p) => (
              <Approval
                key={p.approvalId}
                request={p}
                onPreviewChanges={onPreviewChanges}
                onSelectOption={onApprove}
              />
            ))}
      </ConversationStream>
    </ReadingTools>
  );
}
