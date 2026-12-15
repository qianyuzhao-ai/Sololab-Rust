/**
 * Structural types matching AI Elements' UI contracts without requiring
 * the cloud Vercel `ai` runtime package in our pure-ACP workbench.
 */
export type UIMessageRole = "system" | "user" | "assistant";

export interface UIMessageTextPart {
  type: "text";
  text: string;
}

export interface UIMessage {
  id: string;
  role: UIMessageRole;
  parts: Array<UIMessageTextPart | { type: string; [key: string]: unknown }>;
}

export type ToolUIState =
  | "input-streaming"
  | "input-available"
  | "approval-requested"
  | "approval-responded"
  | "output-available"
  | "output-error"
  | "output-denied";

export interface ToolUIPart {
  type: `tool-${string}`;
  toolCallId: string;
  state: ToolUIState;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

export interface DynamicToolUIPart {
  type: "dynamic-tool";
  toolName: string;
  toolCallId: string;
  state: ToolUIState;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

export interface LanguageModelUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
}
