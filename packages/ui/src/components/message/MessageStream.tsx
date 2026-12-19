import { memo, useMemo, type ComponentProps } from "react";
import { Shimmer } from "../../ai-elements/shimmer";
import type { AgentProviderId, PromptAttachment, StreamNoticeInfo } from "@sololab/shared-types";
import { ConversationStream } from "../ConversationStream";
import { MarkdownContent } from "../MarkdownContent";
import { TerminalStreamCard } from "../TerminalStreamCard";
import type { UnifiedDiffViewer } from "../UnifiedDiffViewer";
import { groupResults, type StreamChange, type TerminalLiveOutput } from "./results";
import { Approval, type StreamPermission } from "./Approval";
import { QuestionFormCard } from "../QuestionFormCard";
import { MultimodalMediaBlock } from "../MultimodalMediaBlock";
import { StreamNoticeBanner } from "../StreamNoticeBanner";
import { SystemStreamDivider } from "../SystemStreamDivider";
import { groupTurns, timelineGroups, type MessageTurn, type TimelineEntry } from "./turns";
import { UserMessage } from "./UserMessage";
import { ReadingTools } from "./ReadingTools";
import { SubagentList } from "../SubagentList";
import { timelineAdapter } from "./adapters";
import { Activity } from "./Activity";
import { ExecutionProcess, PlanCard } from "./ExecutionProcess";
import { extractTurnNavItems } from "./CodingTurnNav";

export interface MessageStreamProps {
  entries: TimelineEntry[];
  provider?: AgentProviderId;
  openKey?: number;
  loadImage?: (path: string) => Promise<Blob>;
  running?: boolean;
  stopped?: boolean;
  terminals?: Record<string, TerminalLiveOutput>;
  permissions?: StreamPermission[];
  onQuote?: (text: string) => void;
  onResend?: (text: string, files: PromptAttachment[], noteIds?: string[]) => Promise<boolean>;
  onOpenNote?: (id: string) => void;
  fileChanges?: StreamChange[];
  onRollback?: ComponentProps<typeof UnifiedDiffViewer>["onRollback"];
  onOpenUrl?: (url: string) => void;
  onOpenFileDiff?: (filePath: string) => void;
  onNotice?: (notice: StreamNoticeInfo) => void;
  onApprove?: ComponentProps<typeof Approval>["onSelectOption"];
  onAnswer?: ComponentProps<typeof QuestionFormCard>["onSubmit"];
  onResume?: () => void;
}

