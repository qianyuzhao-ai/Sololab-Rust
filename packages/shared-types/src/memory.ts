export type MemoryMode = "manual" | "review" | "auto";

export interface MemorySource {
  kind: "tool" | "extraction" | "correction";
  sessionId: string;
  nativeSession?: string | null;
  capturedAt: string;
}

export interface MemoryNotice {
  token: string;
  title: string;
  sessionId: string;
  action: "create" | "update" | "forget" | "suggest";
}

export interface MemoryEntry {
  source?: MemorySource | null;
  projectId?: string | null;
  id: string;
  title: string;
  text: string;
  revision: number;
  pinned: boolean;
  tags: string[];
  updatedAt: string;
  author: string;
}

export interface MemoryIndex {
  items: MemoryEntry[];
  memoryMode: MemoryMode;
  recallMemory: boolean;
  extractMemory: boolean;
  suggestions: { projectId?: string | null; source?: MemorySource | null; id: string; title: string; text: string; action: "create" | "update" | "forget" }[];
}

export type MemoryRequest =
  | { kind: "index" }
  | { kind: "search"; query: string }
  | { kind: "setMode"; mode: MemoryMode }
  | { kind: "setRecall" | "setExtract"; enabled: boolean }
  | { kind: "review"; id: string; accept: boolean }
  | { kind: "save"; id?: string; projectId?: string | null; expectedRevision: number; title: string; text: string; pinned: boolean }
  | { kind: "forget"; id: string; expectedRevision: number }
  | { kind: "history"; id: string };
