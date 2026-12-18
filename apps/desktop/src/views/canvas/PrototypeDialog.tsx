import { useState } from "react";
import { GitForkIcon, LinkIcon, PlusIcon, XIcon } from "lucide-react";
import { Button, Dialog, DialogContent, DialogTitle, DialogDescription, Input } from "@sololab/ui";
import type { Frame } from "./model";
import { validLinks, validRoute, type Connection } from "./model";

export default function PrototypeDialog({ frames, frame, onClose, onSave }: {
  frames: Frame[];
  frame: Frame;
  onClose: () => void;
  onSave: (updated: Frame, action: "save" | "share" | "fork") => void;
}) {
  const [route, setRoute] = useState(frame.route ?? "");
  const [links, setLinks] = useState(frame.links ?? []);
  const [error, setError] = useState("");
  const others = frames.filter((item) => item.id !== frame.id);
  const peers = others.filter((item) => item.shareId && item.shareId === frame.shareId);
  function change(index: number, update: Partial<Connection>) {
    setLinks(links.map((link, i) => i === index ? { ...link, ...update } : link));
  }
  function save(action: "save" | "share" | "fork") {
    if (!validRoute(route)) return setError("起始路由以 # 开头，例如 #/settings");
    if (!validLinks(links)) return setError("请填写所有触发条件，最多 48 条连线");
    try {
      for (const link of links) {
        if (link.trigger === "hash") {
          if (!validRoute(link.selector)) throw Error();
        } else document.createDocumentFragment().querySelector(link.selector);
      }
    } catch { return setError("请检查 CSS 选择器或哈希路由格式"); }
    onSave({ ...frame, route, links }, action);
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[86vh] w-[min(660px,92vw)] max-w-none overflow-auto rounded-[18px] bg-oreo-base p-5">
        <DialogTitle>原型连线与状态</DialogTitle>
        <DialogDescription className="mt-2 break-all text-xs">播放「{frame.name}」时，按顺序匹配第一条连线。未匹配的交互交给页面处理。</DialogDescription>
        <div className="mt-4 grid gap-3 text-xs">
          <label className="grid gap-1.5">起始路由
            <Input placeholder="可选 · #/settings" value={route} onChange={(e) => setRoute(e.target.value.trim())} />
          </label>
          {links.map((link, index) => (
            <div key={index} className="grid grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)_5rem_2rem] items-center gap-2">
              <select aria-label="触发事件" className="h-8 rounded-lg bg-oreo-subtle px-1" value={link.trigger}
                onChange={(e) => change(index, { trigger: e.target.value as Connection["trigger"], selector: "" })}>
                <option value="click">点击</option><option value="submit">提交</option><option value="hash">路由</option>
              </select>
              <Input aria-label="触发条件" value={link.selector} placeholder={link.trigger === "hash" ? "#/done" : "CSS 选择器"}
                onChange={(e) => change(index, { selector: e.target.value })} />
              <select aria-label="目标画板" className="h-8 min-w-0 rounded-lg bg-oreo-subtle px-1" value={link.target}
                onChange={(e) => change(index, { target: e.target.value })}>
                {others.map((item) => <option key={item.id} value={item.id}>→ {item.name}</option>)}
              </select>
              <select aria-label="过渡" className="h-8 rounded-lg bg-oreo-subtle px-1" value={link.transition}
                onChange={(e) => change(index, { transition: e.target.value as Connection["transition"] })}>
                <option value="instant">即时</option><option value="fade">淡入</option><option value="slide">滑入</option>
              </select>
              <button aria-label="移除连线" className="canvas-action" onClick={() => setLinks(links.filter((_, i) => i !== index))}><XIcon /></button>
            </div>
          ))}
          <div className="flex items-center gap-3">
            <Button size="sm" variant="outline" disabled={!others.length || links.length >= 48}
              onClick={() => setLinks([...links, { trigger: "click", selector: "", target: others[0].id, transition: "instant" }])}>
              <PlusIcon />添加连线
            </Button>
            <span className="text-oreo-secondary">{others.length ? "例如 #next、.submit 或 form" : "请先创建另一个画板"}</span>
          </div>
          <div className="mt-1 grid gap-2 rounded-lg bg-oreo-subtle p-3">
            <p>{peers.length ? "共享源码 · " + peers.map((item) => item.name).join("、") : "独立源码"}</p>
            <p className="leading-5 text-oreo-secondary">状态画板共享页面源码和样式草稿，可使用不同尺寸、路由、Props 和主题。普通复制会生成独立方案。</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => save("share")}><LinkIcon />新建共享状态</Button>
              {peers.length > 0 && <Button variant="outline" size="sm" onClick={() => save("fork")}><GitForkIcon />分叉为独立方案</Button>}
            </div>
          </div>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>取消</Button>
            <Button size="sm" onClick={() => save("save")}>保存</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
