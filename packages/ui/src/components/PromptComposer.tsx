import { conversationColumn } from "./conversationLayout";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpToLine,
  CornerDownLeft,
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
  PlanEntry,
  SessionModelInfo,
  SessionModeInfo,
  ThinkingEffortLevel,
  PromptAttachment,
} from "@sololab/shared-types";
import { Button } from "../ui/button";
import { AttachmentBar } from "./prompt/AttachmentBar";
import { ContextUsageRing } from "./ContextUsageRing";
import { ModelSelector, ModeSelector } from "./prompt/ModelSelector";
import { PromptStatus } from "./prompt/PromptStatus";
import type { Editor } from "@tiptap/core";
import { PromptEditor } from "./prompt/PromptEditor";
import { binding, formatKeys } from "../shortcuts";
import { type Dictate, VoiceButton, useDictation } from "./prompt/VoiceButton";
import { readAttachment } from "./prompt/attachments";
import {
  PromptWorkspace,
  type WorkspaceControls,
} from "./prompt/PromptWorkspace";

export type PromptDraft = { text: string; files: PromptAttachment[] };
export interface PromptComposerProps {
  dictate?: Dictate;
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
  availableCommands?: AvailableCommandInfo[];
  contextUsage?: ContextUsageSnapshot | null;
  planEntries?: PlanEntry[];
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectModel: (modelId: string, modeId?: string) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  onSelectMode: (modeId: string) => void;
  workspace?: WorkspaceControls;
  references?: string[];
  draft: PromptDraft;
  onDraft: (draft: PromptDraft) => void;
  onSend: (draft: PromptDraft) => void;
  queue?: PromptDraft[];
  resumeQueue?: () => void;
  updateQueue?: (queue: PromptDraft[]) => void;
  notice?: ReactNode;
  stopping?: boolean;
  onCancel: () => void;
}

