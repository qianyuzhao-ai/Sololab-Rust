import { useMemo, useState } from "react";
import {
  AlertCircle,
  FileCode2,
  FolderPlus,
  PanelRight,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  AgentStatusBadge,
  CliBrandLogo,
  ConversationStream,
  ExplorationGroupRow,
  MarkdownContent,
  MultimodalMediaBlock,
  PermissionApprovalCard,
  PlanChecklistCard,
  PromptComposer,
  QuestionFormCard,
  StreamNoticeBanner,
  SubagentProgressCard,
  SystemStreamDivider,
  ThoughtChainBlock,
  ToolCallCard,
  providerDisplayName,
  providerKey,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  AgentProviderId,
  StreamNoticeInfo,
  ThinkingEffortLevel,
  ToolCallSnapshot,
  WorkspaceProject,
} from "@sololab/shared-types";
import type {
  SessionViewModel,
  TimelineEntry,
} from "../stores/workbenchStore";

function isExplorationReadOrSearch(tc: ToolCallSnapshot): boolean {
  return tc.kind === "read" || tc.kind === "search" || tc.kind === "fetch";
}

type RenderGroup =
  | { id: string; type: "single"; entry: TimelineEntry }
  | { id: string; type: "explore_group"; tools: ToolCallSnapshot[] };

function groupTimelineForDisplay(timeline: TimelineEntry[]): RenderGroup[] {
  const groups: RenderGroup[] = [];
  for (const entry of timeline) {
    if (entry.kind === "tool" && isExplorationReadOrSearch(entry.toolCall)) {
      const prev = groups[groups.length - 1];
      if (prev && prev.type === "explore_group") {
        prev.tools.push(entry.toolCall);
        continue;
      }
      groups.push({
        id: `exp-${entry.id}`,
        type: "explore_group",
        tools: [entry.toolCall],
      });
      continue;
    }
    groups.push({ id: entry.id, type: "single", entry });
  }
  return groups;
}

export interface SessionStageProps {
  agents: AgentHealthStatus[];
  activeWorkspace: WorkspaceProject | null;
  activeSession: SessionViewModel | null;
  selectedProvider: AgentProviderId;
  defaultThinkingEffort: ThinkingEffortLevel;
  inspectorOpen: boolean;
  totalPendingPermissions: number;
  bannerError: string | null;
  onDismissError: () => void;
  onOpenDoctor: () => void;
  onPickWorkspace: () => void;
  onReplayMockShowcase: () => void;
  onToggleMockErrorNotice: () => void;
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  onNewSession: (provider?: AgentProviderId) => void;
  onSendPrompt: (text: string, attachments?: string[]) => void;
  onCancelTurn: () => void;
  onChangeMode: (modeId: string) => void;
  onChangeModel: (modelId: string) => void;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onAnswerQuestion: (
    questionId: string,
    optionId: string,
    customNote?: string,
  ) => void;
  onDismissNotice: (noticeId: string) => void;
  onJumpToDiff: (filePath: string, changeId?: string | null) => void;
  onOpenTerminalInInspector: (terminalId: string) => void;
  onToggleInspector: () => void;
}

