import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { frameRecords, type Frame } from "./model";
import { validateDrawings, type Drawing, type Scene } from "./drawing";

export interface Board {
  id: string;
  name: string;
  tokens: Record<string, string>;
}
export interface Library { active: string; boards: Board[] }

export function validateTokens(value: unknown): asserts value is Board["tokens"] {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 100 ||
    !Object.entries(value).every(([name, v]) => /^--[\w-]{1,64}$/.test(name) &&
      typeof v === "string" && !!v.trim() && v.length <= 160 && !/[;{}<>\\]|url\s*\(|\/\*/i.test(v))) {
    throw Error("请用 JSON 对象填写 CSS 变量，例如 { \"--brand\": \"#285cf6\" }");
  }
}

type StoredBoard = { version: number; frames: Frame[]; drawings?: Drawing[] };
type Collection = { library: Library & { version: number }; boards: Record<string, StoredBoard> };
type Snapshot = { revision: string; data: Collection };
type LegacySource = { sourceId: string; data: Collection | null; error: string | null };
type OpenResult = { snapshot: Snapshot | null; legacy: LegacySource[] };
type Change =
  | { kind: "initialize"; data: Collection }
  | { kind: "library"; library: Collection["library"] }
  | { kind: "scene"; id: string; board: StoredBoard };

const browserKey = "sololab:canvas:v2";
const emptyBoard = (): StoredBoard => ({ version: 1, frames: [] });
const initialLibrary = (): Library => ({
  active: "main", boards: [{ id: "main", name: "主画布", tokens: {} }],
});

function readScene(board: StoredBoard): Scene {
  const frames = frameRecords(board);
  const { drawings = [] } = board;
  validateDrawings(drawings, board.frames);
  return { frames, drawings };
}

function validateLibrary(data: Library) {
  if (!Array.isArray(data?.boards) || !data.boards.some((b) => b.id === data.active) ||
    new Set(data.boards.map((b) => b.id)).size !== data.boards.length) throw Error("画布列表损坏");
  for (const board of data.boards) {
    if (typeof board.id !== "string" || !/^[\w-]{1,128}$/.test(board.id) ||
      typeof board.name !== "string" || !board.name.trim()) throw Error("无效的画布名称或 ID");
    validateTokens(board.tokens);
  }
}

function validateCollection(data: Collection) {
  if (data?.library?.version !== 1) throw Error("无法读取画布库版本");
  validateLibrary(data.library);
  if (Object.keys(data.boards).length !== data.library.boards.length) throw Error("画布列表与内容不一致");
  for (const { id } of data.library.boards) {
    if (!Object.hasOwn(data.boards, id)) throw Error("缺少画布内容");
    readScene(data.boards[id]);
  }
}

function webViewBackup(root: string): Collection | null {
  const raw = localStorage.getItem(root + ":library");
  if (raw === null && localStorage.getItem(root) === null) return null;
  const library: Library = raw === null ? initialLibrary() : JSON.parse(raw);
  validateLibrary(library);
  const boards = Object.fromEntries(library.boards.map(({ id }) => {
    const raw = localStorage.getItem(id === "main" ? root : root + ":board:" + id);
    // v1 didn't persist a document until its first edit.
    return [id, raw === null ? emptyBoard() : JSON.parse(raw)];
  }));
  return { library: { ...library, version: 1 }, boards };
}

export class LegacyImportError extends Error {}

// This is the only place that knows about workspace-scoped v1 WebView keys.
// Prefer the old project files over a stale WebView copy of the same source.
function migrate(sources: LegacySource[], skipUnreadable: boolean): Collection {
  const files = new Map(sources.map((s) => [s.sourceId, s]));
  const ids = new Set(files.keys());
  for (let i = 0; i < localStorage.length; i++) {
    const match = /^sololab:canvas:v1:project:([\w-]+)(?::library)?$/.exec(localStorage.key(i) ?? "");
    if (match) ids.add(match[1]);
  }
  const names = new Set<string>();
  const documents = new Map<string, StoredBoard>();
  const boards: Board[] = [];
  const errors: string[] = [];
  let active = "";
  for (const sourceId of [null, ...ids]) {
    try {
      const source = sourceId === null ? undefined : files.get(sourceId);
      if (source && !source.data) throw Error(source.error || "缺少旧版画布内容");
      const data = source ? source.data : webViewBackup(
        sourceId === null ? "sololab:canvas:v1:local" : "sololab:canvas:v1:project:" + sourceId,
      );
      if (!data) continue;
      validateCollection(data);
      const first = !boards.length;
      for (const board of data.library.boards) {
        const id = documents.has(board.id) ? crypto.randomUUID() : board.id;
        const base = board.name.trim();
        let name = base;
        for (let n = 2; names.has(name); n++) name = base + "（" + n + "）";
        names.add(name);
        boards.push({ id, name, tokens: board.tokens });
        const doc = data.boards[board.id];
        documents.set(id, sourceId === null ? doc : {
          ...doc, frames: doc.frames.map((frame) => Object.hasOwn(frame, "react")
            ? frame : { ...frame, previewScripts: false }),
        });
        if (first && board.id === data.library.active) active = id;
      }
    } catch (reason) {
      errors.push(reason instanceof Error ? reason.message : String(reason));
    }
  }
  if (errors.length && !skipUnreadable) {
    throw new LegacyImportError(errors.length + " 份旧存档无法读取，原件已保留。" + errors[0] +
      "。可修复后重新加载，也可跳过这些存档。跳过后不会再自动导入。");
  }
  if (!boards.length) return { library: { ...initialLibrary(), version: 1 }, boards: { main: emptyBoard() } };
  return { library: { version: 1, active, boards }, boards: Object.fromEntries(documents) };
}

