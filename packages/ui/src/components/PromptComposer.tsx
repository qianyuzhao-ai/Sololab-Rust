import { conversationColumn } from "./conversationLayout";
import {
  memo,
  useState,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  ArrowUp,
  ArrowUpToLine,
  CornerDownLeft,
  Loader2,
  Paperclip,
  Pencil,
  Send,
  Square,
  X,
} from "lucide-react";
import type {
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  ContextUsageSnapshot,
  SessionModelInfo,
  SessionModeInfo,
  SessionSpeedOption,
  ThinkingEffortLevel,
  PromptAttachment,
  NoteSuggestion,
} from "@sololab/shared-types";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { AttachmentBar } from "./prompt/AttachmentBar";
import { ContextUsageRing } from "./ContextUsageRing";
import {
  ModelSelector,
  ModeSelector,
  SpeedSelector,
} from "./prompt/ModelSelector";
import type { Editor } from "@tiptap/core";
import { PromptEditor } from "./prompt/PromptEditor";
import { visiblePrompt } from "./prompt/noteLinks";
import { binding, formatKeys, getKeys, subscribeKeys } from "../shortcuts";
import { type Dictate, VoiceButton, useDictation } from "./prompt/VoiceButton";
import { readAttachment } from "./prompt/attachments";
import {
  PromptWorkspace,
  type WorkspaceControls,
} from "./prompt/PromptWorkspace";

export type PromptDraft = { text: string; files: PromptAttachment[]; noteIds?: string[] };
export type RunningSubmitMode = "queue" | "interrupt";
export interface PromptReferenceAction {
  label: string;
  detail: string;
  select: () => void;
}

export type AttachmentSource = "picker" | "drop" | "paste";

export interface PromptComposerProps {
  referenceActions?: PromptReferenceAction[];
  dictate?: Dictate;
  pickAttachments?: (
    maxCount: number,
  ) => Promise<{ attachments: PromptAttachment[]; issues?: string[] } | null>;
  readAttachments?: (
    files: File[],
    source: AttachmentSource,
  ) => Promise<PromiseSettledResult<PromptAttachment>[]>;
  disabled?: boolean;
  running?: boolean;
  placeholder?: string;
  agents: AgentHealthStatus[];
  provider: AgentProviderId;
  models?: SessionModelInfo[];
  defaultProvider?: string;
  defaultModel?: string;
  onLoadOptions?: () => void;
  loadingOptions?: boolean;
  optionsError?: string;
  currentModelId?: string | null;
  thinkingEffort: ThinkingEffortLevel;
  modes?: SessionModeInfo[];
  currentModeId?: string | null;
  switchingMode?: boolean;
  speedOptions?: SessionSpeedOption[];
  currentSpeed?: string | null;
  availableCommands?: AvailableCommandInfo[];
  contextUsage?: ContextUsageSnapshot | null;
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectModel: (modelId: string, modeId?: string) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  onSelectMode: (modeId: string) => void;
  onSelectSpeed?: (speed: string) => void;
  workspace?: WorkspaceControls;
  notes?: NoteSuggestion[];
  onQueryNotes?: () => void;
  draft: PromptDraft;
  onDraft: (draft: PromptDraft) => void;
  onSend: (draft: PromptDraft) => void;
  runningSubmitMode?: RunningSubmitMode;
  onInterrupt?: (draft: PromptDraft, options?: { fromQueue?: boolean }) => void;
  interruptingDraft?: PromptDraft | null;
  onCancelInterrupt?: () => void;
  queue?: PromptDraft[];
  resumeQueue?: () => void;
  updateQueue?: (queue: PromptDraft[]) => void;
  notice?: ReactNode;
  stopping?: boolean;
  onCancel: () => void;
}

