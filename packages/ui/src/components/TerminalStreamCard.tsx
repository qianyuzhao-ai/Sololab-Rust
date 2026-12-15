import { useState } from "react";
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
} from "lucide-react";
import type { TerminalExitStatus } from "@sololab/shared-types";
import {
  Terminal,
  TerminalActions,
  TerminalContent,
  TerminalCopyButton,
  TerminalHeader,
  TerminalTitle,
} from "../ai-elements/terminal";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";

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
    exitCode === undefined && status !== "completed" && status !== "failed";
  const isFailed =
    (typeof exitCode === "number" && exitCode !== 0) || status === "failed";

  return (
    <Collapsible onOpenChange={setExpanded} open={expanded}>
      <Terminal
        autoScroll={true}
        isStreaming={isRunning}
        output={terminal.output || "等待命令流输出…"}
      >
        <TerminalHeader className={!expanded ? "border-b-0" : undefined}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            >
              <TerminalTitle className="min-w-0 flex-1 text-foreground">
                <code className="truncate font-mono text-xs font-medium">
                  {terminal.command}
                </code>
              </TerminalTitle>
              {expanded ? (
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
              )}
            </button>
          </CollapsibleTrigger>

          <TerminalActions className="shrink-0 tabular-nums">
            {isRunning ? (
              <Badge
                className="gap-1.5 rounded-[5px] bg-[var(--color-accent-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--color-text-code-accent)]"
                variant="secondary"
              >
                <span className="sl-streaming-dot" />
                <span>
                  运行中
                  {terminal.durationLabel ? ` · ${terminal.durationLabel}` : ""}
                </span>
              </Badge>
            ) : (
              <Badge
                className={
                  isFailed
                    ? "rounded-[5px] bg-[var(--color-status-danger-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--color-status-danger)]"
                    : "rounded-[5px] bg-[var(--color-status-ready-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--color-status-ready)]"
                }
                variant="secondary"
              >
                exit {exitCode ?? 0}
                {terminal.durationLabel ? ` · ${terminal.durationLabel}` : ""}
              </Badge>
            )}

            <TerminalCopyButton />

            {onOpenInRightPanel ? (
              <Button
                className="h-6 gap-1 px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
                onClick={() => onOpenInRightPanel(terminal.terminalId)}
                size="sm"
                type="button"
                variant="ghost"
              >
                <span>镜像到终端</span>
                <ArrowUpRightIcon className="size-3" />
              </Button>
            ) : null}
          </TerminalActions>
        </TerminalHeader>

        <CollapsibleContent>
          <TerminalContent className="max-h-48 text-muted-foreground" />
        </CollapsibleContent>
      </Terminal>
    </Collapsible>
  );
}
