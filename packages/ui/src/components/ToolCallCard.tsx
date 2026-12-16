import type { ToolCallSnapshot } from "@sololab/shared-types";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../ai-elements/tool";
import type { ToolUIState } from "../ai-elements/types";
import {
  TerminalStreamCard,
  type TerminalLiveOutput,
} from "./TerminalStreamCard";

export type { TerminalLiveOutput };

export interface ToolCallCardProps {
  toolCall: ToolCallSnapshot;
  terminal?: TerminalLiveOutput;
  onOpenTerminalInRightPanel?: (terminalId: string) => void;
}

function mapAcpStatusToAiElementState(status?: string | null): ToolUIState {
  switch (status) {
    case "completed":
      return "output-available";
    case "failed":
    case "error":
      return "output-error";
    case "pending":
      return "input-streaming";
    default:
      return "input-available";
  }
}

export function ToolCallCard({
  toolCall,
  terminal,
  onOpenTerminalInRightPanel,
}: ToolCallCardProps) {
  // Completed file changes with locations are rendered by Activity.
  if (terminal || toolCall.kind === "execute") {
    const resolvedTerminal: TerminalLiveOutput = terminal ?? {
      command: toolCall.title || "执行命令",
      cwd: toolCall.cwd,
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
      output: toolCall.textOutput || "",
      terminalId: toolCall.terminalId || toolCall.toolCallId,
    };
    return (
      <TerminalStreamCard
        onOpenInRightPanel={onOpenTerminalInRightPanel}
        status={toolCall.status}
        terminal={resolvedTerminal}
      />
    );
  }

  const state = mapAcpStatusToAiElementState(toolCall.status);
  const locationHint =
    toolCall.locations.length > 0
      ? ` · ${toolCall.locations[0].path}${toolCall.locations[0].line ? `:${toolCall.locations[0].line}` : ""}`
      : "";
  const title = `${toolCall.title || toolCall.kind || "工具调用"}${locationHint}`;
  const isError = state === "output-error";

  return (
    <Tool>
      <ToolHeader
        state={state}
        title={title}
        toolName={toolCall.kind || "mcp-tool"}
        type="dynamic-tool"
      />
      {(toolCall.rawInput !== undefined || Boolean(toolCall.textOutput)) && (
        <ToolContent>
          {toolCall.rawInput !== undefined && (
            <ToolInput input={toolCall.rawInput} />
          )}
          {Boolean(toolCall.textOutput) && (
            <ToolOutput
              errorText={
                isError ? (toolCall.textOutput ?? undefined) : undefined
              }
              output={isError ? undefined : toolCall.textOutput}
            />
          )}
        </ToolContent>
      )}
    </Tool>
  );
}
