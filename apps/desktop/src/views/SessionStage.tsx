import { startVoice, supportsVoice } from "../bridge/voice";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { isTauriRuntime, readMessageImage } from "../bridge/tauriBridge";
import { useComposer } from "./useComposer";
import {
  AlertCircleIcon,
  FolderIcon,
  ChevronRightIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  TextCursorInputIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import {
  binding,
  Button,
  formatKeys,
  getKeys,
  PromptComposer,
  MessageStream,
  cn,
  providerKey,
  subscribeKeys,
  type RunningSubmitMode,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  AgentProviderId,
  ElicitationResult,
  StreamNoticeInfo,
  ThinkingEffortLevel,
  WorkspaceProject,
  PromptAttachment,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

import type { ChatOptions } from "../stores/useChatOptions";

export interface SessionStageProps {
  loading: boolean;
  agents: AgentHealthStatus[];
  activeWorkspace: WorkspaceProject | null;
  activeSession: SessionViewModel | null;
  sessions: Record<string, SessionViewModel>;
  runningSubmitMode: RunningSubmitMode;
  sessionOpenCount: number;
  onRenameSession: (session: SessionViewModel) => void;
  options: ChatOptions;
  defaultThinkingEffort: ThinkingEffortLevel;
  inspectorOpen: boolean;
  totalPendingPermissions: number;
  bannerError: string | null;
  onRetrySession: (id: string) => void;
  onDismissError: () => void;
  onOpenDoctor: () => void;
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  projects: WorkspaceProject[];
  onProject: (id?: string | null) => void;
  onSendPrompt: (
    text: string,
    attachments: PromptAttachment[],
    onTarget: (id: string) => void,
    sessionId?: string,
  ) => Promise<boolean>;
  onCancelTurn: (sessionId?: string) => Promise<void>;
  onChangeMode: (modeId: string) => void;
  onChangeModel: (modelId: string, modeId?: string) => void;
  onChangeSpeed: (speed: string) => void;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onAnswerQuestion: (
    elicitationId: string,
    response: ElicitationResult,
  ) => Promise<void>;
  onDismissNotice: (noticeId: string) => void;
  onJumpToDiff: (filePath: string, changeId?: string | null) => void;
  onOpenTerminalInInspector: (terminalId: string) => void;
  onToggleInspector: () => void;
  composerInsert?: {
    seq: number;
    text?: string;
    attachments?: PromptAttachment[];
  } | null;
}

export function SessionStage({
  loading,
  agents,
  activeWorkspace,
  activeSession,
  sessions,
  runningSubmitMode,
  sessionOpenCount,
  onRenameSession,
  options,
  defaultThinkingEffort,
  inspectorOpen,
  totalPendingPermissions,
  bannerError,
  onDismissError,
  onRetrySession,
  onOpenDoctor,
  onSelectProvider,
  onSelectThinkingEffort,
  onSendPrompt,
  projects,
  onProject,
  onCancelTurn,
  onChangeMode,
  onChangeModel,
  onChangeSpeed,
  onResolvePermission,
  onAnswerQuestion,
  onDismissNotice,
  onJumpToDiff,
  onOpenTerminalInInspector,
  onToggleInspector,
  composerInsert,
}: SessionStageProps) {
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const sessionId = activeSession?.id ?? "";
  const loadImage = useCallback(
    (path: string) => readMessageImage(path, sessionId),
    [sessionId],
  );
  const composer = useComposer(
    activeSession,
    sessions,
    activeWorkspace,
    (d, onTarget, targetSessionId) =>
      onSendPrompt(d.text, d.files, onTarget, targetSessionId),
    onCancelTurn,
  );

  const lastInsertSeq = useRef(0);
  useEffect(() => {
    if (!composerInsert || composerInsert.seq === lastInsertSeq.current) return;
    lastInsertSeq.current = composerInsert.seq;
    composer.insert(composerInsert);
  }, [composer, composerInsert]);

  const effectiveProvider = activeSession?.provider ?? options.provider;
  const effectiveEffort =
    activeSession?.thinkingEffort ?? defaultThinkingEffort;

  const PanelRightIcon = inspectorOpen ? PanelRightCloseIcon : PanelRightOpenIcon;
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

  const draft = !activeSession;
  const catalog = draft ? options.catalog : undefined;
  return (
    <main className="flex min-h-0 min-w-[380px] flex-1 flex-col bg-oreo-base">
      <header
        className="sl-chat-titlebar flex h-14 shrink-0 items-center justify-between gap-3 pr-6 pb-3"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-2">
          {activeWorkspace && (
            <>
              <FolderIcon className="size-[15px] shrink-0 text-oreo-secondary" />
              <span className="max-w-44 truncate text-[13px] text-oreo-secondary">
                {activeWorkspace.name}
              </span>
              <ChevronRightIcon className="size-[13px] shrink-0 text-oreo-tertiary" />
            </>
          )}
          {activeSession?.acpSessionId ? (
            <button
              type="button"
              title="重命名聊天"
              aria-label={`重命名聊天：${activeSession.title}`}
              className="group/title flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-[13px] font-medium"
              onClick={() => onRenameSession(activeSession)}
            >
              <span className="truncate">{activeSession.title}</span>
              <TextCursorInputIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-oreo-secondary opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
              />
            </button>
          ) : (
            <span className="truncate text-[13px] font-medium">{activeSession?.title ?? "新聊天"}</span>
          )}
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
            title={`切换右侧扩展工作台 (${formatKeys(binding("toggleInspector", shortcutKeys))})`}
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

      {activeSession?.readOnly && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 bg-oreo-subtle px-5 py-2 text-xs text-oreo-secondary"
        >
          其他 Codex
          客户端正在使用此会话。当前只读，关闭那里的会话后可继续聊天。
          <Button
            variant="outline"
            size="xs"
            onClick={() => onRetrySession(activeSession.id)}
          >
            重新连接
          </Button>
        </div>
      )}

      {/* Main Content Area: Empty Focus Hero OR Live Streaming Conversation */}
      {!activeSession || !hasConversation ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">
          <div className="flex flex-col items-center gap-4">
            {/* Figma: Prompt Glyph (46x46 rounded-14px border-default) */}
            <div className="flex size-[46px] items-center justify-center rounded-[14px] border-[1.2px] border-oreo-border bg-oreo-base text-foreground shadow-oreo-default">
              <SquareTerminalIcon
                className="size-[22px] text-oreo-secondary"
                strokeWidth={1.75}
              />
            </div>

            <h1 className="m-0 text-[24px] leading-8 font-medium tracking-[-0.015em] text-foreground">
              {activeSession
                ? activeSession.starting
                  ? "正在恢复会话…"
                  : activeSession.live || activeSession.readOnly
                    ? "暂无消息"
                    : "会话未连接"
                : activeWorkspace
                  ? "想在这个项目里做什么？"
                  : "今天想聊些什么？"}
            </h1>
            {activeSession &&
              !activeSession.starting &&
              !activeSession.live &&
              !activeSession.readOnly && (
                <p className="text-sm text-oreo-secondary">
                  点击侧栏中的会话重试。
                </p>
              )}
          </div>
        </div>
      ) : (
        <MessageStream
          key={activeSession.id}
          entries={activeSession.timeline}
          openKey={sessionOpenCount}
          loadImage={isTauriRuntime() ? loadImage : undefined}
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
          onResend={(text, files) => onSendPrompt(text, files, () => {})}
          stopped={activeSession.stopReason === "cancelled"}
        />
      )}

      <div className="@container shrink-0 pt-5 pb-[17px]">
        <PromptComposer
          dictate={supportsVoice ? startVoice : undefined}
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
            composer.pending && !activeSession?.live ? (
              <p role="status" className="px-2 text-xs text-oreo-secondary">
                正在连接 CLI…
              </p>
            ) : composer.error || composer.recovery ? (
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
            draft
              ? {
                  project: activeWorkspace,
                  projects,
                  selectProject: onProject,
                  context: composer.context,
                  selectBranch: composer.selectBranch,
                  locked: !!composer.pending || composer.switching,
                }
              : undefined
          }
          stopping={composer.stopping}
          onCancel={composer.stop}
          onSend={(d) => void composer.submit(d)}
          runningSubmitMode={runningSubmitMode}
          onInterrupt={(d, options) => void composer.interrupt(d, options)}
          interruptingDraft={composer.interruptingDraft ?? null}
          onCancelInterrupt={composer.cancelInterrupt}
          agents={agents}
          availableCommands={activeSession?.availableCommands}
          contextUsage={activeSession?.contextUsage}
          switchingMode={activeSession?.switchingMode}
          currentModeId={
            draft
              ? (options.modeId ?? catalog?.modes?.currentModeId)
              : activeSession.modes?.currentModeId
          }
          currentModelId={
            draft
              ? (options.modelId ?? catalog?.models?.currentModelId)
              : activeSession.models?.currentModelId
          }
          disabled={
            loading ||
            !!activeSession?.switchingMode ||
            !!(activeSession && (!activeSession.live || activeSession.stale)) ||
            composer.switching ||
            (!activeSession?.runningTurn && composer.pending)
          }
          modes={
            draft
              ? catalog?.modes?.availableModes
              : activeSession.modes?.availableModes
          }
          speedOptions={
            draft
              ? catalog?.speed?.availableOptions
              : activeSession.speed?.availableOptions
          }
          currentSpeed={
            draft
              ? (options.speedValue ?? catalog?.speed?.currentValue)
              : activeSession.speed?.currentValue
          }
          models={
            draft ? options.models : activeSession.models?.availableModels
          }
          onLoadOptions={
            draft
              ? () => void options.load(
                  effectiveProvider,
                  false,
                  effectiveProvider === "pi" ? options.modelId : undefined,
                )
              : undefined
          }
          loadingOptions={catalog?.loading}
          optionsError={catalog?.error}
          defaultProvider={options.preferred && providerKey(options.preferred)}
          defaultModel={
            options.defaults.models[providerKey(effectiveProvider)]?.modelId
          }
          onSelectMode={draft ? options.setMode : onChangeMode}
          onSelectModel={draft ? options.selectModel : onChangeModel}
          onSelectSpeed={draft ? options.setSpeed : onChangeSpeed}
          onSelectProvider={onSelectProvider}
          onSelectThinkingEffort={onSelectThinkingEffort}
          provider={effectiveProvider}
          running={Boolean(activeSession?.runningTurn)}
          thinkingEffort={effectiveEffort}
        />
      </div>
    </main>
  );
}
