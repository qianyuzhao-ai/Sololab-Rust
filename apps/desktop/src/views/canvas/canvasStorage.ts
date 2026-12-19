import { invoke } from "@tauri-apps/api/core";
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
type Project = { library: Library & { version: number }; boards: Record<string, StoredBoard> };
type Snapshot = { revision: string | null; project: Project | null };

function readScene(board: StoredBoard): Scene {
  const frames = frameRecords(board);
  const { drawings = [] } = board;
  validateDrawings(drawings, board.frames);
  return { frames, drawings };
}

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
      const raw = localStorage.getItem(key(id));
      const board = raw === null ? { version: 1, frames: [] } : JSON.parse(raw);
      readScene(board);
      return [id, board];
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
  for (const { id } of project.library.boards) readScene(project.boards[id]);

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
    scene(id: string) { return readScene(data.boards[id]); },
    saveScene(id: string, { frames, drawings }: Scene) {
      // Round-trip old records without evaluating their code or repacking their assets.
      const previous = data.boards[id];
      const board: StoredBoard = { ...previous, frames: [...frames] };
      previous.frames.forEach((record, index) => {
        if (Object.hasOwn(record, "react")) board.frames.splice(index, 0, record);
      });
      if (drawings.length) board.drawings = drawings;
      else delete board.drawings;
      if (workspaceId === null) localStorage.setItem(key(id), JSON.stringify(board));
      enqueue({ ...data, boards: { ...data.boards, [id]: board } });
    },
    saveLibrary(library: Library) {
      validateLibrary(library);
      const boards = Object.fromEntries(library.boards.map(({ id }) => [
        id, Object.hasOwn(data.boards, id) ? data.boards[id] : { version: 1, frames: [] },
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
