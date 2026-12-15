import { useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  TerminalSquare,
} from "lucide-react";
import type { TerminalExitStatus } from "@sololab/shared-types";

export interface TerminalLiveOutput {
  terminalId: string;
  command: string;
  cwd?: string | null;
  output: string;
  durationLabel?: string | null;
  exitStatus?: TerminalExitStatus | null;
}

export interface TerminalStreamCardProps {
  terminal: TerminalLiveOutput;
  status?: string | null;
  defaultExpanded?: boolean;
  onOpenInRightPanel?: (terminalId: string) => void;
}

export function TerminalStreamCard({
  terminal,
  status,
  defaultExpanded = true,
  onOpenInRightPanel,
}: TerminalStreamCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const exitCode = terminal.exitStatus?.exitCode;
  const isRunning =
    exitCode === undefined &&
    status !== "completed" &&
    status !== "failed";
  const isSuccess = exitCode === 0 || (exitCode === undefined && status === "completed");
  const isFailed =
    (typeof exitCode === "number" && exitCode !== 0) || status === "failed";

  return (
    <div
      style={{
        borderRadius: "11px",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-code)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "7px 12px",
          background: "var(--color-bg-card)",
          borderBottom: expanded ? "1px solid var(--color-border-subtle)" : "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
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
          <TerminalSquare
            size={14}
            strokeWidth={1.75}
            color={
              isRunning
                ? "var(--color-text-code-accent)"
                : "var(--color-text-secondary)"
            }
            style={{ flexShrink: 0 }}
          />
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
            {terminal.command}
          </code>
          {expanded ? (
            <ChevronDown size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
          ) : (
            <ChevronRight size={13} strokeWidth={1.75} color="var(--color-text-muted)" />
          )}
        </button>

        <div
          className="tabular-nums"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
          }}
        >
          {isRunning ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "2px 7px",
                borderRadius: "5px",
                background: "var(--color-accent-soft)",
                color: "var(--color-text-code-accent)",
                fontFamily: "var(--font-mono)",
                fontSize: "10.5px",
              }}
            >
              <span className="sl-streaming-dot" />
              <span>运行中{terminal.durationLabel ? ` · ${terminal.durationLabel}` : ""}</span>
            </span>
          ) : (
            <span
              style={{
                padding: "2px 7px",
                borderRadius: "5px",
                background: isFailed
                  ? "var(--color-status-danger-soft)"
                  : "var(--color-status-ready-soft)",
                color: isFailed
                  ? "var(--color-status-danger)"
                  : isSuccess
                    ? "var(--color-status-ready)"
                    : "var(--color-text-secondary)",
                fontFamily: "var(--font-mono)",
                fontSize: "10.5px",
                fontWeight: 500,
              }}
            >
              exit {exitCode ?? 0}
              {terminal.durationLabel ? ` · ${terminal.durationLabel}` : ""}
            </span>
          )}

          {onOpenInRightPanel ? (
            <button
              type="button"
              className="sl-btn sl-btn-ghost"
              onClick={() => onOpenInRightPanel(terminal.terminalId)}
              style={{ minHeight: "24px", padding: "2px 7px", fontSize: "11.5px" }}
            >
              <span>镜像到终端</span>
              <ArrowUpRight size={12} strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <pre
          className="sl-code-scroll"
          style={{
            margin: 0,
            padding: "9px 12px",
            maxHeight: "176px",
            overflow: "auto",
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            lineHeight: 1.55,
            color: "var(--color-text-secondary)",
            whiteSpace: "pre-wrap",
          }}
        >
          {terminal.output || "等待命令流输出…"}
        </pre>
      ) : null}
    </div>
  );
}
