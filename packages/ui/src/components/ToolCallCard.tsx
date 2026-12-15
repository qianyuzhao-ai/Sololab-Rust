import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  TerminalSquare,
  Wrench,
  XCircle,
} from "lucide-react";
import type { TerminalExitStatus, ToolCallSnapshot } from "@sololab/shared-types";

export interface TerminalLiveOutput {
  terminalId: string;
  command: string;
  output: string;
  exitStatus?: TerminalExitStatus | null;
}

export interface ToolCallCardProps {
  toolCall: ToolCallSnapshot;
  terminal?: TerminalLiveOutput;
}

export function ToolCallCard({ toolCall, terminal }: ToolCallCardProps) {
  const [open, setOpen] = useState(Boolean(terminal));

  const status = toolCall.status || "in_progress";
  const isDone = status === "completed";
  const isFailed = status === "failed" || status === "error";

  const hasDetail =
    Boolean(toolCall.textOutput) ||
    Boolean(terminal?.output) ||
    toolCall.rawInput !== undefined;

  return (
    <div
      style={{
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-elevated)",
        maxWidth: "72ch",
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        disabled={!hasDetail}
        onClick={() => hasDetail && setOpen((v) => !v)}
        style={{
          width: "100%",
          minHeight: "34px",
          padding: "7px 11px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          border: "none",
          background: "transparent",
          color: "var(--color-text-primary)",
          cursor: hasDetail ? "pointer" : "default",
          textAlign: "left",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            minWidth: 0,
            flex: 1,
          }}
        >
          {terminal ? (
            <TerminalSquare
              size={14}
              strokeWidth={1.75}
              color="var(--color-text-secondary)"
            />
          ) : (
            <Wrench
              size={14}
              strokeWidth={1.75}
              color="var(--color-text-secondary)"
            />
          )}
          <span
            style={{
              fontSize: "12.5px",
              fontWeight: 500,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {toolCall.title || toolCall.kind || "工具调用"}
          </span>

          {toolCall.locations.length > 0 ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
                color: "var(--color-text-muted)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              <FileCode2 size={12} strokeWidth={1.75} />
              {toolCall.locations[0].path}
              {toolCall.locations[0].line ? `:${toolCall.locations[0].line}` : ""}
            </span>
          ) : null}
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            flexShrink: 0,
          }}
        >
          {isDone ? (
            <CheckCircle2
              size={13}
              strokeWidth={1.75}
              color="var(--color-status-ready)"
            />
          ) : isFailed ? (
            <XCircle
              size={13}
              strokeWidth={1.75}
              color="var(--color-status-danger)"
            />
          ) : (
            <span className="sl-streaming-dot" />
          )}

          {hasDetail ? (
            open ? (
              <ChevronDown size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
            ) : (
              <ChevronRight size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
            )
          ) : null}
        </div>
      </button>

      {open && hasDetail ? (
        <div
          style={{
            borderTop: "1px solid var(--color-border-subtle)",
            background: "var(--color-bg-code)",
            padding: "9px 11px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          {terminal ? (
            <div>
              <div
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "11.5px",
                  color: "var(--color-text-secondary)",
                  marginBottom: "4px",
                }}
              >
                $ {terminal.command}
                {terminal.exitStatus?.exitCode !== undefined &&
                terminal.exitStatus?.exitCode !== null
                  ? ` (exit ${terminal.exitStatus.exitCode})`
                  : ""}
              </div>
              <pre
                className="sl-code-scroll"
                style={{
                  margin: 0,
                  maxHeight: "200px",
                  overflow: "auto",
                  fontFamily: "var(--font-mono)",
                  fontSize: "11.5px",
                  lineHeight: 1.5,
                  color: "var(--color-text-primary)",
                  whiteSpace: "pre-wrap",
                }}
              >
                {terminal.output || "等待命令输出…"}
              </pre>
            </div>
          ) : null}

          {toolCall.textOutput ? (
            <pre
              className="sl-code-scroll"
              style={{
                margin: 0,
                maxHeight: "180px",
                overflow: "auto",
                fontFamily: "var(--font-mono)",
                fontSize: "11.5px",
                lineHeight: 1.5,
                color: "var(--color-text-primary)",
                whiteSpace: "pre-wrap",
              }}
            >
              {toolCall.textOutput}
            </pre>
          ) : null}

          {!terminal && !toolCall.textOutput && toolCall.rawInput !== undefined ? (
            <pre
              className="sl-code-scroll"
              style={{
                margin: 0,
                maxHeight: "160px",
                overflow: "auto",
                fontFamily: "var(--font-mono)",
                fontSize: "11.5px",
                lineHeight: 1.45,
                color: "var(--color-text-secondary)",
                whiteSpace: "pre-wrap",
              }}
            >
              {JSON.stringify(toolCall.rawInput, null, 2)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
