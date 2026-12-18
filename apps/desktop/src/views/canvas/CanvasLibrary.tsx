import { useState } from "react";
import { ChevronDownIcon, LayersIcon, PlusIcon } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@sololab/ui";

export interface Board {
  id: string;
  name: string;
  tokens: Record<string, string>;
}
interface Library { active: string; boards: Board[] }

function validateTokens(value: unknown): asserts value is Board["tokens"] {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 100 ||
    !Object.entries(value).every(([name, v]) => /^--[\w-]{1,64}$/.test(name) &&
      typeof v === "string" && !!v.trim() && v.length <= 160 && !/[;{}<>\\]|url\s*\(|\/\*/i.test(v))) {
    throw Error("请用 JSON 对象填写 CSS 变量，例如 { \"--brand\": \"#285cf6\" }");
  }
}

export function useLibrary(workspaceId: string | null) {
  const root = `sololab:canvas:v1:${workspaceId === null ? "local" : "project:" + workspaceId}`;
  const key = root + ":library";
  const [error, setError] = useState("");
  const [initial] = useState(() => {
    const first = { id: "main", name: "主画布", tokens: {} };
    const fallback = { active: first.id, boards: [first] };
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return { data: fallback };
      const data: Library = JSON.parse(raw);
      if (!data.boards.some((b) => b.id === data.active) ||
        new Set(data.boards.map((b) => b.id)).size !== data.boards.length) throw Error();
      for (const board of data.boards) {
        if (!/^[\w-]+$/.test(board.id) || typeof board.name !== "string") throw Error();
        validateTokens(board.tokens);
      }
      return { data };
    } catch {
      return { data: fallback, failed: true };
    }
  });
  const [data, setData] = useState<Library>(initial.data);
  const current = data.boards.find((item) => item.id === data.active)!;
  function persist(next: Library) {
    if (initial.failed) return false;
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setData(next);
      setError("");
      return true;
    } catch {
      setError("无法保存画布目录，请检查本机存储空间。");
      return false;
    }
  }
  function removeCurrent() {
    if (current.id === "main") return false;
    const boards = data.boards.filter((b) => b.id !== current.id);
    if (!boards.length || !persist({ boards, active: boards[0].id })) return false;
    try {
      localStorage.removeItem(root + ":board:" + current.id);
    } catch {
      setError("画布已从目录移除，本地存储未能清理。");
    }
    return true;
  }
  return {
    removeCurrent, current, boards: data.boards, persist, disabled: initial.failed,
    error: initial.failed ? "无法读取画布目录，已保留原始数据。" : error,
    storageKey: current.id === "main" ? root : root + ":board:" + current.id,
    css: Object.keys(current.tokens).length
      ? ":root:root{" + Object.entries(current.tokens).map(([key, value]) => key + ":" + value + " !important").join(";") + "}" : "",
  };
}

export function LibraryControl({ library, blocked, onOpenChange }: {
  library: ReturnType<typeof useLibrary>; blocked: boolean; onOpenChange: (open: boolean) => void;
}) {
  const { current, boards, persist } = library;
  const [draft, setDraft] = useState<Board>();
  const [confirm, setConfirm] = useState(false);
  const [tokens, setTokens] = useState("");
  const [error, setError] = useState("");
  function edit(board: Board) {
    onOpenChange(true);
    setConfirm(false);
    setDraft(board);
    setTokens(JSON.stringify(board.tokens, null, 2));
    setError("");
  }
  function close() {
    setDraft(undefined);
    onOpenChange(false);
  }
  const creating = draft && !draft.id;
  return (
    <>
      <button type="button" disabled={blocked || library.disabled} aria-label="管理画布" title={current.name + " · 管理画布与设计变量"}
        className="canvas-action max-w-32 gap-1 px-1.5" onClick={() => edit(current)}>
        <LayersIcon className="shrink-0" /><span className="truncate">{current.name}</span><ChevronDownIcon className="shrink-0" />
      </button>
      {draft && <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
        <DialogContent className="max-h-[88vh] w-[min(500px,92vw)] overflow-auto rounded-[18px] bg-oreo-base p-5">
          <DialogTitle>项目画布</DialogTitle>
          <DialogDescription className="mt-2 text-xs">每张画布单独保存方案和设计变量。切换后，对话工具会使用当前画布。</DialogDescription>
          <div className="my-4 flex flex-wrap gap-1.5">
            {boards.map((board) => <Button key={board.id} size="sm" variant={board.id === current.id ? "secondary" : "outline"}
              onClick={() => { if (persist({ boards, active: board.id })) close(); }}>{board.name}</Button>)}
            <Button size="sm" variant="ghost" onClick={() => edit({ id: "", name: "画布 " + (boards.length + 1), tokens: current.tokens })}>
              <PlusIcon />新建画布
            </Button>
          </div>
          <form className="grid gap-3 text-xs" onSubmit={(e) => {
            e.preventDefault();
            try {
              const parsed: unknown = JSON.parse(tokens);
              validateTokens(parsed);
              const name = draft.name.trim();
              if (!name || boards.some((b) => b.id !== draft.id && b.name === name)) throw Error("请填写不重复的画布名称");
              const board = { id: draft.id || crypto.randomUUID(), name, tokens: parsed };
              if (persist({ active: board.id, boards: creating ? [...boards, board] : boards.map((b) => b.id === board.id ? board : b) })) close();
            } catch (reason) { setError(reason instanceof SyntaxError ? "设计变量的 JSON 格式有误" : String(reason)); }
          }}>
            <label className="grid gap-1.5">画布名称<Input required maxLength={48} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="grid gap-1.5">设计变量 · JSON
              <textarea aria-label="设计变量 · JSON" className="h-32 rounded-lg bg-oreo-subtle p-3 font-mono" value={tokens} onChange={(e) => setTokens(e.target.value)} />
            </label>
            <p className="text-oreo-secondary">例如 {"{\"--brand\": \"#285cf6\"}"}，在 HTML 和组件中使用 var(--brand)。只作用于当前画布。</p>
            {(error || library.error) && <p role="alert" className="text-destructive">{error || library.error}</p>}
            {!creating && current.id !== "main" && (
              <div className="flex flex-wrap items-center gap-2">
                {confirm && <span>将删除「{current.name}」及其中所有画板，无法撤销。</span>}
                <button type="button" className="text-destructive" onClick={() => {
                  if (!confirm) setConfirm(true);
                  else if (library.removeCurrent()) close();
                }}>{confirm ? "确认删除" : "删除当前画布"}</button>
              </div>
            )}
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" size="sm" onClick={close}>取消</Button>
              <Button type="submit" size="sm">{creating ? "创建画布" : "保存"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>}
    </>
  );
}
