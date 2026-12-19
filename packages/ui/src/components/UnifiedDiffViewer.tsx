import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, RotateCcwIcon } from "lucide-react";
import type { FileChangeRecord } from "@sololab/shared-types";
import { cn } from "../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

export interface UnifiedDiffViewerProps {
  change: FileChangeRecord;
  focused?: boolean;
  onRollback?: (sessionId: string, changeId: string) => void;
  rollingBack?: boolean;
  defaultExpanded?: boolean;
}

interface DiffLineRow {
  type: "hunk" | "add" | "del" | "ctx";
  lineNo?: number | null;
  sign: string;
  text: string;
}

function parseUnifiedDiff(diff: string): DiffLineRow[] {
  const rows: DiffLineRow[] = [];
  let newLine = 1;

  for (const rawLine of diff.split("\n")) {
    if (
      rawLine.startsWith("--- ") ||
      rawLine.startsWith("+++ ") ||
      rawLine.length === 0
    ) {
      continue;
    }
    if (rawLine.startsWith("@@")) {
      const m = /\+(\d+)/.exec(rawLine);
      if (m) newLine = parseInt(m[1], 10);
      rows.push({ type: "hunk", sign: "@@", text: rawLine });
    } else if (rawLine.startsWith("+")) {
      rows.push({
        type: "add",
        lineNo: newLine++,
        sign: "+",
        text: rawLine.slice(1),
      });
    } else if (rawLine.startsWith("-")) {
      rows.push({
        type: "del",
        lineNo: null,
        sign: "-",
        text: rawLine.slice(1),
      });
    } else {
      rows.push({
        type: "ctx",
        lineNo: newLine++,
        sign: " ",
        text: rawLine.startsWith(" ") ? rawLine.slice(1) : rawLine,
      });
    }
  }
  return rows;
}

export function UnifiedDiffViewer({
  change,
  focused = false,
  onRollback,
  rollingBack = false,
  defaultExpanded = true,
}: UnifiedDiffViewerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded || focused);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const rows = parseUnifiedDiff(change.unifiedDiff);

  useEffect(() => {
    if (focused) {
      setExpanded(true);
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focused]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-panel border border-line-subtle bg-surface-panel p-1 transition-colors",
        focused && "sl-diff-focused",
      )}
      ref={cardRef}
    >
      {/* Concentric Outer Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          className="-ml-2 min-w-0 flex-1"
          onClick={() => setExpanded((v) => !v)}
          type="button"
        >
          {expanded ? (
            <ChevronDownIcon className="size-3.5 shrink-0 text-content-tertiary" />
          ) : (
            <ChevronRightIcon className="size-3.5 shrink-0 text-content-tertiary" />
          )}
          <code className="flex-1 truncate text-left font-mono text-caption font-medium text-content-primary">
            {change.filePath}
          </code>
        </Button>

        <div className="tabular-nums flex shrink-0 items-center gap-2 font-mono text-meta">
          <span className="text-status-success">+{change.additions}</span>
          <span className="text-status-error">-{change.deletions}</span>

          {change.autoApproved ? (
            <Badge size="sm" variant="mint">
              Auto
            </Badge>
          ) : null}

          {onRollback && change.source === "acp_fs_write" ? (
            <Button
              disabled={rollingBack}
              onClick={() => onRollback(change.sessionId, change.id)}
              size="xs"
              title="还原写入前文件快照"
              type="button"
              variant="ghost"
            >
              <RotateCcwIcon className="size-3" />
              <span>{rollingBack ? "回滚中…" : "回滚"}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Concentric Inner Diff Surface (12px radius) */}
      {expanded ? (
        <div className="sl-code-scroll max-h-85 overflow-auto rounded-card border border-line-subtle bg-surface-raised font-mono text-caption leading-relaxed">
          {rows.length === 0 ? (
            <div className="px-3 py-2.5 text-content-tertiary">
              文件内容无行级差异
            </div>
          ) : (
            rows.map((row, idx) => {
              if (row.type === "hunk") {
                return (
                  <div
                    className="bg-surface-panel px-2.5 py-0.5 text-meta text-content-tertiary"
                    key={idx}
                  >
                    {row.text}
                  </div>
                );
              }

              return (
                <div
                  className={cn(
                    "tabular-nums flex gap-2 px-2.5 py-px whitespace-pre",
                    row.type === "add" &&
                      "bg-status-success-subtle text-status-success",
                    row.type === "del" &&
                      "bg-status-error-subtle text-status-error",
                    row.type === "ctx" && "text-content-secondary",
                  )}
                  key={idx}
                >
                  <span className="w-7 shrink-0 text-right text-content-tertiary select-none">
                    {row.lineNo ?? ""}
                  </span>
                  <span className="w-2.5 shrink-0 font-semibold select-none">
                    {row.sign}
                  </span>
                  <span>{row.text}</span>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