const load = () => invoke<OpenResult>("load_canvas_library");
const save = (expected: string | null, change: Change) =>
  invoke<string>("save_canvas_library", { expected, change });

// A closed tab can still be importing or saving when the user reopens it.
let lastOperation = Promise.resolve();

function serialize<T>(operation: () => Promise<T>) {
  const result = lastOperation.then(operation);
  lastOperation = result.then(() => {}, () => {});
  return result;
}

async function openDesktop(skipUnreadable: boolean) {
  const { snapshot, legacy } = await load();
  if (snapshot) return snapshot;
  const data = migrate(legacy, skipUnreadable);
  const revision = await save(null, { kind: "initialize", data });
  const verified = (await load()).snapshot;
  if (!verified || verified.revision !== revision) throw Error("画布导入校验失败，已保留旧数据");
  return verified;
}

export type CanvasStorage = Awaited<ReturnType<typeof openCanvasStorage>>;

export async function openCanvasStorage(onError: (message: string) => void, skipUnreadable = false) {
  const desktop = isTauriRuntime();
  let data: Collection;
  let revision: string | null = null;
  let raw: string | null = null;
  if (desktop) {
    ({ data, revision } = await serialize(() => openDesktop(skipUnreadable)));
  } else {
    raw = localStorage.getItem(browserKey);
    data = raw === null ? migrate([], skipUnreadable) : JSON.parse(raw);
  }
  validateCollection(data);
  if (!desktop && raw === null) {
    raw = JSON.stringify(data);
    localStorage.setItem(browserKey, raw);
  }
  let failure: string | undefined;
  let pending = Promise.resolve();
  function fail(reason: unknown) {
    failure = reason instanceof Error ? reason.message : String(reason);
    onError(failure);
  }
  function enqueue(next: Collection, change: Change) {
    if (failure) throw Error(failure);
    if (!desktop) {
      try {
        if (localStorage.getItem(browserKey) !== raw) throw Error("画布已在其他窗口更新，请重新加载");
        const text = JSON.stringify(next);
        localStorage.setItem(browserKey, text);
        raw = text;
      } catch (error) {
        fail(error);
        throw error;
      }
    } else {
      // Each edit captures its target, even if the user immediately switches boards.
      pending = serialize(async () => {
        if (!failure) revision = await save(revision, change);
      }).catch(fail);
    }
    data = next;
  }

  return {
    get library() { return data.library; },
    get failed() { return !!failure; },
    scene(id: string) { return readScene(data.boards[id]); },
    saveScene(id: string, { frames, drawings }: Scene) {
      if (id !== data.library.active) throw Error("当前画布已切换");
      // Round-trip old records without evaluating their code or repacking their assets.
      const previous = data.boards[id];
      const board: StoredBoard = { ...previous, frames: [...frames] };
      previous.frames.forEach((record, index) => {
        if (Object.hasOwn(record, "react")) board.frames.splice(index, 0, record);
      });
      if (drawings.length) board.drawings = drawings;
      else delete board.drawings;
      enqueue({ ...data, boards: { ...data.boards, [id]: board } }, { kind: "scene", id, board });
    },
    saveLibrary(next: Library) {
      validateLibrary(next);
      const library = { ...next, version: 1 };
      const boards = Object.fromEntries(library.boards.map(({ id }) => [
        id, Object.hasOwn(data.boards, id) ? data.boards[id] : emptyBoard(),
      ]));
      enqueue({ library, boards }, { kind: "library", library });
    },
    async flush() {
      await pending;
      if (failure) throw Error(failure);
    },
  };
}
