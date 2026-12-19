import { useRef, useState } from "react";
import { FileUpIcon } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Input, Switch, Textarea,
} from "@sololab/ui";
import { defaultPage, maxSize, maxSource, minSize, type Frame, type Page } from "./model";

export function HtmlFrameDialog({ frame, onSave, onClose }: {
  frame?: Frame;
  onSave: (page: Page) => void;
  onClose: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const initial = frame ?? defaultPage;
  const [name, setName] = useState(initial.name);
  const [width, setWidth] = useState(String(initial.width));
  const [height, setHeight] = useState(String(initial.height));
  const [html, setHtml] = useState(initial.html);
  const [trusted, setTrusted] = useState(!!initial.previewScripts);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const sizeValid = [Number(width), Number(height)].every(
    (size) => Number.isInteger(size) && size >= minSize && size <= maxSize,
  );

  const valid = sizeValid && html.trim() && html.length <= maxSource;

  async function importFile(source: File) {
    setLoading(true);
    setError("");
    try {
      if (source.size > 4 * maxSource) throw Error("HTML 文件过大，请使用更小的单文件页面。");
      const text = await source.text();
      if (text.length > maxSource || !text.trim()) throw Error("HTML 内容为空或超过 524288 个字符。");
      setHtml(text);
      setTrusted(false);
      if (!name.trim()) setName(source.name.replace(/\.html?$/i, "").slice(0, 120));
    } catch (reason) {
      setError("无法导入文件。" + String(reason));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="lg">
        <form className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5 text-ui" onSubmit={(event) => {
          event.preventDefault();
          if (loading || !valid) return;
          onSave({
            name: name.trim() || frame?.name || "", width: Number(width), height: Number(height), html,
            previewScripts: trusted,
          });
        }}>
          <div className="grid gap-1 pr-8">
            <DialogTitle>{frame ? "编辑 HTML 原型" : "添加 HTML 原型"}</DialogTitle>
            <DialogDescription>粘贴或导入单文件 HTML。请将样式、脚本和图片内嵌到页面中。</DialogDescription>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="grid min-w-32 flex-1 gap-1.5">画板名称
              <Input maxLength={120} placeholder="未命名画板" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="grid w-24 gap-1.5">宽度 (px)
              <Input type="number" required min={minSize} max={maxSize} value={width} onChange={(e) => setWidth(e.target.value)} />
            </label>
            <label className="grid w-24 gap-1.5">高度 (px)
              <Input type="number" required min={minSize} max={maxSize} value={height} onChange={(e) => setHeight(e.target.value)} />
            </label>
          </div>
          {!sizeValid && <p role="alert" className="text-status-error">宽度和高度需为 100 至 4096 之间的整数。</p>}
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <span>HTML 源码</span>
              <Input hidden ref={file} type="file" accept=".html,.htm,text/html" onChange={(event) => {
                const source = event.target.files?.[0];
                if (source) void importFile(source);
                event.target.value = "";
              }} />
              <Button variant="ghost" size="sm" disabled={loading} onClick={() => file.current?.click()}>
                <FileUpIcon />导入文件
              </Button>
            </div>
            <div className="max-h-72 overflow-auto p-0.5">
              <Textarea aria-label="HTML 源码" required size="lg" rows={8} spellCheck={false} autoCapitalize="off"
                placeholder="<main>…</main>" value={html} disabled={loading}
                onChange={(e) => { setError(""); setHtml(e.target.value); }} />
            </div>
            {(error || html.length > maxSource) &&
              <p role="alert" className="text-status-error">{error || "HTML 不能超过 524288 个字符。"}</p>}
          </div>
          <label className="flex items-center justify-between gap-3">
            <span className="grid gap-1">信任并预览内嵌脚本
              <span className="text-caption text-content-secondary">关闭时仅在主动播放时运行脚本。请只播放可信的页面。</span>
            </span>
            <Switch aria-label="信任并预览内嵌脚本" checked={trusted} onChange={(e) => setTrusted(e.target.checked)} />
          </label>
          {frame?.shareId && <p className="text-caption text-content-secondary">修改源码会同步更新共享此页面的画板及其脚本预览设置。</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button type="submit" disabled={!valid || loading}>{frame ? "保存更改" : "添加到画布"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
