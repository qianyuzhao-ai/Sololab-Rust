import { Fragment, useMemo, type ComponentProps } from "react";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "../../ai-elements/reasoning";
import { Shimmer } from "../../ai-elements/shimmer";
import { Message, MessageContent } from "../../ai-elements/message";
import type {
  PendingPermissionRequest,
  StreamNoticeInfo,
} from "@sololab/shared-types";
import { ConversationStream } from "../ConversationStream";
import { MarkdownContent } from "../MarkdownContent";
import { ToolCallCard, type TerminalLiveOutput } from "../ToolCallCard";
import { SubagentProgressCard } from "../SubagentProgressCard";
import { Approval } from "./Approval";
import { QuestionFormCard } from "../QuestionFormCard";
import { MultimodalMediaBlock } from "../MultimodalMediaBlock";
import { StreamNoticeBanner } from "../StreamNoticeBanner";
import { SystemStreamDivider } from "../SystemStreamDivider";
import { groupTurns, type TimelineEntry } from "./turns";
import { UserMessage } from "./UserMessage";
import { ReadingTools } from "./ReadingTools";
import { Activity } from "./Activity";

export interface MessageStreamProps {
  entries: TimelineEntry[];
  running?: boolean;
  stopped?: boolean;
  terminals?: Record<string, TerminalLiveOutput>;
  permissions?: PendingPermissionRequest[];
  onQuote?: (text: string) => void;
  onReuse?: (text: string) => void;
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
  running,
  stopped,
  terminals,
  permissions,
  onQuote,
  onReuse,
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
  return (
    <ReadingTools onQuote={onQuote}>
      <ConversationStream>
        {turns.map((turn, index) => {
          const latest = index === turns.length - 1;
          const time = turn.createdAt ? new Date(turn.createdAt) : null;
          const prior = turns[index - 1]?.createdAt;
          return (
            <Fragment key={turn.id}>
              {time &&
                Number.isFinite(+time) &&
                (!prior ||
                  time.toDateString() !== new Date(prior).toDateString()) && (
                  <SystemStreamDivider
                    kind="timestamp"
                    label={time.toLocaleString("zh-CN", {
                      month: "long",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  />
                )}
              {turn.groups.map((group) => {
                if (group.type !== "entry")
                  return (
                    <Activity
                      key={group.id}
                      edits={group.type === "edits"}
                      tools={group.tools}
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
                        onQuote={onQuote}
                        onReuse={onReuse}
                      />
                    );
                  case "assistant": {
                    const final = turn.answer === e.id;
                    return (
                      <MarkdownContent
                        key={e.id}
                        text={e.text}
                        streaming={e.streaming}
                        stopped={e.stopped || (latest && final && stopped)}
                        showActions={
                          final && !turn.failed && !(latest && running)
                        }
                        onClickFileRef={onJumpToDiff}
                        onQuote={onQuote}
                        onResumeStopped={latest ? onResume : undefined}
                      />
                    );
                  }
                  case "thought":
                    return e.text || e.streaming ? (
                      <Reasoning
                        key={e.id}
                        isStreaming={e.streaming}
                        duration={e.durationSeconds ?? undefined}
                      >
                        <ReasoningTrigger />
                        <ReasoningContent>{e.text}</ReasoningContent>
                      </Reasoning>
                    ) : null;
                  case "tool":
                    return (
                      <ToolCallCard
                        key={e.id}
                        toolCall={e.toolCall}
                        terminal={
                          e.toolCall.terminalId
                            ? terminals?.[e.toolCall.terminalId]
                            : undefined
                        }
                        onOpenTerminalInRightPanel={onOpenTerminal}
                      />
                    );
                  case "subagent":
                    return (
                      <SubagentProgressCard key={e.id} subagent={e.subagent} />
                    );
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
                      <Message key={e.id} from="system">
                        <MessageContent>
                          {e.decision ?? "授权请求已失效"}
                        </MessageContent>
                      </Message>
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
              })}
              {latest && stopped && !turn.answer && (
                <Message from="system" role="status">
                  <MessageContent>已停止生成</MessageContent>
                </Message>
              )}
              {latest &&
                running &&
                turn.groups.length === 1 &&
                !permissions?.length && <Shimmer>正在准备回复…</Shimmer>}
            </Fragment>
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
