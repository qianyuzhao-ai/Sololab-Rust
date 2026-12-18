import { invoke } from "@tauri-apps/api/core";
import { readFrames, writeFrames, type Frame } from "./model";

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

type StoredBoard = { version: number; frames: object[] };
type Project = { library: Library & { version: number }; boards: Record<string, StoredBoard> };
type Snapshot = { revision: string | null; project: Project | null };

function validateLibrary(data: Library) {
  if (!data.boards.some((b) => b.id === data.active) ||
    new Set(data.boards.map((b) => b.id)).size !== data.boards.length) throw Error("画布目录损坏");
  for (const board of data.boards) {
    if (typeof board.id !== "string" || !/^[\w-]+$/.test(board.id) || typeof board.name !== "string") {
      throw Error("无效的画布名称或 ID");
    }
    validateTokens(board.tokens);
  }
}

export type CanvasStorage = Awaited<ReturnType<typeof openCanvasStorage>>;

export async function openCanvasStorage(workspaceId: string | null, onError: (message: string) => void) {
  const root = `sololab:canvas:v1:${workspaceId === null ? "local" : "project:" + workspaceId}`;
  const key = (id: string) => id === "main" ? root : root + ":board:" + id;
  const index = root + ":library";
  const load = () => invoke<Snapshot>("load_project_canvas", { workspaceId });
  let { project, revision } = workspaceId === null ? { project: null, revision: null } : await load();

  // Only an absent project index permits an import. Corrupt files must never
  // be replaced with a stale WebView snapshot.
  if (!project) {
    const raw = localStorage.getItem(index);
    const library: Library = raw === null
      ? { active: "main", boards: [{ id: "main", name: "主画布", tokens: {} }] }
      : JSON.parse(raw);
    validateLibrary(library);
    const boards = Object.fromEntries(library.boards.map(({ id }) => {
      const raw = localStorage.getItem(key(id)) ?? writeFrames([]);
      readFrames(raw);
      return [id, JSON.parse(raw)];
    }));
    project = { library: { ...library, version: 1 }, boards };
    if (workspaceId !== null && (raw !== null || localStorage.getItem(root) !== null)) {
      const saved = await invoke<string>("save_project_canvas", { workspaceId, expected: null, project });
      const verified = await load();
      if (!verified.project || saved !== verified.revision) throw Error("画布迁移校验失败，已保留旧数据");
      project = verified.project;
      revision = verified.revision;
    }
  }
  validateLibrary(project.library);
  for (const { id } of project.library.boards) readFrames(JSON.stringify(project.boards[id]));

  let data = project;
  let failure: string | undefined;
  let pending = Promise.resolve();
  // Keep immutable snapshots in write order, including across board switches.
  function enqueue(next: Project) {
    if (failure) throw Error(failure);
    data = next;
    if (workspaceId === null) return;
    pending = pending.then(async () => {
      if (failure) return;
      revision = await invoke<string>("save_project_canvas", { workspaceId, expected: revision, project: next });
    }).catch((reason) => {
      failure = String(reason);
      onError(failure);
    });
  }

  return {
    get library() { return data.library; },
    get failed() { return !!failure; },
    frames(id: string) { return readFrames(JSON.stringify(data.boards[id])); },
    saveFrames(id: string, frames: Frame[]) {
      // Round-trip old records without evaluating their code or repacking their assets.
      const previous = data.boards[id];
      const saved: StoredBoard = JSON.parse(writeFrames(frames));
      previous.frames.forEach((record, index) => {
        if (Object.hasOwn(record, "react")) saved.frames.splice(index, 0, record);
      });
      const board = saved.frames.length === frames.length ? saved : { ...previous, ...saved };
      if (workspaceId === null) localStorage.setItem(key(id), JSON.stringify(board));
      enqueue({ ...data, boards: { ...data.boards, [id]: board } });
    },
    saveLibrary(library: Library) {
      validateLibrary(library);
      const boards = Object.fromEntries(library.boards.map(({ id }) => [
        id, Object.hasOwn(data.boards, id) ? data.boards[id] : JSON.parse(writeFrames([])),
      ]));
      if (workspaceId === null) {
        localStorage.setItem(index, JSON.stringify(library));
        for (const id of Object.keys(data.boards)) {
          if (!Object.hasOwn(boards, id)) localStorage.removeItem(key(id));
        }
      }
      enqueue({ library: { ...library, version: 1 }, boards });
    },
    async flush() {
      await pending;
      if (failure) throw Error(failure);
    },
  };
}
