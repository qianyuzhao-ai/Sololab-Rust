import logo from "../../src-tauri/icons/cat.png";
import { startVoice, supportsVoice } from "../bridge/voice";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { mentionOptions } from "./notes/model";
import type { NotesStore } from "./notes/store";
import { isTauriRuntime, readMessageImage, readMessageVideo } from "../bridge/tauriBridge";
import {
  pickDesktopAttachments,
  readDesktopAttachments,
} from "../bridge/attachments";
import { ProjectSummary } from "./ProjectSummary";
import { useComposer } from "./useComposer";
import {
  AlertCircleIcon,
  FolderIcon,
  ChevronRightIcon,
  GitBranchIcon,
  ListTreeIcon,
  LockKeyholeIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  TextCursorInputIcon,
  XIcon,
} from "lucide-react";
import {
  AgyTaskDock,
  binding,
  Button,
  extractLatestTurnPlan,
  formatKeys,
  getKeys,
  PromptComposer,
  type PromptReferenceAction,
  MessageStream,
  cn,
  conversationColumn,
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
  NoteReference,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

import type { ChatOptions } from "../stores/useChatOptions";

export interface SessionStageProps {
  notes: NotesStore;
  onOpenNote: (id: string) => void;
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
    notes?: NoteReference[],
  ) => Promise<boolean>;
  onCancelTurn: (sessionId?: string) => Promise<void>;
  onChangeMode: (modeId: string) => void;
  onChangeModel: (modelId: string, modeId?: string) => void;
  onChangeSpeed: (speed: string) => void;
  onResolvePermission: (approvalId: string, optionId: string | null) => Promise<void>;
  onAnswerQuestion: (
    elicitationId: string,
    response: ElicitationResult,
  ) => Promise<void>;
  onDismissNotice: (noticeId: string) => void;
  onRollbackChange: (sessionId: string, changeId: string) => Promise<void>;
  onOpenUrl: (url: string) => void;
  onOpenGit?: (filePath?: string) => void;
  onToggleInspector: () => void;
  browserReferences?: PromptReferenceAction[];
  composerInsert?: {
    seq: number;
    text?: string;
    attachments?: PromptAttachment[];
  } | null;
}

// Only offer adapter commands known before a new session publishes its ACP list.
const draftCommands = {
  codex: ["skills", "plan", "review"].map(name => ({ name })),
  pi: [{ name: "autocompact", inputHint: "on|off|toggle" }],
};

