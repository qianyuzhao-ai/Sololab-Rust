import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from "@sololab/ui";
import { proposals } from "./reactPatch";
import type { ReactPreview, ReactBundle } from "./model";

interface Review { token: string; diff: string; merged: string[] }
export interface Applied { undo: string; bundle: ReactBundle }

export default function ReactReview({ workspaceId, preview, onClose, onApply }: {
  workspaceId: string;
  preview: ReactPreview;
  onClose: () => void;
  onApply: (result: Applied) => void;
}) {
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    async function prepare() {
      try {
        const result = await invoke<Review>("review_canvas_changes", {
          workspaceId, source: preview.source, proposals: proposals(preview),
        });
        if (!cancelled) setReview(result);
      } catch (reason) { if (!cancelled) setError(String(reason)); }
    }
    void prepare();
    return () => { cancelled = true; };
  }, [workspaceId, preview]);

  async function apply() {
    if (!review || busy) return;
    setBusy(true);
    try {
      const result = await invoke<Applied>("apply_canvas_changes", { workspaceId, token: review.token });
      onApply(result);
    } catch (reason) {
      setError(String(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!busy && !open) onClose(); }}>
      <DialogContent showCloseButton={!busy} className="max-h-[88vh] w-[min(840px,94vw)] max-w-none overflow-auto rounded-[18px] bg-oreo-base p-5">
        <DialogTitle>审查项目修改</DialogTitle>
        <DialogDescription className="mt-2 text-xs leading-5">
          将先在副本中运行项目的 Vite 构建。同步会影响所有复用这些组件、类和变量的页面。画板参数和预览标记不会写入项目。
        </DialogDescription>
        {review?.merged.length ? <p className="mt-2 text-xs">已合并项目中的其他修改 · {review.merged.join("、")}</p> : null}
        {review ? (
          <pre className="my-4 max-h-[50vh] overflow-auto rounded-lg bg-oreo-subtle py-3 font-mono text-xs leading-5">
            {review.diff.split("\n").map((line, index) => (
              <span key={index} className={"block min-w-max px-3 " + (line.startsWith("+") ? "bg-green-500/10 text-green-700 dark:text-green-300" :
                line.startsWith("-") ? "bg-red-500/10 text-red-700 dark:text-red-300" : "text-oreo-secondary")}>{line || " "}</span>
            ))}
          </pre>
        ) : !error && <p className="py-6 text-xs">正在对比画板和项目…</p>}
        {error && <p role="alert" className="my-3 whitespace-pre-wrap break-all text-xs text-destructive">{error}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>返回画布</Button>
          <Button size="sm" disabled={!review || !!error || busy} onClick={apply}>{busy ? "正在构建并同步…" : "确认同步到项目"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
