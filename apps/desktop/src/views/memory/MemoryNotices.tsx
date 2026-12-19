import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Brain, X } from "lucide-react";
import type { MemoryNotice } from "@sololab/shared-types";
import { Button } from "@sololab/ui";
import { undoMemory } from "../../bridge/memory";
import { isTauriRuntime } from "../../bridge/tauriBridge";

const labels = { suggest: "待确认", create: "已记住", update: "已更新记忆", forget: "已删除记忆" };

export function MemoryNotices({ sessionId, onManage }: { sessionId?: string; onManage: () => void }) {
  const [queue, setQueue] = useState<MemoryNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ token: string; text: string }>();

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = listen<MemoryNotice>("sololab://memory-notice", ({ payload }) => {
      setQueue(items => [payload, ...items].slice(0, 30));
      const timer = setTimeout(() => {
        timers.delete(timer);
        setQueue(items => items.filter(item => item.token !== payload.token));
      }, 55_000);
      timers.add(timer);
    });
    return () => {
      void stop.then(unlisten => unlisten());
      timers.forEach(timer => clearTimeout(timer));
    };
  }, []);

  const active = queue.filter(item => item.sessionId === sessionId);
  const item = active[0];
  if (!item) return null;
  const error = failure?.token === item.token ? failure.text : "";
  const dismiss = () => setQueue(items => items.filter(row => row.token !== item.token));

  async function undo() {
    setBusy(true);
    try {
      await undoMemory(item.token);
      dismiss();
    } catch (e) {
      setFailure({ token: item.token, text: String(e) });
    } finally {
      setBusy(false);
    }
  }

  return <div role="status" className="fixed bottom-5 left-1/2 z-(--z-toast) flex max-w-2/3 -translate-x-1/2 items-center gap-2 rounded-panel border border-line bg-surface-raised px-4 py-2.5 text-ui shadow-floating">
    <Brain aria-hidden="true" className="size-icon-md shrink-0" />
    <span className="line-clamp-2 wrap-anywhere">{error || labels[item.action] + " · " + item.title}</span>
    {active.length > 1 && <span className="text-caption text-content-secondary">+{active.length - 1}</span>}
    <Button variant="link" size="xs" onClick={onManage}>管理记忆</Button>
    {!error && <Button variant="link" size="xs" disabled={busy} onClick={() => void undo()}>撤销</Button>}
    <Button variant="ghost" size="icon-xs" aria-label="关闭记忆提示" onClick={dismiss}><X aria-hidden="true" /></Button>
  </div>;
}
