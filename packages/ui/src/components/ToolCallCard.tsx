import type { ToolCallSnapshot } from "@sololab/shared-types";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../ai-elements/tool";
import type { ToolUIState } from "../ai-elements/types";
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
  onJumpToDiff,
  onOpenTerminalInRightPanel,
}: ToolCallCardProps) {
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
        additions={toolCall.additions}
        autoApproved={Boolean(toolCall.autoReview?.approved)}
        changeId={toolCall.fileChangeId}
        deletions={toolCall.deletions}
        filePath={path}
        onJumpToDiff={onJumpToDiff}
        status={toolCall.status}
      />
    );
  }

  // 2. Shell Command / Terminal Execution -> Official AI Elements <Terminal> card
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

  // 3. Generic / MCP Tool Call -> Official AI Elements <Tool> + Shiki <CodeBlock>
  const state = mapAcpStatusToAiElementState(toolCall.status);
  const locationHint =
    toolCall.locations.length > 0
      ? ` · ${toolCall.locations[0].path}${toolCall.locations[0].line ? `:${toolCall.locations[0].line}` : ""}`
      : "";
  const title = `${toolCall.title || toolCall.kind || "工具调用"}${locationHint}`;
  const isError = state === "output-error";

  return (
    <Tool defaultOpen={false}>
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
              errorText={isError ? (toolCall.textOutput ?? undefined) : undefined}
              output={isError ? undefined : toolCall.textOutput}
            />
          )}
        </ToolContent>
      )}
    </Tool>
  );
}
