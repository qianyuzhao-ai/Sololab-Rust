import Ansi from "ansi-to-react";
import { TerminalIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import { ExecutionRow } from "./message/ExecutionRow";
import { commandState, type TerminalLiveOutput } from "./message/results";
import { TextActions } from "./message/TextActions";

type CommandProps =
  | { tool: ToolCallSnapshot; terminal?: TerminalLiveOutput }
  | { tool?: undefined; terminal: TerminalLiveOutput };

export function TerminalStreamCard({
  terminal,
  tool,
  stopped,
}: CommandProps & { stopped?: boolean }) {
  const { status, label } = commandState(tool?.status, terminal?.exitStatus, stopped);
  const duration = tool?.durationMs;
  const output = terminal?.output || tool?.textOutput || "";
  const command = terminal?.command || tool?.title || "命令";

  return (
    <ExecutionRow
      icon={<TerminalIcon />}
      title={command}
      detail={duration == null ? label : `${label} · ${(duration / 1000).toFixed(1)}s`}
      status={status}
    >
      <CommandOutput command={command} output={output} running={status === "running"} />
    </ExecutionRow>
  );
}

function CommandOutput({ command, output, running }: {
  command: string;
  output: string;
  running: boolean;
}) {
  const viewport = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  const wasRunning = useRef(false);
  useEffect(() => {
    const node = viewport.current;
    if (node && follow.current && (running || wasRunning.current)) {
      node.scrollTop = node.scrollHeight;
    }
    wasRunning.current = running;
  }, [output, running]);

  return (
    <div className="min-w-0 overflow-hidden rounded-card bg-surface-panel">
      <div className="flex min-h-control-md items-center gap-2 px-3 py-1">
        <code className="min-w-0 flex-1 font-mono text-caption wrap-anywhere text-content-primary">
          $ {command}
        </code>
        {output && <TextActions text={output} copyLabel="复制终端输出" />}
      </div>
      <pre
        ref={viewport}
        tabIndex={0}
        role="region"
        aria-label={`命令输出：${command}`}
        onScroll={({ currentTarget }) => {
          const { scrollHeight, clientHeight, scrollTop } = currentTarget;
          follow.current = scrollHeight - clientHeight - scrollTop <= 2;
        }}
        className="sl-code-scroll max-h-96 overflow-auto border-t border-line-subtle p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap wrap-anywhere text-content-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        {output ? <Ansi>{output}</Ansi> : running ? "等待输出…" : "暂无输出"}
        {running && <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-2 bg-content-primary motion-safe:animate-pulse" />}
      </pre>
    </div>
  );
}
