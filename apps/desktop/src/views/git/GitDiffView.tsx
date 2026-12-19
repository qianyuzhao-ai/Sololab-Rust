import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  CopyIcon,
  FileCode2Icon,
  MessageSquareQuoteIcon,
  RotateCcwIcon,
  Rows2Icon,
} from "lucide-react";
import type { GitFileDiff, GitFileStatus } from "@sololab/shared-types";
import { Badge, Button, cn } from "@sololab/ui";
import { buildSplitRows, dirNameOf, fileNameOf, parseDiffHunks, statusMeta } from "./gitUtils";

export interface GitDiffTarget {
  path: string;
  oldPath?: string | null;
  status: GitFileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  untracked?: boolean;
}

export interface GitDiffViewProps {
  target: GitDiffTarget | null;
  diffData: GitFileDiff | null;
  loading?: boolean;
  error?: string | null;
  wide?: boolean;
  onDiscardFile?: () => void;
  discardBusy?: boolean;
  onQuoteToChat?: (snippet: string) => void;
  emptyHint?: string;
}

export function GitDiffView({
  target,
  diffData,
  loading = false,
  error = null,
  wide = false,
  onDiscardFile,
  discardBusy = false,
  onQuoteToChat,
  emptyHint = "选择一个文件以查看代码差异",
}: GitDiffViewProps) {
  const [mode, setMode] = useState<"unified" | "split">("unified");
  const effectiveMode = wide ? mode : "unified";
  const [activeHunk, setActiveHunk] = useState(0);
  const [copied, setCopied] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const hunks = useMemo(
    () => (diffData && !diffData.binary ? parseDiffHunks(diffData.diff) : []),
    [diffData],
  );
  const splitRows = useMemo(
    () => (effectiveMode === "split" ? buildSplitRows(hunks) : []),
    [effectiveMode, hunks],
  );

  useEffect(() => {
    setActiveHunk(0);
    setConfirmDiscard(false);
  }, [target?.path]);

  function jumpHunk(delta: number) {
    if (!hunks.length) return;
    const next = (activeHunk + delta + hunks.length) % hunks.length;
    setActiveHunk(next);
    const el = scrollRef.current?.querySelector(`[data-hunk-index="${next}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }

  function copyPath() {
    if (!target) return;
    void navigator.clipboard?.writeText(target.path).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  if (!target) {
    return (
      <div className="flex min-h-40 flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
        <FileCode2Icon className="size-7 text-content-disabled" aria-hidden="true" strokeWidth={1.5} />
        <p className="m-0 text-ui text-content-secondary">{emptyHint}</p>
      </div>
    );
  }

  const meta = statusMeta(target.status);
  const name = fileNameOf(target.path);
  const dir = dirNameOf(target.path);
  const isBinary = target.binary || Boolean(diffData?.binary);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-base">
      <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-surface-panel px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Badge size="sm" variant={meta.badgeVariant}>
            {meta.short}
          </Badge>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5" title={target.path}>
              <span className="truncate font-mono text-caption font-medium text-content-primary">
                {name}
              </span>
              {dir && (
                <span className="hidden min-w-0 truncate font-mono text-meta text-content-tertiary sm:inline">
                  {dir}
                </span>
              )}
            </div>
            {target.oldPath && (
              <div className="truncate font-mono text-micro text-content-tertiary" title={target.oldPath}>
                ← {target.oldPath}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isBinary && (
            <span className="tabular-nums mr-1 hidden items-center gap-1.5 font-mono text-meta sm:inline-flex">
              <span className="text-status-success">+{target.additions}</span>
              <span className="text-status-error">−{target.deletions}</span>
            </span>
          )}

          {hunks.length > 1 && (
            <div className="flex items-center gap-0.5 rounded-compact border border-line-subtle bg-surface-raised px-1 py-0.5">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="上一处变更块"
                title="上一处变更块"
                onClick={() => jumpHunk(-1)}
              >
                <ChevronUpIcon className="size-3.5" aria-hidden="true" />
              </Button>
              <span className="tabular-nums px-1 font-mono text-micro text-content-tertiary">
                {activeHunk + 1}/{hunks.length}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="下一处变更块"
                title="下一处变更块"
                onClick={() => jumpHunk(1)}
              >
                <ChevronDownIcon className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}

          {wide && !isBinary && (
            <div
              role="group"
              aria-label="差异布局"
              className="flex items-center gap-0.5 rounded-compact border border-line-subtle bg-surface-raised p-0.5"
            >
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="统一视图"
                aria-pressed={effectiveMode === "unified"}
                title="统一视图"
                onClick={() => setMode("unified")}
              >
                <Rows2Icon className="size-3" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="双栏对比视图"
                aria-pressed={effectiveMode === "split"}
                title="双栏对比视图"
                onClick={() => setMode("split")}
              >
                <Columns2Icon className="size-3" aria-hidden="true" />
              </Button>
            </div>
          )}

          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={copied ? "已复制路径" : "复制文件路径"}
            title={copied ? "已复制路径" : "复制文件路径"}
            onClick={copyPath}
          >
            {copied ? (
              <CheckIcon className="size-3 text-status-success" aria-hidden="true" />
            ) : (
              <CopyIcon className="size-3" aria-hidden="true" />
            )}
          </Button>

          {onDiscardFile && (
            confirmDiscard ? (
              <div className="flex items-center gap-1 rounded-compact border border-status-error/30 bg-status-error-subtle px-1.5 py-0.5">
                <span className="text-micro text-status-error">
                  {target.untracked ? "确认删除？" : "确认还原？"}
                </span>
                <Button
                  variant="destructive"
                  size="xs"
                  disabled={discardBusy}
                  onClick={() => {
                    onDiscardFile();
                    setConfirmDiscard(false);
                  }}
                >
                  {target.untracked ? "删除" : "还原"}
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setConfirmDiscard(false)}>
                  取消
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={target.untracked ? `删除未跟踪文件 ${name}` : `还原 ${name} 的修改`}
                title={target.untracked ? "删除未跟踪文件" : "还原此文件修改"}
                onClick={() => setConfirmDiscard(true)}
              >
                <RotateCcwIcon className="size-3" aria-hidden="true" />
              </Button>
            )
          )}
        </div>
      </div>

      {diffData?.truncated && (
        <div
          role="status"
          className="shrink-0 border-b border-line-subtle bg-status-warning-subtle px-3 py-1 text-meta text-status-warning"
        >
          差异内容较大，仅展示前 512 KB。
        </div>
      )}

      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label={`${target.path} 差异内容`}
        className="min-h-0 flex-1 overflow-auto bg-surface-raised font-mono text-caption leading-5.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        {loading ? (
          <div className="flex h-full min-h-36 items-center justify-center p-6 font-sans text-caption text-content-tertiary">
            正在加载差异…
          </div>
        ) : error ? (
          <div role="alert" className="p-4 font-sans text-caption text-status-error">
            {error}
          </div>
        ) : isBinary ? (
          <div className="flex h-full min-h-36 flex-col items-center justify-center gap-2 p-6 text-center font-sans">
            <Badge variant="secondary">二进制文件</Badge>
            <p className="m-0 text-caption text-content-secondary">
              {target.path} 为二进制资源，无法按文本行展示差异。
            </p>
          </div>
        ) : hunks.length === 0 ? (
          <div className="flex h-full min-h-36 items-center justify-center p-6 font-sans text-caption text-content-tertiary">
            文件内容无行级差异
          </div>
        ) : effectiveMode === "split" ? (
          <div className="min-w-150">
            {splitRows.map((row, idx) => {
              if (row.kind === "hunk") {
                const hunk = hunks[row.hunkIndex];
                return (
                  <div
                    key={`h-${idx}`}
                    data-hunk-index={row.hunkIndex}
                    className="flex items-center justify-between gap-2 border-y border-line-subtle bg-surface-panel px-3 py-1 text-meta text-content-tertiary"
                  >
                    <span className="truncate">{row.header}</span>
                    {onQuoteToChat && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          onQuoteToChat(
                            `请检查 \`${target.path}\` 的变更块：\n\`\`\`diff\n${hunk.header}\n${hunk.lines
                              .map((l) => `${l.sign}${l.text}`)
                              .join("\n")}\n\`\`\``,
                          )
                        }
                      >
                        <MessageSquareQuoteIcon className="size-3" aria-hidden="true" />
                        引用到对话
                      </Button>
                    )}
                  </div>
                );
              }
              return (
                <div key={`p-${idx}`} className="grid grid-cols-2 divide-x divide-line-subtle">
                  <div
                    className={cn(
                      "tabular-nums flex min-w-0 gap-2 px-2.5 py-px whitespace-pre",
                      row.left?.type === "del" && "bg-status-error-subtle text-status-error",
                      row.left?.type === "ctx" && "text-content-secondary",
                      !row.left && "bg-surface-faint",
                    )}
                  >
                    <span className="w-7 shrink-0 text-right text-content-tertiary select-none">
                      {row.left?.oldLine ?? ""}
                    </span>
                    <span className="w-2.5 shrink-0 font-semibold select-none">
                      {row.left?.type === "del" ? "−" : " "}
                    </span>
                    <span className="min-w-0 flex-1 overflow-x-clip">{row.left?.text ?? ""}</span>
                  </div>
                  <div
                    className={cn(
                      "tabular-nums flex min-w-0 gap-2 px-2.5 py-px whitespace-pre",
                      row.right?.type === "add" && "bg-status-success-subtle text-status-success",
                      row.right?.type === "ctx" && "text-content-secondary",
                      !row.right && "bg-surface-faint",
                    )}
                  >
                    <span className="w-7 shrink-0 text-right text-content-tertiary select-none">
                      {row.right?.newLine ?? ""}
                    </span>
                    <span className="w-2.5 shrink-0 font-semibold select-none">
                      {row.right?.type === "add" ? "+" : " "}
                    </span>
                    <span className="min-w-0 flex-1 overflow-x-clip">{row.right?.text ?? ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="min-w-max">
            {hunks.map((hunk) => (
              <div key={hunk.index} data-hunk-index={hunk.index}>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-line-subtle bg-surface-panel px-2.5 py-1 text-meta text-content-tertiary">
                  <span className="truncate">{hunk.header}</span>
                  {onQuoteToChat && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        onQuoteToChat(
                          `请检查 \`${target.path}\` 的变更块：\n\`\`\`diff\n${hunk.header}\n${hunk.lines
                            .map((l) => `${l.sign}${l.text}`)
                            .join("\n")}\n\`\`\``,
                        )
                      }
                    >
                      <MessageSquareQuoteIcon className="size-3" aria-hidden="true" />
                      引用
                    </Button>
                  )}
                </div>
                {hunk.lines.map((line, lineIdx) => (
                  <div
                    key={lineIdx}
                    className={cn(
                      "tabular-nums flex gap-2 px-2.5 py-px whitespace-pre",
                      line.type === "add" && "bg-status-success-subtle text-status-success",
                      line.type === "del" && "bg-status-error-subtle text-status-error",
                      line.type === "ctx" && "text-content-secondary",
                    )}
                  >
                    <span className="w-6 shrink-0 text-right text-content-tertiary select-none">
                      {line.oldLine ?? ""}
                    </span>
                    <span className="w-6 shrink-0 text-right text-content-tertiary select-none">
                      {line.newLine ?? ""}
                    </span>
                    <span className="w-2.5 shrink-0 font-semibold select-none">
                      {line.type === "del" ? "−" : line.sign}
                    </span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
