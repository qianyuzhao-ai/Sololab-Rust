import { Fragment, useCallback, useMemo, useState, type ComponentProps } from "react";
import { Shimmer } from "../../ai-elements/shimmer";
import type {
  PromptAttachment,
  StreamNoticeInfo,
} from "@sololab/shared-types";
import { ConversationStream } from "../ConversationStream";
import { MarkdownContent } from "../MarkdownContent";
import { TerminalStreamCard } from "../TerminalStreamCard";
import { UnifiedDiffViewer } from "../UnifiedDiffViewer";
import { groupResults, type StreamChange, type TerminalLiveOutput } from "./results";
import { Approval, type StreamPermission } from "./Approval";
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
import { SubagentList } from "../SubagentList";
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
  permissions?: StreamPermission[];
  onQuote?: (text: string) => void;
  onResend?: (text: string, files: PromptAttachment[]) => Promise<boolean>;
  fileChanges?: StreamChange[];
  onRollback?: ComponentProps<typeof UnifiedDiffViewer>["onRollback"];
  onNotice?: (notice: StreamNoticeInfo) => void;
  onApprove?: ComponentProps<typeof Approval>["onSelectOption"];
  onAnswer?: ComponentProps<typeof QuestionFormCard>["onSubmit"];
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
  fileChanges,
  onRollback,
  onNotice,
  onApprove,
  onAnswer,
  onResume,
}: MessageStreamProps) {
  const inline = new Set(
    entries.flatMap((e) => (e.kind === "approval" ? [e.approvalId] : [])),
  );
  const turns = useMemo(() => groupTurns(entries), [entries]);
  const results = useMemo(
    () => groupResults(turns, fileChanges, terminals),
    [turns, fileChanges, terminals],
  );
  const [focus, setFocus] = useState<{ id: string; request: number }>();
  const showChange = useCallback((id: string) => {
    setFocus((previous) => ({ id, request: (previous?.request ?? 0) + 1 }));
  }, []);
  const navigation = useMemo(
    () => extractTurnNavItems(turns, running, stopped),
    [turns, running, stopped],
  );
  function renderResults(turnId?: string) {
    const group = results.get(turnId);
    if (!group) return null;
    const { outputs, changes } = group;
    const additions = changes.reduce((sum, change) => sum + change.additions, 0);
    const deletions = changes.reduce((sum, change) => sum + change.deletions, 0);
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {outputs.map((terminal) => (
          <TerminalStreamCard
            key={terminal.terminalId}
            terminal={terminal}
            stopped={stopped && turnId === turns.at(-1)?.id}
          />
        ))}
        {!!changes.length && (
          <section aria-label="文件变更" className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-center gap-2 text-caption text-content-secondary">
              <span>{changes.length} 处文件变更</span>
              <span className="font-mono text-status-success">+{additions}</span>
              <span className="font-mono text-status-error">−{deletions}</span>
            </div>
            {changes.map((change) => (
              <UnifiedDiffViewer
                key={change.id}
                change={change}
                focusRequest={focus?.id === change.id ? focus.request : undefined}
                onRollback={onRollback}
              />
            ))}
          </section>
        )}
      </div>
    );
  }

  return (
    <ReadingTools onQuote={onQuote}>
      <ConversationStream
        navigation={navigation}
        running={running}
        watchKey={`${openKey ?? 0}:${turns.at(-1)?.id ?? ""}`}
      >
        {turns.map((turn, index) => {
          const latest = index === turns.length - 1;
          const changes = results.get(turn.id)?.changes;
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
                  stopped={latest && stopped}
                  changes={changes ?? []}
                  onJump={showChange}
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
                    <MarkdownContent
                      completedAt={e.completedAt}
                      text={e.text}
                      loadImage={loadImage}
                      streaming={e.streaming}
                      stopped={e.stopped || (latest && final && stopped)}
                      showActions={!progress && !turn.failed && !live}
                      changes={changes}
                      onJump={showChange}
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
                      onSelectOption={onApprove}
                    />
                  );
                return (
                  <p key={e.id} className="text-caption text-content-secondary">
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
                {results.has(turn.id) && (
                  <li className="min-w-0">{renderResults(turn.id)}</li>
                )}
              </ol>
              {latest && stopped && !turn.answer && (
                <p
                  role="status"
                  className="mt-4 text-ui text-content-secondary"
                >
                  已停止生成
                </p>
              )}
              {live && (
                <p
                  role="status"
                  className="mt-4 w-fit text-ui text-content-secondary"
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
        {renderResults()}
        {onApprove &&
          permissions
            ?.filter((p) => !inline.has(p.approvalId))
            .map((p) => (
              <Approval
                key={p.approvalId}
                request={p}
                onSelectOption={onApprove}
              />
            ))}
      </ConversationStream>
    </ReadingTools>
  );
}
