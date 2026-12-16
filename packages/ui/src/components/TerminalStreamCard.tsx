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

import { Button } from "../ui/button";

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
    <Terminal
      className="group/terminal gap-[7px] rounded-[14px] border-0 bg-oreo-inverse p-4 text-oreo-on-inverse"
      isStreaming={isRunning}
      output={terminal.output}
    >
      <TerminalHeader className="h-7 gap-2 border-none p-0">
        <TerminalTitle className="min-w-0 gap-[9px] font-mono text-[13px] text-oreo-on-inverse">
          <span title={terminal.command} className="truncate">
            $ {terminal.command}
          </span>
        </TerminalTitle>
        <TerminalActions>
          <TerminalStatus className="text-xs text-oreo-on-inverse">
            运行中…
          </TerminalStatus>
          <TerminalCopyButton
            aria-label="复制终端输出"
            className="size-6 text-oreo-on-inverse opacity-0 group-hover/terminal:opacity-100 hover:bg-oreo-on-inverse/10 hover:text-oreo-on-inverse focus-visible:opacity-100"
          />
          <Button
            aria-label={
              onOpenInRightPanel
                ? "在右栏打开终端"
                : expanded
                  ? "收起终端"
                  : "展开终端"
            }
            className="text-oreo-on-inverse hover:bg-oreo-on-inverse/10 hover:text-oreo-on-inverse"
            onClick={() =>
              onOpenInRightPanel
                ? onOpenInRightPanel(terminal.terminalId)
                : setExpanded(!expanded)
            }
            size="icon-xs"
            type="button"
            variant="ghost"
          >
            {expanded && !onOpenInRightPanel ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
          </Button>
        </TerminalActions>
      </TerminalHeader>
      <TerminalContent
        className={
          expanded
            ? "sl-code-scroll max-h-none p-0 text-xs"
            : "sl-code-scroll max-h-64 p-0 text-xs"
        }
      />
      {(typeof exitCode === "number" || terminal.durationLabel) && (
        <div className="font-mono text-[11px] leading-[14px] whitespace-pre-wrap text-oreo-on-inverse/70">
          {[
            typeof exitCode === "number" ? "exit " + exitCode : null,
            terminal.durationLabel,
          ]
            .filter(Boolean)
            .join("    ·    ")}
        </div>
      )}
    </Terminal>
  );
}