export function SessionStage({
  agents,
  activeWorkspace,
  activeSession,
  selectedProvider,
  defaultThinkingEffort,
  inspectorOpen,
  totalPendingPermissions,
  bannerError,
  onDismissError,
  onOpenDoctor,
  onPickWorkspace,
  onReplayMockShowcase,
  onToggleMockErrorNotice,
  onSelectProvider,
  onSelectThinkingEffort,
  onNewSession,
  onSendPrompt,
  onCancelTurn,
  onChangeMode,
  onChangeModel,
  onResolvePermission,
  onAnswerQuestion,
  onDismissNotice,
  onJumpToDiff,
  onOpenTerminalInInspector,
  onToggleInspector,
}: SessionStageProps) {
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);

  const effectiveProvider = activeSession?.provider ?? selectedProvider;
  const effectiveEffort =
    activeSession?.thinkingEffort ?? defaultThinkingEffort;
  const isMock = Boolean(activeSession?.isMockShowcase);

  const groupedTimeline = useMemo(
    () => groupTimelineForDisplay(activeSession?.timeline ?? []),
    [activeSession?.timeline],
  );

  const diffCount = activeSession?.fileChanges.length ?? 0;

  const handleNoticeAction = (notice: StreamNoticeInfo) => {
    if (notice.actionKind === "doctor") {
      onOpenDoctor();
    } else {
      onDismissNotice(notice.id);
    }
  };

  const handleAttachSample = () => {
    const candidates = [
      "crates/sololab-acp/src/session.rs",
      "packages/ui/src/components/PromptComposer.tsx",
      "docs/cli-adapters/README.md",
    ];
    const next = candidates.find((c) => !attachedFiles.includes(c));
    if (next) setAttachedFiles((prev) => [...prev, next]);
  };

  const canSendInStage = isMock || Boolean(activeWorkspace);

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-canvas)",
      }}
    >
      {/* Clean 48px Stage Header */}
      <header
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: "13.5px",
              fontWeight: 600,
              color: "var(--color-text-primary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {activeSession
              ? activeSession.title
              : activeWorkspace
                ? activeWorkspace.name
                : "Sololab 工作台"}
          </span>

          {isMock ? (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: "6px",
                background: "var(--color-bg-card)",
                border: "1px solid var(--color-border-subtle)",
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
                color: "var(--color-text-muted)",
                flexShrink: 0,
              }}
            >
              Sololab-Rust · main
            </span>
          ) : activeWorkspace ? (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: "6px",
                background: "var(--color-bg-card)",
                border: "1px solid var(--color-border-subtle)",
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
                color: "var(--color-text-muted)",
                flexShrink: 0,
              }}
            >
              {activeWorkspace.name}
            </span>
          ) : null}
        </div>

        {/* Right Controls: Mock Stream Replay + Right Extension Panel Toggle */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
          }}
        >
          {isMock ? (
            <>
              <button
                type="button"
                className="sl-btn"
                onClick={onReplayMockShowcase}
                title="清空并从头动态重播全套流式输出动画"
              >
                <Play size={12.5} strokeWidth={2} />
                <span>重播流式过程</span>
              </button>

              <button
                type="button"
                className="sl-btn sl-btn-ghost"
                onClick={onToggleMockErrorNotice}
                title="切换展示鉴权失败终态横幅样式"
              >
                <ShieldAlert size={13} strokeWidth={1.75} />
                <span>切换错误横幅</span>
              </button>
            </>
          ) : null}

          <button
            type="button"
            className="sl-btn"
            onClick={onToggleInspector}
            aria-label="切换右侧扩展工作台"
            style={{
              background: inspectorOpen
                ? "var(--color-bg-selected)"
                : "var(--color-bg-elevated)",
            }}
          >
            <PanelRight size={14} strokeWidth={1.75} />
            <span className="tabular-nums">
              右栏
              {diffCount > 0
                ? ` · 变更 (${diffCount})`
                : totalPendingPermissions > 0
                  ? ` · 审批 (${totalPendingPermissions})`
                  : ""}
            </span>
          </button>
        </div>
      </header>

      {/* Top Error Alert if Host Command Failed */}
      {bannerError ? (
        <div
          role="alert"
          style={{
            padding: "9px 18px",
            background: "var(--color-status-danger-soft)",
            borderBottom: "1px solid var(--color-border-danger)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            fontSize: "12.5px",
            color: "var(--color-status-danger)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <AlertCircle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span style={{ wordBreak: "break-word" }}>{bannerError}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
            <button
              type="button"
              className="sl-btn"
              onClick={onOpenDoctor}
              style={{ minHeight: "25px", padding: "2px 8px", fontSize: "11.5px" }}
            >
              检查环境
            </button>
            <button
              type="button"
              className="sl-icon-btn"
              aria-label="关闭错误提示"
              onClick={onDismissError}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Conversation Stream (AI Elements Auto-Scroll Container) */}
      <ConversationStream
        watchKey={`${activeSession?.id ?? "none"}:${activeSession?.timeline.length ?? 0}:${
          activeSession?.timeline[activeSession.timeline.length - 1]?.kind === "assistant"
            ? (activeSession.timeline[activeSession.timeline.length - 1] as { text: string }).text.length
            : 0
        }:${activeSession?.pendingPermissions.length ?? 0}`}
      >
        {!activeSession && !activeWorkspace ? (
          <div
            style={{
              marginTop: "42px",
              display: "flex",
              flexDirection: "column",
              gap: "18px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: "20px",
                  fontWeight: 600,
                  letterSpacing: "-0.02em",
                }}
              >
                选择本地代码仓库开始协作
              </h1>
              <p
                style={{
                  margin: 0,
                  fontSize: "13.5px",
                  lineHeight: 1.6,
                  color: "var(--color-text-secondary)",
                }}
              >
                通过标准 ACP（Agent Client Protocol v1）集中调度本机官方 Coding CLI，安全零封号风险。你也可以点击左上角「流式 UI 全场景预览」查看并调试全部流式组件样式。
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <button
                type="button"
                className="sl-btn sl-btn-primary"
                onClick={onPickWorkspace}
              >
                <FolderPlus size={14} strokeWidth={1.75} />
                <span>打开项目文件夹…</span>
              </button>
              <button type="button" className="sl-btn" onClick={onOpenDoctor}>
                <ShieldCheck size={14} strokeWidth={1.75} />
                <span>CLI 与 ACP 环境中心</span>
              </button>
            </div>

            {agents.length > 0 ? (
              <div
                style={{
                  marginTop: "6px",
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  gap: "10px",
                }}
              >
                {agents.map((agent) => (
                  <AgentStatusBadge
                    key={providerKey(agent.provider)}
                    agent={agent}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : !activeSession || activeSession.timeline.length === 0 ? (
          <div
            style={{
              marginTop: "42px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={{ display: "inline-flex", alignItems: "center", gap: "9px" }}>
              <CliBrandLogo provider={effectiveProvider} size={20} />
              <h2
                style={{
                  margin: 0,
                  fontSize: "18px",
                  fontWeight: 600,
                  letterSpacing: "-0.015em",
                }}
              >
                {activeWorkspace?.name ?? "新对话"}
              </h2>
            </div>

            <p
              style={{
                margin: 0,
                fontSize: "13.5px",
                lineHeight: 1.6,
                color: "var(--color-text-secondary)",
              }}
            >
              已在下方就绪 <strong>{providerDisplayName(effectiveProvider)}</strong>。发送任意开发任务，推理过程、工具轨迹与右栏文件变更 Diff 将实时流式呈现。
            </p>
          </div>
        ) : (
          <>
            {groupedTimeline.map((group, groupIdx) => {
              if (group.type === "explore_group") {
                return (
                  <ExplorationGroupRow
                    key={group.id}
                    toolCalls={group.tools}
                  />
                );
              }

              const { entry } = group;
              const isFirstUser = groupIdx === 0 && entry.kind === "user";

              return (
                <div
                  key={entry.id}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "16px",
                  }}
                >
                  {(() => {
                    switch (entry.kind) {
                      case "user":
                        return (
                          <div
                            style={{
                              alignSelf: "flex-end",
                              maxWidth: "82%",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "flex-end",
                              gap: "6px",
                            }}
                          >
                            {entry.attachments && entry.attachments.length > 0 ? (
                              <div
                                style={{
                                  display: "flex",
                                  flexWrap: "wrap",
                                  justifyContent: "flex-end",
                                  gap: "6px",
                                }}
                              >
                                {entry.attachments.map((att) => (
                                  <span
                                    key={att}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "5px",
                                      padding: "3px 9px",
                                      borderRadius: "7px",
                                      background: "var(--color-bg-card)",
                                      border: "1px solid var(--color-border-subtle)",
                                      fontFamily: "var(--font-mono)",
                                      fontSize: "11.5px",
                                      color: "var(--color-text-secondary)",
                                    }}
                                  >
                                    <FileCode2 size={12} strokeWidth={1.75} />
                                    <span>{att}</span>
                                  </span>
                                ))}
                              </div>
                            ) : null}

                            <div
                              style={{
                                padding: "11px 16px",
                                borderRadius: "18px",
                                background: "var(--color-bg-user-bubble)",
                                fontSize: "13.5px",
                                lineHeight: 1.58,
                                whiteSpace: "pre-wrap",
                                color: "var(--color-text-primary)",
                              }}
                            >
                              {entry.text}
                            </div>
                          </div>
                        );

                      case "thought":
                        return (
                          <ThoughtChainBlock
                            text={entry.text}
                            streaming={entry.streaming}
                            durationSeconds={entry.durationSeconds}
                          />
                        );

                      case "tool":
                        return (
                          <ToolCallCard
                            toolCall={entry.toolCall}
                            terminal={
                              entry.toolCall.terminalId
                                ? activeSession.terminals[entry.toolCall.terminalId]
                                : undefined
                            }
                            onJumpToDiff={onJumpToDiff}
                            onOpenTerminalInRightPanel={onOpenTerminalInInspector}
                          />
                        );

                      case "subagent":
                        return <SubagentProgressCard subagent={entry.subagent} />;

                      case "divider":
                        return entry.dividerKind === "compaction" ? (
                          <SystemStreamDivider
                            kind="compaction"
                            label={entry.title}
                            inProgress={entry.inProgress}
                          />
                        ) : (
                          <SystemStreamDivider
                            kind="guardian"
                            title={entry.title}
                            meta={entry.meta}
                          />
                        );

                      case "assistant":
                        return (
                          <MarkdownContent
                            text={entry.text}
                            streaming={entry.streaming}
                            onClickFileRef={(path) => onJumpToDiff(path)}
                          />
                        );

                      case "media":
                        return <MultimodalMediaBlock items={entry.items} />;

                      case "question":
                        return (
                          <QuestionFormCard
                            request={entry.request}
                            onSubmit={onAnswerQuestion}
                          />
                        );

                      case "notice":
                        return (
                          <StreamNoticeBanner
                            notice={entry.notice}
                            onAction={handleNoticeAction}
                          />
                        );

                      case "error":
                        return (
                          <StreamNoticeBanner
                            notice={{
                              id: entry.id,
                              severity: "error",
                              title: entry.message,
                              actionLabel: "检查环境",
                              actionKind: "doctor",
                            }}
                            onAction={handleNoticeAction}
                          />
                        );
                    }
                  })()}

                  {/* Place structured Plan Checklist right below the user's opening prompt */}
                  {isFirstUser && activeSession.planEntries.length > 0 ? (
                    <PlanChecklistCard entries={activeSession.planEntries} />
                  ) : null}
                </div>
              );
            })}

            {/* Fallback if plan exists without user message */}
            {groupedTimeline.length === 0 &&
            activeSession.planEntries.length > 0 ? (
              <PlanChecklistCard entries={activeSession.planEntries} />
            ) : null}

            {/* Inline Blocking Tool Permission Approval Cards */}
            {activeSession.pendingPermissions.map((req) => (
              <PermissionApprovalCard
                key={req.approvalId}
                request={req}
                onSelectOption={onResolvePermission}
              />
            ))}
          </>
        )}
      </ConversationStream>

      {/* Bottom Dock: Figma-Approved Concentric Capsule Composer + Cascading Menus */}
      <div
        style={{
          padding: "8px 24px 16px",
          background: "var(--color-bg-canvas)",
        }}
      >
        <PromptComposer
          disabled={!canSendInStage}
          running={Boolean(activeSession?.runningTurn)}
          placeholder={
            !canSendInStage
              ? "请先在左侧选择项目目录或切换到流式 UI 预览…"
              : `随心输入，或输入 / 调用指令`
          }
          agents={agents}
          provider={effectiveProvider}
          models={activeSession?.models?.availableModels}
          currentModelId={activeSession?.models?.currentModelId}
          thinkingEffort={effectiveEffort}
          modes={activeSession?.modes?.availableModes}
          currentModeId={activeSession?.modes?.currentModeId}
          availableCommands={activeSession?.availableCommands}
          contextUsage={activeSession?.contextUsage}
          attachedFiles={attachedFiles}
          onAttachDemoFile={handleAttachSample}
          onRemoveAttachedFile={(f) =>
            setAttachedFiles((prev) => prev.filter((x) => x !== f))
          }
          onSelectProvider={(prov) => {
            onSelectProvider(prov);
            if (!isMock && activeWorkspace && activeSession) {
              onNewSession(prov);
            }
          }}
          onSelectModel={onChangeModel}
          onSelectThinkingEffort={onSelectThinkingEffort}
          onSelectMode={onChangeMode}
          onSend={(txt) => {
            const files = attachedFiles.length > 0 ? [...attachedFiles] : undefined;
            setAttachedFiles([]);
            onSendPrompt(txt, files);
          }}
          onCancel={onCancelTurn}
        />
      </div>
    </main>
  );
}
