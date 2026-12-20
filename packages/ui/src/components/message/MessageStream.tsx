import { memo, useMemo, useRef, type ComponentProps } from "react";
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
import { timelineAdapter, type TimelineAdapter } from "./adapters";
import { Activity } from "./Activity";
import { AgyPlanMilestone } from "./AgyTaskDock";
import { ExecutionProcess, PlanCard } from "./ExecutionProcess";
import { extractTurnNavItems } from "./CodingTurnNav";

const EMPTY_CHANGES: StreamChange[] = [];

function sameArrayShallow<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameTurn(a: MessageTurn, b: MessageTurn): boolean {
  if (a === b) return true;
  if (
    a.id !== b.id ||
    a.answer !== b.answer ||
    a.failed !== b.failed ||
    a.createdAt !== b.createdAt ||
    a.groups.length !== b.groups.length
  ) {
    return false;
  }
  for (let i = 0; i < a.groups.length; i++) {
    const ga = a.groups[i];
    const gb = b.groups[i];
    if (ga.type !== gb.type) return false;
    if (ga.type === "entry" && gb.type === "entry") {
      if (ga.entry !== gb.entry) return false;
    } else if (ga.type === "activity" && gb.type === "activity") {
      if (ga.id !== gb.id || !sameArrayShallow(ga.steps, gb.steps)) return false;
    }
  }
  return true;
}

function sameRecordShallow<T>(
  a: Record<string, T> | undefined,
  b: Record<string, T> | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function collectTurnTerminals(
  turn: MessageTurn,
  terminals: Record<string, TerminalLiveOutput> | undefined,
): Record<string, TerminalLiveOutput> | undefined {
  if (!terminals) return undefined;
  let scoped: Record<string, TerminalLiveOutput> | undefined;
  for (const group of turn.groups) {
    if (group.type !== "activity") continue;
    for (const step of group.steps) {
      if (step.kind !== "tool") continue;
      const tid =
        step.toolCall.terminalId ??
        (step.toolCall.kind === "execute" ? step.toolCall.toolCallId : undefined);
      if (tid && terminals[tid]) {
        if (!scoped) scoped = {};
        scoped[tid] = terminals[tid];
      }
    }
  }
  return scoped;
}

function turnNeedsPermissions(turn: MessageTurn, latest: boolean, running?: boolean): boolean {
  if (latest && running) return true;
  for (const group of turn.groups) {
    if (group.type === "entry" && group.entry.kind === "approval" && !group.entry.decision) {
      return true;
    }
  }
  return false;
}

interface TurnSectionProps {
  turn: MessageTurn;
  latest: boolean;
  running?: boolean;
  stopped?: boolean;
  userDisabled?: boolean;
  adapter: TimelineAdapter;
  changes?: StreamChange[];
  outputs?: TerminalLiveOutput[];
  terminals?: Record<string, TerminalLiveOutput>;
  permissions?: StreamPermission[];
  loadVideo?: (path: string) => Promise<Blob>;
  loadImage?: (path: string) => Promise<Blob>;
  onResend?: (text: string, files: PromptAttachment[], noteIds?: string[]) => Promise<boolean>;
  onOpenNote?: (id: string) => void;
  onOpenUrl?: (url: string) => void;
  onOpenFileDiff?: (filePath: string) => void;
  onNotice?: (notice: StreamNoticeInfo) => void;
  onApprove?: ComponentProps<typeof Approval>["onSelectOption"];
  onAnswer?: ComponentProps<typeof QuestionFormCard>["onSubmit"];
  onResume?: () => void;
}

const TurnSection = memo(function TurnSection({
  turn,
  latest,
  running,
  stopped,
  userDisabled,
  adapter,
  changes,
  outputs,
  terminals,
  permissions,
  loadImage,
  loadVideo,
  onResend,
  onOpenNote,
  onOpenUrl,
  onOpenFileDiff,
  onNotice,
  onApprove,
  onAnswer,
  onResume,
}: TurnSectionProps) {
  const live = Boolean(latest && running);
  const groups = useMemo(
    () => timelineGroups(turn, live || Boolean(latest && stopped), adapter.preserve),
    [turn, live, latest, stopped, adapter.preserve],
  );
  const lastProcess = useMemo(() => {
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i].type === "process") return groups[i];
    }
    return undefined;
  }, [groups]);
  const answer = useMemo(
    () => turn.groups.find((g) => g.type === "entry" && g.entry.id === turn.answer),
    [turn],
  );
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
          changes={changes ?? EMPTY_CHANGES}
          onJump={onOpenFileDiff}
        />
      );
    const e = group.entry;
    switch (e.kind) {
      case "plan":
        return adapter.dockedPlan ? (
          <AgyPlanMilestone
            key={e.id}
            entries={e.entries}
            running={live}
            docked={latest}
          />
        ) : (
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
            disabled={userDisabled}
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
              loadVideo={loadVideo}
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
    <section
      data-turn-id={turn.id}
      className={latest ? "min-w-0 shrink-0 scroll-mt-5" : "sl-turn-settled min-w-0 shrink-0 scroll-mt-5"}
    >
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
        {outputs && outputs.length > 0 && (
          <li className="min-w-0">
            <div className="flex min-w-0 flex-col gap-3">
              {outputs.map((terminal) => (
                <TerminalStreamCard
                  key={terminal.terminalId}
                  terminal={terminal}
                  stopped={stopped && latest}
                />
              ))}
            </div>
          </li>
        )}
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
});