export const PromptComposer = memo(function PromptComposer(props: PromptComposerProps) {
  const {
    draft,
    onDraft,
    onSend,
    running = false,
    runningSubmitMode = "queue",
    onInterrupt,
    interruptingDraft,
    onCancelInterrupt,
    disabled,
    contextUsage,
    workspace,
    queue = [],
    updateQueue,
  } = props;
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const { text, files } = draft;
  const composerRef = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [drag, dragging] = useState(false);
  const [busy, loading] = useState(false);
  const [error, report] = useState("");
  const latest = useRef(draft);
  latest.current = draft;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const voice = useDictation(insert, report, props.dictate);
  const hasPrompt = text.trim().length > 0;
  const canSend = !busy && !disabled && hasPrompt && voice.phase === "idle";
  const canQueue = canSend && !!updateQueue;
  const canInterrupt = canSend && !!onInterrupt && !interruptingDraft;
  const sendCombo = binding("send", shortcutKeys);
  const alternateCombo = binding("sendAlternate", shortcutKeys);

  function enqueue(item: PromptDraft) {
    if (!updateQueue) return;
    updateQueue([...queue, item]);
    onDraft({ text: "", files: [] });
    report("");
  }

  function interruptSend(item: PromptDraft) {
    if (!onInterrupt || interruptingDraft) return;
    onInterrupt(item);
    report("");
  }

  function submit() {
    if (!canSend) return;
    if (!running) {
      onSend(draft);
      report("");
      return;
    }
    if (runningSubmitMode === "interrupt") {
      if (canInterrupt) interruptSend(draft);
      else if (canQueue) enqueue(draft);
    } else if (canQueue) {
      enqueue(draft);
    } else if (canInterrupt) {
      interruptSend(draft);
    }
  }

  function submitAlternate() {
    if (!canSend) return;
    if (!running) {
      onSend(draft);
      report("");
      return;
    }
    if (runningSubmitMode === "interrupt") {
      if (canQueue) enqueue(draft);
    } else if (canInterrupt) {
      interruptSend(draft);
    }
  }
  const MAX_ATTACHMENTS = 8;

  function mergeAttachments(
    incoming: PromptAttachment[],
    initialIssues: string[] = [],
  ) {
    const next = [...latest.current.files];
    const issues = [...initialIssues];
    for (const attachment of incoming) {
      if (next.length >= MAX_ATTACHMENTS) {
        issues.push(`每条消息最多 ${MAX_ATTACHMENTS} 个附件`);
        break;
      }
      if (next.some((f) => f.name === attachment.name)) {
        issues.push("已有同名附件 " + attachment.name);
        continue;
      }
      next.push(attachment);
    }
    onDraft({ ...latest.current, files: next });
    report(issues.join(" · "));
  }

  async function pickFromHost() {
    if (!props.pickAttachments || busy) return;
    const remaining = MAX_ATTACHMENTS - latest.current.files.length;
    if (remaining <= 0) {
      report(`每条消息最多 ${MAX_ATTACHMENTS} 个附件`);
      return;
    }
    loading(true);
    report("");
    try {
      const picked = await props.pickAttachments(remaining);
      if (!mounted.current || !picked) return;
      mergeAttachments(picked.attachments, picked.issues ?? []);
    } catch (err) {
      if (mounted.current) report(String(err));
    } finally {
      if (mounted.current) loading(false);
    }
  }

  async function attach(batch: File[], source: AttachmentSource = "picker") {
    if (!batch.length || busy) return;
    if (latest.current.files.length + batch.length > MAX_ATTACHMENTS) {
      report(`每条消息最多 ${MAX_ATTACHMENTS} 个附件`);
      return;
    }
    loading(true);
    report("");
    const results = props.readAttachments
      ? await props.readAttachments(batch, source)
      : await Promise.allSettled(batch.map((file) => readAttachment(file)));
    if (!mounted.current) return;
    const accepted: PromptAttachment[] = [];
    const issues: string[] = [];
    for (const result of results) {
      if (result.status === "rejected") {
        issues.push(String(result.reason));
        continue;
      }
      accepted.push(result.value);
    }
    mergeAttachments(accepted, issues);
    loading(false);
  }
  function setText(value: string, noteIds?: string[]) {
    onDraft({ ...draft, text: value, noteIds });
  }
  function insert(value: string) {
    return editor.current
      ?.chain()
      .focus()
      .insertContent({ type: "text", text: value })
      .run();
  }
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const onInsert = (event: Event) => {
      const value = (event as CustomEvent<string>).detail;
      if (typeof value === "string" && value && editor.current?.isEditable && insert(value)) {
        event.preventDefault();
      }
    };
    el.addEventListener("sololab:dictate-insert", onInsert);
    return () => el.removeEventListener("sololab:dictate-insert", onInsert);
  }, []);
  return (
    <div
      ref={composerRef}
      data-message-search-scope=""
      data-prompt-composer=""
      className={`${conversationColumn} @container flex flex-col gap-2`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          dragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          dragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragging(false);
        void attach(Array.from(e.dataTransfer.files), "drop");
      }}
    >
      {props.notice}
      {interruptingDraft && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-panel border border-line-subtle bg-surface-panel px-3 py-2 text-caption"
        >
          <Loader2
            className="size-3.5 shrink-0 animate-spin text-content-secondary"
            aria-hidden="true"
          />
          <span className="shrink-0 text-content-secondary">正在打断并发送</span>
          <span className="min-w-0 flex-1 truncate text-content-primary">
            {visiblePrompt(interruptingDraft.text) || interruptingDraft.files[0]?.name}
          </span>
          {onCancelInterrupt && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="取消打断发送"
              title="取消打断发送"
              onClick={onCancelInterrupt}
            >
              <X size={14} />
            </Button>
          )}
        </div>
      )}
      {queue.length > 0 && updateQueue && (
        <div className="max-h-32 overflow-auto rounded-panel bg-surface-panel p-2 text-caption">
          <div className="flex items-center px-1 py-1 text-content-secondary">
            {running ? "排队中" : "队列已暂停"} · {queue.length}
            {!running && props.resumeQueue && (
              <Button
                variant="link"
                size="xs"
                className="ml-auto"
                disabled={disabled}
                onClick={props.resumeQueue}
              >
                继续执行
              </Button>
            )}
          </div>
          {queue.map((item, i) => (
            <div
              key={i}
              className="flex items-center gap-1 p-1"
            >
              <span className="min-w-0 flex-1 truncate">
                {visiblePrompt(item.text) || item.files[0]?.name}
              </span>
              {running && onInterrupt && !interruptingDraft && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="打断当前回复并立即发送"
                  title="打断当前回复并立即发送"
                  onClick={() => onInterrupt(item, { fromQueue: true })}
                >
                  <Send size={13} />
                </Button>
              )}
              {i > 0 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="移至队首"
                  onClick={() =>
                    updateQueue([item, ...queue.filter((x) => x !== item)])
                  }
                >
                  <ArrowUpToLine size={14} />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="编辑排队消息"
                disabled={!!text || !!files.length || busy}
                onClick={() => {
                  onDraft(item);
                  updateQueue(queue.filter((x) => x !== item));
                }}
              >
                <Pencil size={14} />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="删除排队消息"
                onClick={() => updateQueue(queue.filter((x) => x !== item))}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}
      {running && canSend && (updateQueue || onInterrupt) && (
        <div className="flex items-center justify-end gap-1.5">
          {runningSubmitMode === "interrupt" ? (
            <>
              {updateQueue && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  title={`加入队列 (${formatKeys(alternateCombo)})`}
                  onClick={() => enqueue(draft)}
                >
                  加入队列 {renderKeyHint(alternateCombo, true)}
                </Button>
              )}
              {onInterrupt && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  disabled={!!interruptingDraft}
                  title={
                    interruptingDraft
                      ? "正在等待当前回复停止"
                      : `引导打断 (${formatKeys(sendCombo)})`
                  }
                  onClick={() => interruptSend(draft)}
                >
                  引导打断 {renderKeyHint(sendCombo)}
                </Button>
              )}
            </>
          ) : (
            <>
              {onInterrupt && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!!interruptingDraft}
                  title={
                    interruptingDraft
                      ? "正在等待当前回复停止"
                      : `引导打断 (${formatKeys(alternateCombo)})`
                  }
                  onClick={() => interruptSend(draft)}
                >
                  引导打断 {renderKeyHint(alternateCombo, true)}
                </Button>
              )}
              {updateQueue && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  title={`加入队列 (${formatKeys(sendCombo)})`}
                  onClick={() => enqueue(draft)}
                >
                  加入队列 {renderKeyHint(sendCombo)}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-group border border-status-error/20 bg-status-error-subtle px-3 py-2 text-caption text-content-primary"
        >
          <AlertCircle className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
          <span className="min-w-0 flex-1">{error}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="关闭提示"
            onClick={() => report("")}
          >
            <X size={14} />
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <form
          className="relative flex w-full flex-col gap-2 rounded-composer border border-line bg-surface-raised p-2 shadow-panel transition-colors focus-within:border-focus focus-within:ring-2 focus-within:ring-focus/15"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {drag && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-composer border border-dashed border-focus bg-selected text-selected-content text-body">
              <Paperclip size={18} />
              松开以添加到当前对话
            </div>
          )}
          {(busy || files.length > 0) && (
            <AttachmentBar
              files={files}
              busy={busy}
              remove={(file) =>
                onDraft({ ...draft, files: files.filter((f) => f !== file) })
              }
            />
          )}
          <div
            className="flex min-h-13 cursor-text items-start gap-1 pt-2 pr-2.5"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                editor.current?.view.focus();
                editor.current?.commands.focus();
              }
            }}
          >
            <Input
              ref={picker}
              type="file"
              hidden
              multiple
              onChange={(e) => {
                void attach(Array.from(e.currentTarget.files ?? []), "picker");
                e.currentTarget.value = "";
              }}
            />
            <PromptEditor
              editor={editor}
              text={text}
              setText={setText}
              commands={props.availableCommands ?? []}
              referenceActions={props.referenceActions}
              notes={props.notes}
              noteIds={draft.noteIds}
              onQueryNotes={props.onQueryNotes}
              submit={submit}
              submitAlternate={submitAlternate}
              attach={(batch) => void attach(batch, "paste")}
              placeholder={
                props.placeholder ??
                (running
                  ? runningSubmitMode === "interrupt"
                    ? "输入内容，回车引导打断…"
                    : "输入内容，回车加入队列…"
                  : "描述任务或提出问题")
              }
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex min-w-0 flex-1 items-center gap-0.5">
              <Button
                size="icon"
                variant="ghost"
                aria-label="添加附件"
                title="添加附件"
                disabled={busy}
                onClick={() => {
                  if (props.pickAttachments) {
                    void pickFromHost();
                  } else {
                    picker.current?.click();
                  }
                }}
              >
                <Paperclip aria-hidden="true" />
              </Button>
              <span className="mx-1 h-4 w-px shrink-0 bg-line-subtle" aria-hidden="true" />
              <ModelSelector {...props} />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <VoiceButton {...voice} />
              {running ? (
                <Button
                  aria-label="停止任务"
                  size="icon"
                  type="button"
                  key="stop"
                  disabled={props.stopping}
                  onClick={props.onCancel}
                >
                  <Square className="size-3" fill="currentColor" aria-hidden="true" />
                </Button>
              ) : voice.phase === "idle" ? (
                <Button
                  aria-label="发送消息"
                  type="submit"
                  size="icon"
                  key="send"
                  disabled={!canSend}
                >
                  <ArrowUp aria-hidden="true" strokeWidth={2.25} />
                </Button>
              ) : null}
            </div>
          </div>
        </form>
        <div className="flex min-h-control-sm flex-wrap items-center gap-1 px-1">
          {workspace && <PromptWorkspace {...workspace} />}
          {props.provider !== "pi" && <ModeSelector {...props} />}
          <SpeedSelector {...props} />
          {voice.phase !== "idle" ? (
            <span className="ml-auto text-caption font-normal text-content-tertiary">
              {voice.phase === "transcribing"
                ? `${formatKeys(binding("cancelVoice", shortcutKeys))} 取消转写`
                : `${formatKeys(binding("dictate", shortcutKeys))} 完成录音 · ${formatKeys(binding("cancelVoice", shortcutKeys))} 取消`}
            </span>
          ) : (
            <ContextUsageRing usage={contextUsage} />
          )}
        </div>
      </div>
    </div>
  );
});

function renderKeyHint(combo: string, muted = false) {
  if (combo === "Enter") {
    return <CornerDownLeft aria-hidden="true" />;
  }
  if (combo === "Mod+Enter") {
    const isMac =
      typeof navigator !== "undefined" &&
      /mac/i.test(navigator.platform || navigator.userAgent);
    return (
      <span
        aria-hidden="true"
        className={
          muted
            ? "inline-flex items-center gap-0.5 text-meta text-content-secondary"
            : "inline-flex items-center gap-0.5 text-meta opacity-85"
        }
      >
        {isMac ? "⌘" : "⌃"}
        <CornerDownLeft className="size-3" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={muted ? "text-meta text-content-secondary" : "text-meta opacity-85"}
    >
      {formatKeys(combo)}
    </span>
  );
}
