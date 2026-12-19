import { useRef, useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, Textarea } from "@sololab/ui";
import { localDay } from "./model";
import type { NotesStore } from "./store";

export default function Capture({ store, close }: { store: NotesStore; close: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const retry = useRef<{ day: string; capture: string; id: string } | null>(null);
  async function save() {
    if (busy || !text.trim()) return;
    const now = new Date();
    const stamp = now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const { day, capture, id } = retry.current ??= {
      day: localDay(now), capture: stamp + "  " + text.trim(), id: crypto.randomUUID(),
    };
    setBusy(true);
    try {
      await store.capture(day, capture, id);
      close();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return <Dialog open onOpenChange={v => { if (!v && !busy) close(); }}>
    <DialogContent>
      <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void save(); }}>
        <DialogHeader>
          <DialogTitle>快速捕获</DialogTitle>
          <DialogDescription>追加到今日笔记，保留当前页面。</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus size="lg" aria-label="随手记录" placeholder="记下此刻的想法…" value={text} disabled={busy}
          onChange={e => { retry.current = null; setText(e.target.value); }} onKeyDown={e => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault(); void save();
            }
          }} />
        {error && <p role="alert" className="text-ui text-status-error">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>取消</Button>
          <Button type="submit" disabled={busy || !text.trim()}>追加到今天</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
