import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Wrench,
  XCircle,
} from "lucide-react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import { FileEditJumpCard } from "./FileEditJumpCard";
import {
  TerminalStreamCard,
  type TerminalLiveOutput,
} from "./TerminalStreamCard";

export type { TerminalLiveOutput };

export interface ToolCallCardProps {
  toolCall: ToolCallSnapshot;
  terminal?: TerminalLiveOutput;
  onJumpToDiff?: (filePath: string, changeId?: string | null) => void;
  onOpenTerminalInRightPanel?: (terminalId: string) => void;
}

export function ToolCallCard({
  toolCall,
  terminal,
  onJumpToDiff,
  onOpenTerminalInRightPanel,
}: ToolCallCardProps) {
  const [open, setOpen] = useState(false);

  // 1. File Edit / Write / Delete -> Compact File Edit Jump Card (NO inline Diff in chat!)
  if (
    toolCall.kind === "edit" ||
    toolCall.kind === "delete" ||
    toolCall.kind === "move"
  ) {
    const path =
      toolCall.locations[0]?.path || toolCall.title || "已修改工作区文件";
    return (
      <FileEditJumpCard
        filePath={path}
        additions={toolCall.additions}
        deletions={toolCall.deletions}
        status={toolCall.status}
        autoApproved={Boolean(toolCall.autoReview?.approved)}
        changeId={toolCall.fileChangeId}
        onJumpToDiff={onJumpToDiff}
      />
    );
  }

  // 2. Shell Command / Terminal Execution -> TerminalStreamCard
  if (terminal || toolCall.kind === "execute") {
    const resolvedTerminal: TerminalLiveOutput = terminal ?? {
      terminalId: toolCall.terminalId || toolCall.toolCallId,
      command: toolCall.title || "执行命令",
      cwd: toolCall.cwd,
      output: toolCall.textOutput || "",
      durationLabel:
        typeof toolCall.durationMs === "number"
          ? `${(toolCall.durationMs / 1000).toFixed(1)}s`
          : null,
      exitStatus:
        toolCall.status === "completed"
          ? { exitCode: 0 }
          : toolCall.status === "failed"
            ? { exitCode: 1 }
            : undefined,
    };
    return (
      <TerminalStreamCard
        terminal={resolvedTerminal}
        status={toolCall.status}
        onOpenInRightPanel={onOpenTerminalInRightPanel}
      />
    );
  }

  // 3. Generic / MCP Tool Call
  const status = toolCall.status || "in_progress";
  const isDone = status === "completed";
  const isFailed = status === "failed" || status === "error";
  const hasDetail =
    Boolean(toolCall.textOutput) || toolCall.rawInput !== undefined;

  return (
    <div
      style={{
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-card)",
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
          padding: "7px 12px",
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
          <Wrench
            size={13.5}
            strokeWidth={1.75}
            color="var(--color-text-secondary)"
          />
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
              size={13.5}
              strokeWidth={1.75}
              color="var(--color-status-ready)"
            />
          ) : isFailed ? (
            <XCircle
              size={13.5}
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
            padding: "9px 12px",
          }}
        >
          <pre
            className="sl-code-scroll"
            style={{
              margin: 0,
              maxHeight: "170px",
              overflow: "auto",
              fontFamily: "var(--font-mono)",
              fontSize: "11.5px",
              lineHeight: 1.5,
              color: "var(--color-text-secondary)",
              whiteSpace: "pre-wrap",
            }}
          >
            {toolCall.textOutput
              ? toolCall.textOutput
              : JSON.stringify(toolCall.rawInput, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
