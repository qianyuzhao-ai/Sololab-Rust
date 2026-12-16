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
        "overflow-hidden rounded-oreo-card-md border border-oreo-border-subtle bg-oreo-elevated p-1 transition-colors",
        focused && "sl-diff-focused",
      )}
      ref={cardRef}
    >
      {/* Concentric Outer Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <button
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-left text-foreground outline-none"
          onClick={() => setExpanded((v) => !v)}
          type="button"
        >
          {expanded ? (
            <ChevronDownIcon className="size-3.5 shrink-0 text-oreo-tertiary" />
          ) : (
            <ChevronRightIcon className="size-3.5 shrink-0 text-oreo-tertiary" />
          )}
          <code className="truncate font-mono text-xs font-medium text-foreground">
            {change.filePath}
          </code>
        </button>

        <div className="tabular-nums flex shrink-0 items-center gap-2 font-mono text-[11px]">
          <span className="text-status-success">+{change.additions}</span>
          <span className="text-status-error">-{change.deletions}</span>

          {change.autoApproved ? (
            <Badge className="h-[18px] px-1.5 text-[10px]" variant="mint">
              Auto
            </Badge>
          ) : null}

          {onRollback && change.source === "acp_fs_write" ? (
            <Button
              className="h-6 px-2 text-[11px]"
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
        <div className="sl-code-scroll max-h-[340px] overflow-auto rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-surface font-mono text-[11.5px] leading-[1.6]">
          {rows.length === 0 ? (
            <div className="px-3 py-2.5 text-oreo-tertiary">
              文件内容无行级差异
            </div>
          ) : (
            rows.map((row, idx) => {
              if (row.type === "hunk") {
                return (
                  <div
                    className="bg-oreo-elevated px-2.5 py-0.5 text-[11px] text-oreo-tertiary"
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
                    row.type === "ctx" && "text-oreo-secondary",
                  )}
                  key={idx}
                >
                  <span className="w-7 shrink-0 text-right text-oreo-tertiary select-none">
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
