import { Maximize2, TerminalIcon } from "lucide-react";
import type { TerminalExitStatus } from "@sololab/shared-types";
import {
  Terminal,
  TerminalContent,
  TerminalCopyButton,
} from "../ai-elements/terminal";
import { Button } from "../ai-elements/ui/button";
import { ExecutionRow } from "./message/ExecutionRow";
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
  defaultExpanded,
  status,
  onOpenInRightPanel,
}: TerminalStreamCardProps) {
  const { exitCode, signal } = terminal.exitStatus ?? {};
  const stopped = status === "cancelled" || status === "canceled";
  const failed =
    status === "failed" ||
    status === "error" ||
    !!signal ||
    (exitCode != null && exitCode !== 0);
  const running =
    !stopped &&
    !failed &&
    exitCode == null &&
    status !== "completed" &&
    status !== "pending";
  const label = stopped
    ? "已停止"
    : failed
      ? "执行失败"
      : running
        ? "正在执行"
        : status === "pending"
          ? "等待执行"
          : "已执行";
  const details = [
    signal,
    exitCode != null && `exit ${exitCode}`,
    terminal.durationLabel,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ExecutionRow
      icon={<TerminalIcon />}
      title={terminal.command}
      detail={details || label}
      status={
        stopped
          ? undefined
          : failed
            ? "failed"
            : running
              ? "in_progress"
              : undefined
      }
      defaultExpanded={defaultExpanded}
    >
      <Terminal
        className="group/output relative rounded-xl border-0 bg-muted text-foreground"
        isStreaming={running}
        autoScroll={running}
        output={terminal.output}
      >
        <TerminalContent className="p-3 text-xs leading-relaxed [overflow-wrap:anywhere] [&_pre>span.animate-pulse]:bg-foreground">
          {!terminal.output && !running ? details || "暂无输出" : undefined}
        </TerminalContent>
        <div className="absolute top-1 right-1 flex rounded-md bg-muted opacity-0 transition-opacity group-hover/output:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          {terminal.output && (
            <TerminalCopyButton
              aria-label="复制终端输出"
              className="text-muted-foreground hover:bg-background hover:text-foreground"
            />
          )}
          {onOpenInRightPanel && (
            <Button
              aria-label="在右栏打开终端"
              onClick={() => onOpenInRightPanel(terminal.terminalId)}
              size="icon-sm"
              variant="ghost"
              className="size-7 text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <Maximize2 />
            </Button>
          )}
        </div>
        {terminal.output && failed && details && (
          <div className="px-3 pb-2 font-mono text-xs text-muted-foreground">
            {details}
          </div>
        )}
      </Terminal>
    </ExecutionRow>
  );
}
