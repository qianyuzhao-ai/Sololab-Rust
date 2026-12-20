import type { PromptAttachment } from "@sololab/shared-types";
import type { PromptReferenceAction } from "@sololab/ui";
import type { InspectorTab, SessionViewModel } from "../stores/workbenchStore";

export interface BrowserChat {
  sessionId: string | null;
  readOnly: boolean;
  sessions: Record<string, SessionViewModel>;
  onCancel: (id: string) => Promise<void>;
  onReferences: (actions: PromptReferenceAction[]) => void;
}

export interface BrowserProps {
  chat: BrowserChat;
  tab: InspectorTab;
  workspaceId: string | null;
  workspaceName: string | null;
  newTabOnVisit: boolean;
  onNewBrowserTab: (url?: string, isolated?: boolean, fromLibrary?: number) => void;
  onInsertIntoChat: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
}

export interface BrowserActivityEntry {
  id: string;
  action: string;
  params: unknown;
  status: "running" | "ok" | "error";
  durationMs?: number;
  timestamp: number;
}

export interface BrowserConsoleEntry {
  id: string;
  level: string;
  text: string;
  timestamp: number;
}
