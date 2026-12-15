import { useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { FileChangeRecord } from "@sololab/shared-types";

export interface UnifiedDiffViewerProps {
  change: FileChangeRecord;
  onRollback?: (sessionId: string, changeId: string) => void;
  rollingBack?: boolean;
  defaultExpanded?: boolean;
}

interface DiffLineRow {
  type: "hunk" | "add" | "del" | "ctx";
  text: string;
}

function parseUnifiedDiff(diff: string): DiffLineRow[] {
  const rows: DiffLineRow[] = [];
  for (const rawLine of diff.split("\n")) {
    if (
      rawLine.startsWith("--- ") ||
      rawLine.startsWith("+++ ") ||
      rawLine.length === 0
    ) {
      continue;
    }
    if (rawLine.startsWith("@@")) {
      rows.push({ type: "hunk", text: rawLine });
    } else if (rawLine.startsWith("+")) {
      rows.push({ type: "add", text: rawLine });
    } else if (rawLine.startsWith("-")) {
      rows.push({ type: "del", text: rawLine });
    } else {
      rows.push({ type: "ctx", text: rawLine });
    }
  }
  return rows;
}

export function UnifiedDiffViewer({
  change,
  onRollback,
  rollingBack = false,
  defaultExpanded = true,
}: UnifiedDiffViewerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const rows = parseUnifiedDiff(change.unifiedDiff);

  return (
    <div
      style={{
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-elevated)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "8px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          borderBottom: expanded ? "1px solid var(--color-border-subtle)" : "none",
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            minWidth: 0,
            flex: 1,
            padding: 0,
            border: "none",
            background: "transparent",
            color: "var(--color-text-primary)",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          {expanded ? (
            <ChevronDown size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
          ) : (
            <ChevronRight size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
          )}
          <code
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "12px",
              fontWeight: 500,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {change.filePath}
          </code>
        </button>

        <div
          className="tabular-nums"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
          }}
        >
          <span style={{ color: "var(--color-status-ready)" }}>
            +{change.additions}
          </span>
          <span style={{ color: "var(--color-status-danger)" }}>
            -{change.deletions}
          </span>

          {onRollback && change.source === "acp_fs_write" ? (
            <button
              type="button"
              className="sl-btn sl-btn-ghost"
              disabled={rollingBack}
              onClick={() => onRollback(change.sessionId, change.id)}
              title="还原写入前文件快照"
              style={{ minHeight: "24px", padding: "2px 7px", fontSize: "11.5px" }}
            >
              <RotateCcw size={12} strokeWidth={1.75} />
              <span>{rollingBack ? "回滚中…" : "回滚"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div
          className="sl-code-scroll"
          style={{
            maxHeight: "260px",
            overflow: "auto",
            background: "var(--color-bg-code)",
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            lineHeight: 1.5,
          }}
        >
          {rows.length === 0 ? (
            <div style={{ padding: "10px 12px", color: "var(--color-text-muted)" }}>
              文件内容无行级差异
            </div>
          ) : (
            rows.map((row, idx) => {
              const bg =
                row.type === "add"
                  ? "var(--color-diff-add-bg)"
                  : row.type === "del"
                    ? "var(--color-diff-del-bg)"
                    : row.type === "hunk"
                      ? "var(--color-diff-hunk-bg)"
                      : "transparent";
              const fg =
                row.type === "add"
                  ? "var(--color-diff-add-fg)"
                  : row.type === "del"
                    ? "var(--color-diff-del-fg)"
                    : row.type === "hunk"
                      ? "var(--color-text-secondary)"
                      : "var(--color-text-primary)";

              return (
                <div
                  key={idx}
                  style={{
                    padding: "1px 10px",
                    background: bg,
                    color: fg,
                    whiteSpace: "pre",
                  }}
                >
                  {row.text}
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
