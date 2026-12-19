import { useState } from "react";
import { Button, DialogDescription, DialogFooter, DialogTitle, Input } from "@sololab/ui";

import type { Board, CanvasStorage, Library } from "./canvasStorage";

export function useLibrary(storage: CanvasStorage) {
  const [data, setData] = useState<Library>(storage.library);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const current = data.boards.find((item) => item.id === data.active)!;
  async function persist(next: Library) {
    if (saving || storage.failed) return false;
    setSaving(true);
    try {
      storage.saveLibrary(next);
      // Keep the current scene on screen until its last stroke and the list
      // change have both been committed, even when the disk is slow.
      await storage.flush();
      setData(next);
      setError("");
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    } finally {
      setSaving(false);
    }
  }
  return {
    current, boards: data.boards, persist, error, storage, saving,
    disabled: saving || storage.failed,
    css: Object.keys(current.tokens).length
      ? ":root:root{" + Object.entries(current.tokens).map(([key, value]) => key + ":" + value + " !important").join(";") + "}" : "",
  };
}

export type BoardAction = { kind: "create" } | { kind: "rename" | "delete"; board: Board };

function nextName(boards: Board[]) {
  let number = boards.length + 1;
  while (boards.some((board) => board.name === "画布 " + number)) number++;
  return "画布 " + number;
}

export function BoardForm({ library, action, onBack, onClose }: {
  library: ReturnType<typeof useLibrary>;
  action: BoardAction;
  onBack: (changed?: boolean) => void;
  onClose: () => void;
}) {
  const { boards, current, persist } = library;
  const [name, setName] = useState(() => action.kind === "create" ? nextName(boards) : action.board.name);
  if (action.kind === "delete") {
    const target = action.board;
    return (
      <>
        <DialogTitle>删除画布？</DialogTitle>
        <DialogDescription className="min-w-0">
          <span className="break-all">「{target.name}」</span>中的图形、文字和 HTML 原型都会被删除。此操作无法撤销。
        </DialogDescription>
        <DialogFooter>
          <Button autoFocus type="button" variant="ghost" size="sm" disabled={library.saving} onClick={() => onBack()}>取消</Button>
          <Button type="button" variant="destructive" size="sm" disabled={library.disabled || boards.length < 2}
            onClick={async () => {
              const remaining = boards.filter((item) => item.id !== target.id);
              const active = current.id === target.id ? remaining[0].id : current.id;
              if (await persist({ active, boards: remaining })) onBack(true);
            }}>删除画布</Button>
        </DialogFooter>
      </>
    );
  }

  const trimmed = name.trim();
  const editing = action.kind === "rename" ? action.board : undefined;
  const duplicate = boards.some((board) => board.id !== editing?.id && board.name === trimmed);
  const invalid = !trimmed || duplicate || trimmed === editing?.name || library.disabled;
  return (
    <>
      <DialogTitle>{editing ? "重命名画布" : "新建画布"}</DialogTitle>
      <DialogDescription visuallyHidden>{editing ? "修改画布名称，内容保持不变。" : "输入画布名称，创建后自动切换到新画布。"}</DialogDescription>
      <form className="grid gap-4 text-caption" onSubmit={async (event) => {
        event.preventDefault();
        if (invalid) return;
        if (editing) {
          const renamed = boards.map((b) => b.id === editing.id ? { ...b, name: trimmed } : b);
          if (await persist({ active: current.id, boards: renamed })) onBack(true);
        } else {
          const board = { id: crypto.randomUUID(), name: trimmed, tokens: {} };
          if (await persist({ active: board.id, boards: [...boards, board] })) onClose();
        }
      }}>
        <label className="grid gap-2">
          画布名称
          <Input autoFocus required maxLength={48} value={name} readOnly={library.saving} onFocus={(event) => event.currentTarget.select()}
            aria-invalid={duplicate} onChange={(event) => setName(event.target.value)} />
        </label>
        {duplicate && <p className="text-status-error" role="alert">已有同名画布，请换个名称。</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" disabled={library.saving} onClick={() => onBack()}>取消</Button>
          <Button type="submit" size="sm" disabled={invalid}>{editing ? "保存名称" : "创建画布"}</Button>
        </DialogFooter>
      </form>
    </>
  );
}
