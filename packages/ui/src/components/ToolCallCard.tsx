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
  stopped?: boolean;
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
  stopped,
  onOpenTerminalInRightPanel,
}: ToolCallCardProps) {
  // Completed file changes with locations are rendered by Activity.
  if (terminal || toolCall.kind === "execute") {
    const resolvedTerminal: TerminalLiveOutput = {
      terminalId:
        terminal?.terminalId ?? toolCall.terminalId ?? toolCall.toolCallId,
      command: terminal?.command || toolCall.title || "命令",
      output: terminal?.output ?? toolCall.textOutput ?? "",
      exitStatus: terminal?.exitStatus,
      durationLabel:
        terminal?.durationLabel ??
        (toolCall.durationMs != null
          ? `${(toolCall.durationMs / 1000).toFixed(1)}s`
          : undefined),
    };
    return (
      <TerminalStreamCard
        onOpenInRightPanel={terminal ? onOpenTerminalInRightPanel : undefined}
        status={stopped ? "cancelled" : toolCall.status}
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
          <ToolCallDetails toolCall={toolCall} />
        </ToolContent>
      )}
    </Tool>
  );
}

export function ToolCallDetails({
  toolCall,
}: Pick<ToolCallCardProps, "toolCall">) {
  const isError =
    mapAcpStatusToAiElementState(toolCall.status) === "output-error";
  return (
    <>
      {toolCall.rawInput !== undefined && (
        <ToolInput input={toolCall.rawInput} />
      )}
      {Boolean(toolCall.textOutput) && (
        <ToolOutput
          errorText={isError ? (toolCall.textOutput ?? undefined) : undefined}
          output={isError ? undefined : toolCall.textOutput}
        />
      )}
    </>
  );
}