export interface MessageStreamProps {
  entries: TimelineEntry[];
  provider?: AgentProviderId;
  openKey?: number;
  loadVideo?: (path: string) => Promise<Blob>;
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
  loadVideo,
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
  const inlineApprovals = useMemo(
    () => new Set(entries.flatMap((e) => (e.kind === "approval" ? [e.approvalId] : []))),
    [entries],
  );

  const prevTurnsRef = useRef<MessageTurn[]>([]);
  const turns = useMemo(() => {
    const awaiting = new Set(
      permissions?.flatMap((request) =>
        request.toolCallId && onApprove ? [request.toolCallId] : [],
      ),
    );
    const next = groupTurns(entries, awaiting, provider);
    const prev = prevTurnsRef.current;
    const prevById = new Map(prev.map((t) => [t.id, t]));
    const stabilized = next.map((turn) => {
      const existing = prevById.get(turn.id);
      return existing && sameTurn(existing, turn) ? existing : turn;
    });
    prevTurnsRef.current = stabilized;
    return stabilized;
  }, [entries, permissions, onApprove, provider]);

  const prevResultsRef = useRef<ReturnType<typeof groupResults>>(new Map());
  const results = useMemo(() => {
    const next = groupResults(turns, fileChanges, terminals);
    const prev = prevResultsRef.current;
    const stabilized = new Map<string | undefined, { changes: StreamChange[]; outputs: TerminalLiveOutput[] }>();
    for (const [key, value] of next) {
      const existing = prev.get(key);
      if (
        existing &&
        sameArrayShallow(existing.changes, value.changes) &&
        sameArrayShallow(existing.outputs, value.outputs)
      ) {
        stabilized.set(key, existing);
      } else {
        stabilized.set(key, {
          changes:
            existing && sameArrayShallow(existing.changes, value.changes)
              ? existing.changes
              : value.changes,
          outputs:
            existing && sameArrayShallow(existing.outputs, value.outputs)
              ? existing.outputs
              : value.outputs,
        });
      }
    }
    prevResultsRef.current = stabilized;
    return stabilized;
  }, [turns, fileChanges, terminals]);

  const prevTurnTerminalsRef = useRef<Map<string, Record<string, TerminalLiveOutput> | undefined>>(
    new Map(),
  );
  const turnTerminals = useMemo(() => {
    const prev = prevTurnTerminalsRef.current;
    const next = new Map<string, Record<string, TerminalLiveOutput> | undefined>();
    for (const turn of turns) {
      const scoped = collectTurnTerminals(turn, terminals);
      const existing = prev.get(turn.id);
      next.set(turn.id, sameRecordShallow(existing, scoped) ? existing : scoped);
    }
    prevTurnTerminalsRef.current = next;
    return next;
  }, [turns, terminals]);

  const navigation = useMemo(
    () => extractTurnNavItems(turns, running, stopped),
    [turns, running, stopped],
  );

  const orphanOutputs = results.get(undefined)?.outputs;

  return (
    <ReadingTools onQuote={onQuote}>
      <ConversationStream
        navigation={navigation}
        running={running}
        watchKey={`${openKey ?? 0}:${turns.at(-1)?.id ?? ""}`}
      >
        {turns.map((turn, index) => {
          const latest = index === turns.length - 1;
          const turnResult = results.get(turn.id);
          return (
            <TurnSection
              key={turn.id}
              turn={turn}
              latest={latest}
              running={latest ? running : false}
              stopped={latest ? stopped : false}
              userDisabled={running}
              adapter={adapter}
              changes={turnResult?.changes}
              outputs={turnResult?.outputs}
              terminals={turnTerminals.get(turn.id)}
              permissions={turnNeedsPermissions(turn, latest, running) ? permissions : undefined}
              loadImage={loadImage}
              loadVideo={loadVideo}
              onResend={onResend}
              onOpenNote={onOpenNote}
              onOpenUrl={onOpenUrl}
              onOpenFileDiff={onOpenFileDiff}
              onNotice={onNotice}
              onApprove={onApprove}
              onAnswer={onAnswer}
              onResume={latest ? onResume : undefined}
            />
          );
        })}
        {orphanOutputs && orphanOutputs.length > 0 && (
          <div className="flex min-w-0 flex-col gap-3">
            {orphanOutputs.map((terminal) => (
              <TerminalStreamCard key={terminal.terminalId} terminal={terminal} />
            ))}
          </div>
        )}
        {onApprove &&
          permissions
            ?.filter((p) => !inlineApprovals.has(p.approvalId))
            .map((p) => <Approval key={p.approvalId} request={p} onSelectOption={onApprove} />)}
      </ConversationStream>
    </ReadingTools>
  );
});
