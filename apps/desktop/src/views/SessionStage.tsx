import { useComposer } from "./useComposer";
import {
  AlertCircleIcon,
  FolderPlusIcon,
  PanelLeftOpenIcon,
  PanelRightIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import {
  Button,
  PromptComposer,
  MessageStream,
  cn,
  type PromptQuickSuggestion,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  AgentProviderId,
  StreamNoticeInfo,
  ThinkingEffortLevel,
  WorkspaceProject,
  PromptAttachment,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

const PROJECT_SUGGESTIONS: PromptQuickSuggestion[] = [
  { label: "了解项目结构", prompt: "介绍当前项目的目录结构和主要入口。" },
  {
    label: "审查当前 Git 变更",
    prompt: "审查当前项目未提交的变更并指出潜在问题。",
  },
  {
    label: "检查测试覆盖",
    prompt: "分析当前项目的测试覆盖情况，建议优先补充哪些测试。",
  },
];

export interface SessionStageProps {
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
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
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  onNewSession: (provider?: AgentProviderId) => void;
  projects: WorkspaceProject[];
  onProject: (id?: string) => void;
  onSendPrompt: (
    text: string,
    attachments: PromptAttachment[],
    onTarget: (id: string) => void,
  ) => Promise<boolean>;
  onCancelTurn: () => Promise<void>;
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
  sidebarOpen,
  onOpenSidebar,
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
  onSelectProvider,
  onSelectThinkingEffort,
  onNewSession,
  onSendPrompt,
  projects,
  onProject,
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
  const composer = useComposer(
    activeSession,
    activeWorkspace,
    (d, onTarget) => onSendPrompt(d.text, d.files, onTarget),
    onCancelTurn,
  );

  const effectiveProvider = activeSession?.provider ?? selectedProvider;
  const effectiveEffort =
    activeSession?.thinkingEffort ?? defaultThinkingEffort;

  const diffCount = activeSession?.fileChanges.length ?? 0;
  const hasConversation = Boolean(
    activeSession && activeSession.timeline.length > 0,
  );
  const handleNoticeAction = (notice: StreamNoticeInfo) => {
    if (notice.actionKind === "doctor") {
      onOpenDoctor();
    } else {
      onDismissNotice(notice.id);
    }
  };

  const canSendInStage = Boolean(activeWorkspace);

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-oreo-base">
      {/* Clean 48px Center Top Bar (Figma: 01 & 02 Workbench) */}
      <header
        className={cn(
          "flex h-12 shrink-0 items-center justify-between gap-3 px-4",
          hasConversation && "border-b border-oreo-border-subtle",
        )}
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-2">
          {!sidebarOpen ? (
            <Button
              aria-label="展开左侧栏"
              className="size-7 rounded-[7px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
              onClick={onOpenSidebar}
              size="icon-sm"
              title="展开左侧栏"
              type="button"
              variant="ghost"
            >
              <PanelLeftOpenIcon className="size-[15px]" strokeWidth={1.75} />
            </Button>
          ) : null}

          {hasConversation && activeSession ? (
            <>
              <span className="truncate text-[13px] font-medium text-foreground">
                {activeSession.title}
              </span>
              <span className="shrink-0 rounded-oreo-control border border-oreo-border-subtle bg-oreo-elevated px-2 py-0.5 font-mono text-[11px] text-oreo-tertiary">
                {activeWorkspace?.name ?? "ACP"}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            aria-label={inspectorOpen ? "收起右侧扩展栏" : "打开右侧扩展工作台"}
            className={cn(
              "h-7 gap-1.5 rounded-[7px] px-2 text-xs text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground",
              inspectorOpen && "bg-oreo-subtle text-foreground",
            )}
            onClick={onToggleInspector}
            size="sm"
            title="切换右侧扩展工作台"
            type="button"
            variant="ghost"
          >
            <PanelRightIcon className="size-[15px]" strokeWidth={1.75} />
            {diffCount > 0 || totalPendingPermissions > 0 ? (
              <span className="tabular-nums font-mono text-[11px]">
                {diffCount > 0 ? diffCount : totalPendingPermissions}
              </span>
            ) : null}
          </Button>
        </div>
      </header>

      {/* Host Banner Error */}
      {bannerError ? (
        <div
          className="flex items-center justify-between gap-3 bg-status-error-subtle px-5 py-2 text-xs text-status-error"
          role="alert"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircleIcon className="size-4 shrink-0" />
            <span className="break-words">{bannerError}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              className="h-6 bg-oreo-surface text-xs text-foreground"
              onClick={onOpenDoctor}
              size="xs"
              type="button"
              variant="outline"
            >
              检查环境
            </Button>
            <Button
              aria-label="关闭错误提示"
              className="size-6 text-status-error hover:bg-status-error/10"
              onClick={onDismissError}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main Content Area: Empty Focus Hero OR Live Streaming Conversation */}
      {!activeSession || !hasConversation ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-8">
          <div className="flex flex-col items-center gap-4">
            {/* Figma: Prompt Glyph (46x46 rounded-14px border-default) */}
            <div className="flex size-[46px] items-center justify-center rounded-[14px] border-[1.2px] border-oreo-border bg-oreo-base text-foreground shadow-oreo-default">
              <TerminalIcon className="size-[22px]" strokeWidth={1.75} />
            </div>

            <h1 className="m-0 text-[24px] leading-8 font-medium tracking-[-0.015em] text-foreground">
              我们要构建什么？
            </h1>

            {!activeWorkspace ? (
              <div className="mt-1 flex items-center gap-2">
                <Button
                  onClick={onPickWorkspace}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <FolderPlusIcon className="size-3.5" />
                  <span>打开项目文件夹…</span>
                </Button>
              </div>
            ) : (
              <p className="m-0 text-xs text-oreo-tertiary">
                已关联工作区{" "}
                <span className="font-mono text-oreo-secondary">
                  {activeWorkspace.name}
                </span>
                ，发送任意开发任务即可启动 ACP 流式会话
              </p>
            )}
          </div>
        </div>
      ) : (
        <MessageStream
          key={activeSession.id}
          entries={activeSession.timeline}
          running={activeSession.runningTurn}
          terminals={activeSession.terminals}
          permissions={activeSession.pendingPermissions}
          onApprove={onResolvePermission}
          onAnswer={onAnswerQuestion}
          onNotice={handleNoticeAction}
          onOpenTerminal={onOpenTerminalInInspector}
          onJumpToDiff={onJumpToDiff}
          onQuote={(text) =>
            composer.append(
              text
                .split("\n")
                .map((line) => "> " + line)
                .join("\n") + "\n\n",
            )
          }
          onReuse={composer.append}
          stopped={activeSession.stopReason === "cancelled"}
        />
      )}

      <div className="@container shrink-0 pt-2 pb-5">
        <PromptComposer
          key={composer.id}
          draft={composer.draft}
          onDraft={(draft) => composer.patch({ draft })}
          queue={composer.queue}
          resumeQueue={() => {
            if (composer.queue[0])
              void composer.submit(composer.queue[0], true);
          }}
          updateQueue={(queue) => composer.patch({ queue })}
          notice={
            composer.error || composer.recovery ? (
              <div
                role="alert"
                className="flex justify-between gap-2 rounded-xl bg-status-warning-subtle p-2 text-xs"
              >
                {composer.error ?? "有一条发送结果待核实的草稿"}
                {composer.recovery && (
                  <button
                    onClick={() =>
                      composer.patch({
                        draft: composer.recovery,
                        recovery:
                          composer.draft.text || composer.draft.files.length
                            ? composer.draft
                            : undefined,
                      })
                    }
                  >
                    切换草稿
                  </button>
                )}
                <button
                  onClick={() =>
                    composer.patch({ error: undefined, recovery: undefined })
                  }
                >
                  关闭
                </button>
              </div>
            ) : null
          }
          references={composer.context?.files}
          workspace={
            !hasConversation
              ? {
                  project: activeWorkspace,
                  projects,
                  selectProject: onProject,
                  context: composer.context,
                  selectBranch: composer.selectBranch,
                }
              : undefined
          }
          stopping={composer.stopping}
          onCancel={composer.stop}
          onSend={(d) => void composer.submit(d)}
          agents={agents}
          availableCommands={activeSession?.availableCommands}
          contextUsage={activeSession?.contextUsage}
          currentModeId={activeSession?.modes?.currentModeId}
          currentModelId={activeSession?.models?.currentModelId}
          disabled={
            !canSendInStage ||
            composer.switching ||
            (!activeSession?.runningTurn && composer.pending)
          }
          modes={activeSession?.modes?.availableModes}
          models={activeSession?.models?.availableModels}
          onSelectMode={onChangeMode}
          onSelectModel={onChangeModel}
          onSelectProvider={(prov) => {
            onSelectProvider(prov);
            if (activeWorkspace && activeSession) {
              onNewSession(prov);
            }
          }}
          onSelectThinkingEffort={onSelectThinkingEffort}
          placeholder={!canSendInStage ? "请先打开本地项目文件夹…" : undefined}
          planEntries={
            hasConversation ? (activeSession?.planEntries ?? []) : []
          }
          provider={effectiveProvider}
          quickSuggestions={
            activeWorkspace && !hasConversation ? PROJECT_SUGGESTIONS : []
          }
          running={Boolean(activeSession?.runningTurn)}
          thinkingEffort={effectiveEffort}
        />
      </div>
    </main>
  );
}
