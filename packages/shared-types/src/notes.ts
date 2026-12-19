/** Persisted BlockNote data, without a runtime dependency on the editor. */
export interface NoteBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: NoteBlock[];
}

export interface NotePage {
  id: string;
  parentId: string | null;
  title: string;
  tags: string[];
  favorite: boolean;
  day: string | null;
  revision: number;
  updatedAt: string;
}

export interface NoteDocument extends NotePage {
  blocks: NoteBlock[];
}

export interface NoteReference {
  pageId: string;
  revision: number;
}

export interface NoteSuggestion {
  pageId: string;
  title: string;
  path: string;
  current?: boolean;
}

export interface NoteTask {
  pageId: string;
  blockId: string;
  text: string;
  checked: boolean;
  completedAt: string | null;
}

export interface NoteVersion {
  revision: number;
  title: string;
  author: string;
  updatedAt: string;
}

export type MemoryMode = "manual" | "review" | "auto";
export type NotePreferences = {
  startPage: "last" | "home" | "today";
  showBacklinks: boolean;
  recallMemory: boolean;
  extractMemory: boolean;
};
export type NotePreference = {
  [K in keyof NotePreferences]: { key: K; value: NotePreferences[K] };
}[keyof NotePreferences];

export interface NotesIndex extends NotePreferences {
  pages: NotePage[];
  links: { pageId: string; targetId: string }[];
  tasks: NoteTask[];
  trash: NotePage[];
  memoryMode: MemoryMode;
  suggestions: { id: string; title: string; text: string }[];
}

export type NoteSearchHit = { pageId: string; blockId: string | null };

type Write = { requestId: string };
type CurrentPage = Write & { id: string; revision: number };

// Keyed by the serde tag on sololab_protocol::notes::NoteRequest.
export interface NoteOperations {
  index: [unknown, NotesIndex];
  read: [{ id: string }, NoteDocument];
  search: [{ query: string }, NoteSearchHit[]];
  create: [Write & { title: string; parentId: string | null }, NoteDocument];
  save: [Write & { document: NoteDocument }, NoteDocument];
  saveCopy: [Write & { document: NoteDocument }, NoteDocument];
  storeImage: [{ data: string }, string];
  readImage: [{ id: string }, string];
  daily: [Write & { day: string; capture?: string }, NoteDocument];
  toggleTask: [CurrentPage & { blockId: string; checked: boolean }, NoteDocument];
  trash: [CurrentPage, null];
  restore: [Write & { id: string }, NoteDocument];
  history: [{ id: string }, NoteVersion[]];
  version: [{ id: string; revision: number }, NoteDocument];
  revert: [CurrentPage & { targetRevision: number }, NoteDocument];
  backup: [unknown, string];
  setPreference: [NotePreference, null];
  setMemoryMode: [{ mode: MemoryMode }, null];
  reviewMemory: [{ id: string; accept: boolean }, null];
}

export type NoteRequest = {
  [K in keyof NoteOperations]: { kind: K } & NoteOperations[K][0];
}[keyof NoteOperations];
