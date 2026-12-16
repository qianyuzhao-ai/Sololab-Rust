/**
 * Structural types matching Vercel `ai` UI contracts used by official AI Elements
 * without requiring the cloud runtime package in our pure-ACP workbench.
 */
export type UIMessageRole = "system" | "user" | "assistant";

export interface UIMessageTextPart {
  type: "text";
  text: string;
}

export interface FileUIPart {
  type: "file";
  url: string;
  mediaType: string;
  filename?: string;
}

export interface SourceDocumentUIPart {
  type: "source-document";
  sourceId: string;
  mediaType: string;
  title: string;
  filename?: string;
}

export interface UIMessage {
  id: string;
  role: UIMessageRole;
  parts: Array<UIMessageTextPart | FileUIPart | SourceDocumentUIPart>;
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
