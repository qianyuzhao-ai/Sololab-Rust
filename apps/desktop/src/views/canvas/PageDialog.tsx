import { useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@sololab/ui";
import { maxSize, minSize, type Page } from "./model";

export function PageDialog({ page, editing, onClose, onSave }: {
  page: Page;
  editing: boolean;
  onClose: () => void;
  onSave: (page: Page) => void;
}) {
  const [draft, setDraft] = useState(page);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[min(640px,92vw)] max-w-none rounded-[18px] bg-oreo-base p-5">
        <div>
          <DialogTitle>{editing ? "编辑画板" : "新建画板"}</DialogTitle>
          <DialogDescription className="mt-2 text-xs">
            使用单文件 HTML，样式和脚本写在页面内。仅为可信页面开启脚本预览。
          </DialogDescription>
        </div>
        <form className="grid gap-4 text-xs" onSubmit={(event) => {
          event.preventDefault();
          onSave({ ...draft, name: draft.name.trim(), previewScripts: draft.previewScripts ?? false });
        }}>
          <div className="flex items-end gap-3">
            <label className="grid min-w-0 flex-1 gap-1.5">
              名称
              <Input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {(["width", "height"] as const).map((key) => (
              <label key={key} className="grid w-20 gap-1.5">
                {key === "width" ? "宽度" : "高度"}
                <Input type="number" required min={minSize} max={maxSize} value={draft[key] || ""}
                  onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })} />
              </label>
            ))}
          </div>
          <label className="grid gap-2">
            HTML 源码
            <textarea
              className="h-[38vh] resize-none rounded-lg border border-oreo-border bg-oreo-subtle p-3 font-mono text-xs leading-5 outline-none focus:border-oreo-border-focus"
              spellCheck={false} value={draft.html} placeholder="粘贴 HTML，或留空创建空白画板"
              onChange={(e) => setDraft({ ...draft, html: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="mr-auto flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={draft.previewScripts ?? false}
                onChange={(e) => setDraft({ ...draft, previewScripts: e.target.checked })} />
              在画布预览时运行内嵌脚本
            </label>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>取消</Button>
            <Button type="submit" size="sm" disabled={!draft.name.trim()}>{editing ? "保存" : "创建"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
