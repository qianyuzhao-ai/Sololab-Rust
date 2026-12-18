import { useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@sololab/ui";

import type { Library, CanvasStorage } from "./canvasStorage";

export function useLibrary(storage: CanvasStorage) {
  const [data, setData] = useState<Library>(storage.library);
  const [error, setError] = useState("");
  const current = data.boards.find((item) => item.id === data.active)!;
  function persist(next: Library) {
    try {
      storage.saveLibrary(next);
      setData(next);
      setError("");
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  }
  return {
    current, boards: data.boards, persist, error, storage,
    disabled: storage.failed,
    css: Object.keys(current.tokens).length
      ? ":root:root{" + Object.entries(current.tokens).map(([key, value]) => key + ":" + value + " !important").join(";") + "}" : "",
  };
}

export function CreateCanvasDialog({ library, onClose }: {
  library: ReturnType<typeof useLibrary>;
  onClose: () => void;
}) {
  const { boards, current, persist } = library;
  const [name, setName] = useState(() => {
    let number = boards.length + 1;
    while (boards.some((board) => board.name === "画布 " + number)) number++;
    return "画布 " + number;
  });
  const trimmed = name.trim();
  const duplicate = boards.some((board) => board.name === trimmed);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[min(380px,92vw)] gap-4 rounded-[18px] bg-oreo-base p-5">
        <DialogTitle>新建画布</DialogTitle>
        <DialogDescription className="sr-only">输入画布名称，创建后自动切换到新画布。</DialogDescription>
        <form className="grid gap-4 text-xs" onSubmit={(event) => {
          event.preventDefault();
          if (!trimmed || duplicate || library.disabled) return;
          const board = { id: crypto.randomUUID(), name: trimmed, tokens: { ...current.tokens } };
          if (persist({ active: board.id, boards: [...boards, board] })) onClose();
        }}>
          <label className="grid gap-2">
            画布名称
            <Input required maxLength={48} value={name} onFocus={(event) => event.currentTarget.select()}
              aria-invalid={duplicate} onChange={(event) => setName(event.target.value)} />
          </label>
          {(duplicate || library.error) && (
            <p className="text-destructive" role="alert">{duplicate ? "已有同名画布，请换个名称。" : library.error}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>取消</Button>
            <Button type="submit" size="sm" disabled={!trimmed || duplicate || library.disabled}>创建画布</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
