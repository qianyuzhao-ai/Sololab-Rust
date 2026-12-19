import Ansi from "ansi-to-react";
import { TerminalIcon } from "lucide-react";
import { memo, useEffect, useMemo, useRef } from "react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import { reviewReason } from "./message/adapters";
import { ExecutionRow } from "./message/ExecutionRow";
import { commandState, type TerminalLiveOutput } from "./message/results";
import { TextActions } from "./message/TextActions";

type CommandProps =
  | { tool: ToolCallSnapshot; terminal?: TerminalLiveOutput }
  | { tool?: undefined; terminal: TerminalLiveOutput };

export const TerminalStreamCard = memo(function TerminalStreamCard({
  terminal,
  tool,
  stopped,
  commandInput,
  review,
}: CommandProps & {
  stopped?: boolean;
  commandInput?: { command: string; cwd?: string };
  review?: string;
}) {
  const { status, label } = commandState(tool?.status, terminal?.exitStatus ?? tool?.exitStatus, stopped);
  const duration = tool?.durationMs;
  const output = terminal?.output || tool?.textOutput || "";
  const command = terminal?.command || commandInput?.command || tool?.title || "命令";

  return (
    <ExecutionRow
      icon={<TerminalIcon />}
      title={terminal?.command || tool?.title || command}
      detail={[review, label, duration != null && `${(duration / 1000).toFixed(1)}s`].filter(Boolean).join(" · ")}
      status={status}
    >
      {() => (
        <>
          {(commandInput?.cwd || tool?.cwd) && <code className="wrap-anywhere">{commandInput?.cwd || tool?.cwd}</code>}
          {review && tool?.autoReview?.trigger && <p>{reviewReason(tool.autoReview)}</p>}
          <CommandOutput command={command} output={output} running={status === "running"} />
        </>
      )}
    </ExecutionRow>
  );
});

const CommandOutput = memo(function CommandOutput({ command, output, running }: {
  command: string;
  output: string;
  running: boolean;
}) {
  const viewport = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  const wasRunning = useRef(false);
  const rendered = useMemo(() => (output ? <Ansi>{output}</Ansi> : null), [output]);

  useEffect(() => {
    const node = viewport.current;
    const shouldScroll = Boolean(node && follow.current && (running || wasRunning.current));
    wasRunning.current = running;
    if (!shouldScroll || !node) return;
    const frame = requestAnimationFrame(() => {
      if (follow.current) node.scrollTop = node.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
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
        {rendered ?? (running ? "等待输出…" : "暂无输出")}
        {running && <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-2 bg-content-primary motion-safe:animate-pulse" />}
      </pre>
    </div>
  );
});