export function SessionStage({
  notes,
  onOpenNote,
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
  onRollbackChange,
  onOpenUrl,
  onOpenGit,
  onToggleInspector,
  composerInsert,
  browserReferences,
}: SessionStageProps) {
  const summaryTrigger = useRef<HTMLButtonElement>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const closeSummary = useCallback(() => setSummaryOpen(false), []);
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const sessionId = activeSession?.id ?? "";
  const loadVideo = useCallback(
    (path: string) => readMessageVideo(path, sessionId),
    [sessionId],
  );
  const loadImage = useCallback(
    (path: string) => readMessageImage(path, sessionId),
    [sessionId],
  );
  const library = useSyncExternalStore(notes.subscribe, notes.index);
  const currentNote = useSyncExternalStore(notes.subscribe, () => notes.snapshot().current?.id);
  const noteOptions = useMemo(() => mentionOptions(library?.pages ?? [], currentNote), [library, currentNote]);
  const composer = useComposer(
    activeSession,
    sessions,
    activeWorkspace,
    async (d, onTarget, targetSessionId) =>
      onSendPrompt(d.text, d.files, onTarget, targetSessionId,
        d.noteIds?.length ? await notes.references(d.noteIds) : undefined),
    onCancelTurn,
  );

  const composerRef = useRef(composer);
  composerRef.current = composer;

  const lastInsertSeq = useRef(0);
  useEffect(() => {
    if (!composerInsert || composerInsert.seq === lastInsertSeq.current) return;
    lastInsertSeq.current = composerInsert.seq;
    composerRef.current.insert(composerInsert);
  }, [composerInsert]);

  const handleComposerDraft = useCallback(
    (draft: typeof composer.draft) => composerRef.current.patch({ draft }),
    [],
  );
  const handleResumeQueue = useCallback(() => {
    const first = composerRef.current.queue[0];
    if (first) void composerRef.current.submit(first, true);
  }, []);
  const handleUpdateQueue = useCallback(
    (queue: typeof composer.queue) => composerRef.current.patch({ queue }),
    [],
  );
  const handleQueryNotes = useCallback(() => {
    void notes.ensureIndex().catch(console.error);
  }, [notes]);
  const handleComposerCancel = useCallback(() => {
    void composerRef.current.stop();
  }, []);
  const handleComposerSend = useCallback((d: typeof composer.draft) => {
    void composerRef.current.submit(d);
  }, []);
  const handleComposerInterrupt = useCallback(
    (d: typeof composer.draft, opts?: { fromQueue?: boolean }) => {
      void composerRef.current.interrupt(d, opts);
    },
    [],
  );
  const handleCancelInterrupt = useCallback(() => {
    composerRef.current.cancelInterrupt();
  }, []);

  const effectiveProvider = activeSession?.provider ?? options.provider;
  const availableCommands = useMemo(() => {
    if (activeSession) return activeSession.availableCommands;
    const source = activeWorkspace && Object.values(sessions).find(session =>
      session.live && session.cwd === activeWorkspace.rootPath &&
      providerKey(session.provider) === providerKey(effectiveProvider) &&
      session.availableCommands.length > 0,
    );
    if (source) return source.availableCommands;
    return effectiveProvider === "codex" || effectiveProvider === "pi"
      ? draftCommands[effectiveProvider] : [];
  }, [activeSession, activeWorkspace, sessions, effectiveProvider]);
  const effectiveEffort =
    activeSession?.thinkingEffort ?? defaultThinkingEffort;

  const PanelRightIcon = inspectorOpen ? PanelRightCloseIcon : PanelRightOpenIcon;
  const hasConversation = Boolean(
    activeSession && (
      activeSession.timeline.length ||
      activeSession.pendingPermissions.length ||
      activeSession.fileChanges.length ||
      Object.keys(activeSession.terminals).length
    ),
  );
  const handleNoticeAction = useCallback(
    (notice: StreamNoticeInfo) => {
      if (notice.actionKind === "doctor") {
        onOpenDoctor();
      } else {
        onDismissNotice(notice.id);
      }
    },
    [onOpenDoctor, onDismissNotice],
  );
  const composerAppendRef = useRef(composer.append);
  composerAppendRef.current = composer.append;
  const handleQuote = useCallback((text: string) => {
    composerAppendRef.current(
      text
        .split("\n")
        .map((line) => "> " + line)
        .join("\n") + "\n\n",
    );
  }, []);
  const handleResend = useCallback(
    async (text: string, files: PromptAttachment[], ids?: string[]) => {
      if (!sessionId) return false;
      return onSendPrompt(
        text,
        files,
        () => {},
        sessionId,
        ids?.length ? await notes.references(ids) : undefined,
      );
    },
    [onSendPrompt, sessionId, notes],
  );

  const draft = !activeSession;
  const catalog = draft ? options.catalog : undefined;
  const composerWorkspace = useMemo(
    () =>
      draft
        ? {
            project: activeWorkspace,
            projects,
            selectProject: onProject,
            context: composer.context,
            selectBranch: composer.selectBranch,
            locked: !!composer.pending || composer.switching,
          }
        : undefined,
    [
      draft,
      activeWorkspace,
      projects,
      onProject,
      composer.context,
      composer.selectBranch,
      composer.pending,
      composer.switching,
    ],
  );
  const optionsLoad = options.load;
  const optionsModelId = options.modelId;
  const handleLoadOptions = useMemo(
    () =>
      draft
        ? () =>
            void optionsLoad(
              effectiveProvider,
              false,
              effectiveProvider === "pi" ? optionsModelId : undefined,
            )
        : undefined,
    [draft, optionsLoad, effectiveProvider, optionsModelId],
  );
  const isLiveSession = Boolean(activeSession?.live);
  const composerNotice = useMemo(() => {
    if (composer.pending && !isLiveSession) {
      return (
        <p role="status" className="px-2 text-caption text-content-secondary">
          正在连接 CLI…
        </p>
      );
    }
    if (composer.error || composer.recovery) {
      return (
        <div
          role="alert"
          className="flex justify-between gap-2 rounded-panel bg-status-warning-subtle p-2 text-caption"
        >
          {composer.error ?? "有一条发送结果待核实的草稿"}
          {composer.recovery && (
            <Button
              size="xs"
              variant="link"
              onClick={() => {
                const c = composerRef.current;
                c.patch({
                  draft: c.recovery,
                  recovery:
                    c.draft.text || c.draft.files.length ? c.draft : undefined,
                });
              }}
            >
              切换草稿
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            onClick={() =>
              composerRef.current.patch({ error: undefined, recovery: undefined })
            }
          >
            关闭
          </Button>
        </div>
      );
    }
    return null;
  }, [composer.pending, composer.error, composer.recovery, isLiveSession]);

  const latestAgyPlan = useMemo(
    () =>
      activeSession?.provider === "agy"
        ? extractLatestTurnPlan(activeSession.timeline)
        : null,
    [activeSession?.provider, activeSession?.timeline],
  );

  return (
    <main className="sl-session-stage flex min-h-0 min-w-95 flex-1 flex-col bg-surface-base">
      <header
        className="sl-chat-titlebar flex h-14 shrink-0 items-center justify-between gap-3 overflow-x-clip pr-6 pb-3"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-2">
          {activeWorkspace && (
            <>
              <FolderIcon className="size-3.75 shrink-0 text-content-secondary" />
              <span className="max-w-44 truncate text-ui text-content-secondary">
                {activeWorkspace.name}
              </span>
              <ChevronRightIcon className="size-3.25 shrink-0 text-content-tertiary" />
            </>
          )}
          {activeSession?.acpSessionId ? (
            <Button
              variant="ghost"
              title="重命名聊天"
              aria-label={`重命名聊天：${activeSession.title}`}
              className="-ml-2 min-w-0 shrink"
              onClick={() => onRenameSession(activeSession)}
            >
              <span className="truncate text-content-primary">{activeSession.title}</span>
              <TextCursorInputIcon
                aria-hidden="true"
                className="size-icon-sm text-content-tertiary"
              />
            </Button>
          ) : (
            <span className="truncate text-ui font-medium">{activeSession?.title ?? "新聊天"}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {activeWorkspace && onOpenGit && (
            <Button
              aria-label="打开右侧 Git 面板"
              onClick={() => onOpenGit()}
              size="sm"
              title="打开 Git 面板"
              type="button"
              variant="ghost"
            >
              <GitBranchIcon className="size-3.75" strokeWidth={1.75} />
            </Button>
          )}
          {activeWorkspace && (
            <Button
              ref={summaryTrigger}
              aria-label="项目摘要"
              aria-expanded={summaryOpen}
              aria-controls={summaryOpen ? "project-summary" : undefined}
              aria-pressed={summaryOpen}
              onClick={() => setSummaryOpen((open) => !open)}
              size="sm"
              title="项目摘要"
              variant="ghost"
            >
              <ListTreeIcon className="size-icon-md" strokeWidth={1.75} />
            </Button>
          )}
          <Button
            aria-label={inspectorOpen ? "收起右侧扩展栏" : "打开右侧扩展工作台"}
            aria-pressed={inspectorOpen}
            onClick={onToggleInspector}
            size="sm"
            title={`切换右侧扩展工作台 (${formatKeys(binding("toggleInspector", shortcutKeys))})`}
            type="button"
            variant="ghost"
          >
            <PanelRightIcon className="size-3.75" strokeWidth={1.75} />
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {activeWorkspace && summaryOpen && (
          <ProjectSummary
            key={activeWorkspace.id}
            workspace={activeWorkspace}
            branch={composer.context?.branch}
            trigger={summaryTrigger}
            onClose={closeSummary}
            onPreview={onOpenUrl}
          />
        )}
        <div className="sl-stage-body flex min-w-0 flex-1 flex-col">
          {/* Host Banner Error */}
          {bannerError ? (
            <div
              className="flex items-center justify-between gap-3 bg-status-error-subtle px-5 py-2 text-caption text-status-error"
              role="alert"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircleIcon className="size-4 shrink-0" />
                <span className="break-words">{bannerError}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  onClick={onOpenDoctor}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  检查环境
                </Button>
                <Button
                  aria-label="关闭错误提示"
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

          {!activeSession || !hasConversation ? (
            <div className="sl-chat-welcome flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-6 text-center">
              <img src={logo} alt="" draggable={false} className="size-16 shrink-0" />
              <div>
                <h1 className="m-0 text-display text-content-primary">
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
                    <p className="mt-2 text-body text-content-secondary">
                      点击侧栏中的会话重试。
                    </p>
                  )}
              </div>
            </div>
          ) : (
            <MessageStream
              key={activeSession.id}
              entries={activeSession.timeline}
              provider={activeSession.provider}
              openKey={sessionOpenCount}
              loadVideo={isTauriRuntime() ? loadVideo : undefined}
              loadImage={isTauriRuntime() ? loadImage : undefined}
              running={activeSession.runningTurn}
              terminals={activeSession.terminals}
              permissions={activeSession.pendingPermissions}
              onApprove={activeSession.live && !activeSession.readOnly ? onResolvePermission : undefined}
              onAnswer={activeSession.live && !activeSession.readOnly ? onAnswerQuestion : undefined}
              onNotice={handleNoticeAction}
              fileChanges={activeSession.fileChanges}
              onRollback={activeSession.live && !activeSession.readOnly ? onRollbackChange : undefined}
              onOpenUrl={onOpenUrl}
              onOpenFileDiff={onOpenGit}
              onQuote={activeSession.readOnly ? undefined : handleQuote}
              onOpenNote={onOpenNote}
              onResend={activeSession.readOnly ? undefined : handleResend}
              stopped={activeSession.stopReason === "cancelled"}
            />
          )}

          <div className="@container shrink-0 overflow-x-clip pt-3 pb-4">
            {latestAgyPlan && activeSession && (
              <AgyTaskDock
                key={`agy-task-dock:${activeSession.id}`}
                planId={latestAgyPlan.id}
                entries={latestAgyPlan.entries}
                running={activeSession.runningTurn}
                stopped={activeSession.stopReason === "cancelled"}
              />
            )}
            {activeSession?.readOnly ? (
              <div className={cn(
                conversationColumn,
                "flex items-center gap-3 rounded-composer border border-line px-5 py-4 text-ui text-content-primary",
              )}>
                <div role="status" className="flex min-w-0 flex-auto items-center gap-3">
                  <LockKeyholeIcon aria-hidden="true" className="size-icon-lg shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">已在另一个应用中打开</p>
                    <p className="text-content-secondary">请先在那边关闭会话，才能在这里继续。</p>
                  </div>
                </div>
                <div className="ml-auto shrink-0 border-l border-line pl-3">
                  <Button
                    variant="ghost"
                    disabled={activeSession.starting}
                    onClick={() => onRetrySession(activeSession.id)}
                  >
                    {activeSession.starting ? "正在重试…" : "重试"}
                  </Button>
                </div>
              </div>
            ) : (
              <PromptComposer
                dictate={supportsVoice ? startVoice : undefined}
                pickAttachments={isTauriRuntime() ? pickDesktopAttachments : undefined}
                readAttachments={isTauriRuntime() ? readDesktopAttachments : undefined}
                key={composer.id}
                draft={composer.draft}
                onDraft={handleComposerDraft}
                queue={composer.queue}
                resumeQueue={handleResumeQueue}
                updateQueue={handleUpdateQueue}
                notice={composerNotice}
                referenceActions={browserReferences}
                notes={noteOptions}
                onQueryNotes={handleQueryNotes}
                workspace={composerWorkspace}
                stopping={composer.stopping}
                onCancel={handleComposerCancel}
                onSend={handleComposerSend}
                runningSubmitMode={runningSubmitMode}
                onInterrupt={handleComposerInterrupt}
                interruptingDraft={composer.interruptingDraft ?? null}
                onCancelInterrupt={handleCancelInterrupt}
                agents={agents}
                availableCommands={availableCommands}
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
                onLoadOptions={handleLoadOptions}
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
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