export const MessageStream = memo(function MessageStream({
  entries,
  provider,
  openKey,
  loadImage,
  running,
  stopped,
  terminals,
  permissions,
  onQuote,
  onResend,
  onOpenNote,
  fileChanges,
  onOpenUrl,
  onOpenFileDiff,
  onNotice,
  onApprove,
  onAnswer,
  onResume,
}: MessageStreamProps) {
  const adapter = timelineAdapter(provider);
  const inlineApprovals = new Set(
    entries.flatMap((e) => (e.kind === "approval" ? [e.approvalId] : [])),
  );
  const turns = useMemo(() => {
    const awaiting = new Set(
      permissions?.flatMap((request) =>
        request.toolCallId && onApprove ? [request.toolCallId] : [],
      ),
    );
    return groupTurns(entries, awaiting, provider);
  }, [entries, permissions, onApprove, provider]);
  const results = useMemo(
    () => groupResults(turns, fileChanges, terminals),
    [turns, fileChanges, terminals],
  );
  const navigation = useMemo(
    () => extractTurnNavItems(turns, running, stopped),
    [turns, running, stopped],
  );

  function renderResults(turnId?: string) {
    const group = results.get(turnId);
    if (!group || !group.outputs.length) return null;
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {group.outputs.map((terminal) => (
          <TerminalStreamCard
            key={terminal.terminalId}
            terminal={terminal}
            stopped={stopped && turnId === turns.at(-1)?.id}
          />
        ))}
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
          const groups = timelineGroups(turn, live || (latest && stopped), adapter.preserve);
          const remaining = renderResults(turn.id);
          const lastProcess = [...groups].reverse().find((g) => g.type === "process");
          const answer = turn.groups.find((g) => g.type === "entry" && g.entry.id === turn.answer);
          const completedAt =
            answer?.type === "entry" && answer.entry.kind === "assistant"
              ? answer.entry.completedAt
              : undefined;
          function renderGroup(group: MessageTurn["groups"][number]): React.ReactNode {
            if (group.type === "activity")
              return (
                <Activity
                  key={group.id}
                  steps={group.steps}
                  adapter={adapter}
                  loadImage={loadImage}
                  terminals={terminals}
                  stopped={latest && stopped}
                  changes={changes ?? []}
                  onJump={onOpenFileDiff}
                />
              );
            const e = group.entry;
            switch (e.kind) {
              case "plan":
                return (
                  <PlanCard
                    key={e.id}
                    title={adapter.planTitle}
                    entries={e.entries}
                    running={live}
                  />
                );
              case "user":
                return (
                  <UserMessage
                    key={e.id}
                    entry={e}
                    loadImage={loadImage}
                    onResend={onResend}
                    onOpenNote={onOpenNote}
                    disabled={running}
                  />
                );
              case "assistant": {
                const final = turn.answer === e.id;
                const progress =
                  !final ||
                  groups.slice(groups.indexOf(group) + 1).some((g) => g.type === "process");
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
                      onOpenUrl={onOpenUrl}
                      onJump={onOpenFileDiff}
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
                  <SystemStreamDivider key={e.id} kind="guardian" title={e.title} meta={e.meta} />
                );
              case "media":
                return <MultimodalMediaBlock key={e.id} items={e.items} />;
              case "approval": {
                const request = permissions?.find((p) => p.approvalId === e.approvalId);
                if (request && onApprove && !e.decision)
                  return <Approval key={e.id} request={request} onSelectOption={onApprove} />;
                return (
                  <p key={e.id} className="text-caption text-content-secondary">
                    {e.decision ?? "授权请求已失效"}
                  </p>
                );
              }
              case "question":
                return <QuestionFormCard key={e.id} request={e.request} onSubmit={onAnswer} />;
              case "notice":
                return <StreamNoticeBanner key={e.id} notice={e.notice} onAction={onNotice} />;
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
            <section key={turn.id} data-turn-id={turn.id} className="min-w-0 shrink-0 scroll-mt-5">
              <ol aria-label="对话时间线" className="sl-timeline flex min-w-0 flex-col gap-3">
                {groups.map((group) => {
                  if (group.type === "agents")
                    return (
                      <li key="agents">
                        <SubagentList agents={group.agents} />
                      </li>
                    );
                  if (group.type === "entry")
                    return (
                      <li
                        key={group.entry.id}
                        data-timeline-step={group.entry.kind === "plan" ? "" : undefined}
                        className="min-w-0"
                      >
                        {renderGroup(group)}
                      </li>
                    );
                  if (!group.folded) {
                    return (
                      <li key={group.id} data-timeline-step="" className="min-w-0">
                        {group.parts.map(renderGroup)}
                      </li>
                    );
                  }
                  return (
                    <li key={group.id} className="min-w-0">
                      <ExecutionProcess
                        adapter={adapter}
                        parts={group.parts}
                        startedAt={turn.createdAt}
                        completedAt={group === lastProcess ? completedAt : undefined}
                      >
                        {() => group.parts.map(renderGroup)}
                      </ExecutionProcess>
                    </li>
                  );
                })}
                {remaining && <li className="min-w-0">{remaining}</li>}
              </ol>
              {latest &&
                stopped &&
                !turn.groups.some(
                  (g) =>
                    g.type === "entry" &&
                    g.entry.kind === "assistant" &&
                    (g.entry.stopped || g.entry.id === turn.answer),
                ) && (
                  <p role="status" className="mt-4 text-ui text-content-secondary">
                    已停止生成
                  </p>
                )}
              {live && (
                <p role="status" className="mt-4 w-fit text-ui text-content-secondary">
                  {permissions?.length ? (
                    "等待审批"
                  ) : turn.groups.some(
                      (g) =>
                        g.type === "entry" &&
                        g.entry.kind === "question" &&
                        !g.entry.request.resolution,
                    ) ? (
                    "等待回复"
                  ) : (
                    <Shimmer as="span">正在处理</Shimmer>
                  )}
                </p>
              )}
            </section>
          );
        })}
        {renderResults()}
        {onApprove &&
          permissions
            ?.filter((p) => !inlineApprovals.has(p.approvalId))
            .map((p) => <Approval key={p.approvalId} request={p} onSelectOption={onApprove} />)}
      </ConversationStream>
    </ReadingTools>
  );
});
