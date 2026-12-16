import { conversationColumn } from "./conversationLayout";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Plus,
  Square,
  ArrowUp,
  X,
  FileText,
  Upload,
  ArrowUpToLine,
  Pencil,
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
import { Chip } from "../ui/chip";
import { ContextUsageRing } from "./ContextUsageRing";
import { ModelSelector, ModeSelector } from "./prompt/ModelSelector";
import { PromptStatus } from "./prompt/PromptStatus";
import { PromptEditor } from "./prompt/PromptEditor";
import { VoiceButton } from "./prompt/VoiceButton";
import { readAttachment } from "./prompt/attachments";
import {
  PromptWorkspace,
  type WorkspaceControls,
} from "./prompt/PromptWorkspace";

export type PromptDraft = { text: string; files: PromptAttachment[] };
export interface PromptQuickSuggestion {
  label: string;
  prompt: string;
}

export interface PromptComposerProps {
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
  availableCommands?: AvailableCommandInfo[];
  contextUsage?: ContextUsageSnapshot | null;
  planEntries?: PlanEntry[];
  quickSuggestions?: PromptQuickSuggestion[];
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectModel: (modelId: string) => void;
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
    quickSuggestions = [],
    workspace,
    queue = [],
    updateQueue,
  } = props;
  const { text, files } = draft;
  const editor = useRef<HTMLTextAreaElement>(null);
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
  const canSend = !busy && !disabled && Boolean(text.trim() || files.length);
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
    const el = editor.current;
    if (!el) return;
    const t = latest.current;
    const pos = el.selectionStart;
    onDraft({
      ...t,
      text: t.text.slice(0, pos) + value + t.text.slice(el.selectionEnd),
    });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos + value.length, pos + value.length);
    });
  }
  return (
    <div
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
      {!text && !files.length && quickSuggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quickSuggestions.map((q) => (
            <Chip
              key={q.label}
              onClick={() => {
                setText(q.prompt);
                editor.current?.focus();
              }}
            >
              {q.label}
            </Chip>
          ))}
        </div>
      )}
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
            加入队列 ↵
          </Button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl bg-status-warning-subtle p-2 text-xs"
        >
          {error}
          <button aria-label="关闭提示" onClick={() => report("")}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex flex-col">
        {planEntries.length > 0 ? (
          <PromptStatus planEntries={planEntries} running={running} />
        ) : null}
        <form
          className="group/input relative flex w-full flex-col gap-3 rounded-[18px] border border-oreo-border bg-oreo-surface p-[13px] shadow-[0_4px_16px_rgba(0,0,0,0.07)] focus-within:border-oreo-border-focus"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {drag && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-oreo-card-md border border-dashed bg-oreo-subtle text-sm">
              <Upload size={18} />
              松开以添加到当前对话
            </div>
          )}
          {(busy || !!files.length) && (
            <div className="flex max-h-24 flex-wrap gap-2 overflow-auto">
              {files.map((f) => (
                <div
                  key={f.name}
                  className="flex max-w-full items-center gap-2 rounded-lg border bg-oreo-elevated px-2 py-1 text-xs"
                >
                  {f.content.type === "image" ? (
                    <img
                      alt=""
                      className="size-7 rounded object-cover"
                      src={
                        "data:" +
                        f.content.mimeType +
                        ";base64," +
                        f.content.data
                      }
                    />
                  ) : (
                    <FileText size={14} />
                  )}
                  <span className="max-w-48 truncate">{f.name}</span>
                  <button
                    type="button"
                    aria-label={"移除 " + f.name}
                    onClick={() =>
                      onDraft({ text, files: files.filter((x) => x !== f) })
                    }
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {busy && <span className="text-xs">正在读取附件…</span>}
            </div>
          )}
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
              (running ? "继续输入，回车加入队列…" : undefined)
            }
          />
          <div className="flex items-center justify-between gap-2">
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
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="添加附件"
              className="size-8 rounded-full shadow-none"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <Plus />
            </Button>
            <ModelSelector {...props} />
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {contextUsage && contextUsage.size > 0 && (
                <ContextUsageRing usage={contextUsage} />
              )}
              <VoiceButton insert={insert} report={report} />
              {running ? (
                <Button
                  aria-label="停止任务"
                  size="icon"
                  className="size-8 rounded-full"
                  type="button"
                  key="stop"
                  disabled={props.stopping}
                  onClick={props.onCancel}
                >
                  <Square className="size-3 fill-current" />
                </Button>
              ) : (
                <Button
                  aria-label="发送消息"
                  type="submit"
                  size="icon"
                  key="send"
                  disabled={!canSend}
                  className="size-8 rounded-full disabled:bg-oreo-border disabled:text-oreo-base disabled:opacity-100"
                >
                  <ArrowUp />
                </Button>
              )}
            </div>
          </div>
        </form>
        <div className="mt-[7px] flex h-[34px] items-center justify-between gap-2 px-1">
          {workspace && <PromptWorkspace {...workspace} />}
          <ModeSelector {...props} />
        </div>
      </div>
    </div>
  );
}