export function PromptComposer(props: PromptComposerProps) {
  const {
    draft,
    onDraft,
    onSend,
    running = false,
    disabled,
    contextUsage,
    planEntries = [],
    workspace,
    queue = [],
    updateQueue,
  } = props;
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
  function submit() {
    if (!canSend) return;
    if (running) {
      if (!updateQueue) return;
      updateQueue([...queue, draft]);
      onDraft({ text: "", files: [] });
    } else onSend(draft);
    report("");
  }
  async function attach(batch: File[]) {
    if (!batch.length || busy) return;
    if (files.length + batch.length > 8) {
      report("每条消息最多 8 个附件");
      return;
    }
    loading(true);
    report("");
    const results = await Promise.allSettled(batch.map(readAttachment));
    if (!mounted.current) return;
    const next = [...latest.current.files];
    const issues: string[] = [];
    for (const result of results) {
      if (result.status === "rejected") {
        issues.push(String(result.reason));
        continue;
      }
      if (next.some((f) => f.name === result.value.name)) {
        issues.push("已有同名附件 " + result.value.name);
        continue;
      }
      next.push(result.value);
    }
    onDraft({ ...latest.current, files: next });
    report(issues.join(" · "));
    loading(false);
  }
  function setText(value: string) {
    onDraft({ ...draft, text: value });
  }
  function insert(value: string) {
    editor.current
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
      if (typeof value === "string" && value) insert(value);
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
        void attach(Array.from(e.dataTransfer.files));
      }}
    >
      {props.notice}
      {queue.length > 0 && updateQueue && (
        <div className="max-h-32 overflow-auto rounded-xl bg-oreo-elevated p-2 text-xs">
          <div className="px-1 py-1 text-oreo-secondary">
            {running ? "排队中" : "队列已暂停"} · {queue.length}
            {!running && props.resumeQueue && (
              <button
                type="button"
                className="float-right underline"
                disabled={disabled}
                onClick={props.resumeQueue}
              >
                继续执行
              </button>
            )}
          </div>
          {queue.map((item, i) => (
            <div
              key={i}
              className="flex items-center gap-2 p-1 [&_button]:cursor-pointer"
            >
              <span className="min-w-0 flex-1 truncate">
                {item.text || item.files[0]?.name}
              </span>
              {i > 0 && (
                <button
                  type="button"
                  aria-label="移至队首"
                  onClick={() =>
                    updateQueue([item, ...queue.filter((x) => x !== item)])
                  }
                >
                  <ArrowUpToLine size={14} />
                </button>
              )}
              <button
                type="button"
                aria-label="编辑排队消息"
                disabled={!!text || !!files.length || busy}
                className="disabled:opacity-30"
                onClick={() => {
                  onDraft(item);
                  updateQueue(queue.filter((x) => x !== item));
                }}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                aria-label="删除排队消息"
                onClick={() => updateQueue(queue.filter((x) => x !== item))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {running && canSend && updateQueue && (
        <div className="flex justify-end">
          <Button variant="outline" size="xs" onClick={submit}>
            加入队列 <CornerDownLeft aria-hidden="true" />
          </Button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[14px] border border-status-error/20 bg-status-error-subtle px-3 py-2 text-xs text-foreground"
        >
          <AlertCircle className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            aria-label="关闭提示"
            className="cursor-pointer rounded-full p-0.5 text-oreo-secondary hover:bg-foreground/5 hover:text-foreground"
            onClick={() => report("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex flex-col gap-2.5">
        {workspace && <PromptWorkspace {...workspace} />}
        {planEntries.length > 0 ? (
          <PromptStatus planEntries={planEntries} running={running} />
        ) : null}
        <form
          className="relative flex w-full flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {drag && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-oreo-card-md border border-dashed bg-oreo-subtle text-sm">
              <Paperclip size={18} />
              松开以添加到当前对话
            </div>
          )}
          {(busy || files.length > 0) && (
            <AttachmentBar
              files={files}
              showNames={hasPrompt}
              busy={busy}
              remove={(file) =>
                onDraft({ text, files: files.filter((f) => f !== file) })
              }
            />
          )}
          <div
            className="flex min-h-12 items-end gap-1 rounded-[24px] border border-oreo-border-subtle bg-oreo-elevated py-[7px] pr-[7px] pl-2 hover:border-oreo-border focus-within:border-oreo-border-focus focus-within:ring-[0.5px] focus-within:ring-oreo-border-focus"
            onClick={(event) => {
              if (event.target === event.currentTarget)
                editor.current?.commands.focus();
            }}
          >
            <input
              ref={picker}
              type="file"
              hidden
              multiple
              onChange={(e) => {
                void attach(Array.from(e.currentTarget.files ?? []));
                e.currentTarget.value = "";
              }}
            />
            <PromptEditor
              editor={editor}
              text={text}
              setText={setText}
              commands={props.availableCommands ?? []}
              files={props.references ?? []}
              submit={submit}
              attach={attach}
              placeholder={
                props.placeholder ??
                (running ? "继续提问…" : "描述任务或提出问题")
              }
            >
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="添加附件"
                className="size-8 rounded-full shadow-none"
                disabled={busy}
                onClick={() => picker.current?.click()}
              >
                <Paperclip aria-hidden="true" />
              </Button>
            </PromptEditor>
            <div className="flex shrink-0 items-center gap-1.5">
              <VoiceButton {...voice} />
              {running ? (
                <Button
                  aria-label="停止任务"
                  size="icon"
                  className="rounded-full bg-foreground shadow-none"
                  type="button"
                  key="stop"
                  disabled={props.stopping}
                  onClick={props.onCancel}
                >
                  <Square className="size-3" fill="currentColor" aria-hidden="true" />
                </Button>
              ) : hasPrompt && voice.phase === "idle" ? (
                <Button
                  aria-label="发送消息"
                  type="submit"
                  size="icon"
                  key="send"
                  disabled={!canSend}
                  className="rounded-full bg-foreground/85 shadow-none"
                >
                  <Send aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>
        </form>
        <div className="flex h-[18px] items-center gap-[18px] pr-[15px] pl-[9px] text-[13px] leading-[18px] font-medium">
          <ModelSelector {...props} />
          {props.provider !== "pi" && <ModeSelector {...props} />}
          {voice.phase !== "idle" ? (
            <span className="ml-auto text-[11.5px] font-normal text-oreo-tertiary">
              {voice.phase === "transcribing"
                ? `${formatKeys(binding("cancelVoice"))} 取消转写`
                : `${formatKeys(binding("dictate"))} 完成录音 · ${formatKeys(binding("cancelVoice"))} 取消`}
            </span>
          ) : (
            <ContextUsageRing usage={contextUsage} />
          )}
        </div>
      </div>
    </div>
  );
}
