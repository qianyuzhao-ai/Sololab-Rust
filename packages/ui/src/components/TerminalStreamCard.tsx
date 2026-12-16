import { useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import type { TerminalExitStatus } from "@sololab/shared-types";
import {
  Terminal,
  TerminalActions,
  TerminalContent,
  TerminalCopyButton,
  TerminalHeader,
  TerminalStatus,
  TerminalTitle,
} from "../ai-elements/terminal";

import { Button } from "../ai-elements/ui/button";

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
  const [expanded, setExpanded] = useState(!!defaultExpanded);
  const exitCode = terminal.exitStatus?.exitCode;
  const isRunning =
    exitCode === undefined && status !== "completed" && status !== "failed";

  return (
    <Terminal isStreaming={isRunning} output={terminal.output}>
      <TerminalHeader>
        <TerminalTitle>
          {[
            terminal.command,
            exitCode != null && "exit " + exitCode,
            terminal.durationLabel,
          ]
            .filter(Boolean)
            .join(" · ")}
        </TerminalTitle>
        <TerminalActions>
          <TerminalStatus>运行中…</TerminalStatus>
          <TerminalCopyButton aria-label="复制终端输出" />
          <Button
            aria-label={
              onOpenInRightPanel
                ? "在右栏打开终端"
                : expanded
                  ? "收起终端"
                  : "展开终端"
            }
            onClick={() =>
              onOpenInRightPanel
                ? onOpenInRightPanel(terminal.terminalId)
                : setExpanded(!expanded)
            }
            size="icon-sm"
            variant="ghost"
          >
            {expanded && !onOpenInRightPanel ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </TerminalActions>
      </TerminalHeader>
      <TerminalContent className={expanded ? "max-h-none" : undefined} />
    </Terminal>
  );
}
