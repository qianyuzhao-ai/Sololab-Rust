import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { FileChangeRecord } from "@sololab/shared-types";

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
      ref={cardRef}
      className={focused ? "sl-diff-focused" : undefined}
      style={{
        borderRadius: "10px",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-card)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "8px 11px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          borderBottom: expanded
            ? "1px solid var(--color-border-subtle)"
            : "none",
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
            gap: "7px",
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

          {change.autoApproved ? (
            <span
              style={{
                padding: "1px 6px",
                borderRadius: "4px",
                background: "var(--color-status-ready-soft)",
                color: "var(--color-status-ready)",
                fontSize: "10px",
              }}
            >
              Auto
            </span>
          ) : null}

          {onRollback && change.source === "acp_fs_write" ? (
            <button
              type="button"
              className="sl-btn sl-btn-ghost"
              disabled={rollingBack}
              onClick={() => onRollback(change.sessionId, change.id)}
              title="还原写入前文件快照"
              style={{ minHeight: "23px", padding: "2px 7px", fontSize: "11px" }}
            >
              <RotateCcw size={11.5} strokeWidth={1.75} />
              <span>{rollingBack ? "回滚中…" : "回滚"}</span>
            </button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div
          className="sl-code-scroll"
          style={{
            maxHeight: "340px",
            overflow: "auto",
            background: "var(--color-bg-code)",
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            lineHeight: 1.55,
          }}
        >
          {rows.length === 0 ? (
            <div style={{ padding: "10px 12px", color: "var(--color-text-muted)" }}>
              文件内容无行级差异
            </div>
          ) : (
            rows.map((row, idx) => {
              if (row.type === "hunk") {
                return (
                  <div
                    key={idx}
                    style={{
                      padding: "2px 10px",
                      background: "var(--color-diff-hunk-bg)",
                      color: "var(--color-text-muted)",
                      fontSize: "11px",
                    }}
                  >
                    {row.text}
                  </div>
                );
              }

              const bg =
                row.type === "add"
                  ? "var(--color-diff-add-bg)"
                  : row.type === "del"
                    ? "var(--color-diff-del-bg)"
                    : "transparent";
              const fg =
                row.type === "add"
                  ? "var(--color-diff-add-fg)"
                  : row.type === "del"
                    ? "var(--color-diff-del-fg)"
                    : "var(--color-text-secondary)";

              return (
                <div
                  key={idx}
                  className="tabular-nums"
                  style={{
                    display: "flex",
                    gap: "8px",
                    padding: "1px 10px",
                    background: bg,
                    color: fg,
                    whiteSpace: "pre",
                  }}
                >
                  <span
                    style={{
                      width: "28px",
                      textAlign: "right",
                      color: "var(--color-text-muted)",
                      userSelect: "none",
                      flexShrink: 0,
                    }}
                  >
                    {row.lineNo ?? ""}
                  </span>
                  <span
                    style={{
                      width: "10px",
                      fontWeight: 600,
                      userSelect: "none",
                      flexShrink: 0,
                    }}
                  >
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
