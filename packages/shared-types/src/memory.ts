export type MemoryMode = "manual" | "review" | "auto";

export interface MemoryEntry {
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
  suggestions: { id: string; title: string; text: string; action: "create" | "update" | "forget" }[];
}

export type MemoryRequest =
  | { kind: "index" }
  | { kind: "setMode"; mode: MemoryMode }
  | { kind: "setRecall" | "setExtract"; enabled: boolean }
  | { kind: "review"; id: string; accept: boolean }
  | { kind: "save"; id?: string; expectedRevision: number; title: string; text: string; pinned: boolean }
  | { kind: "forget"; id: string; expectedRevision: number }
  | { kind: "history"; id: string };
