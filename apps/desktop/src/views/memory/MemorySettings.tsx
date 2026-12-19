import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Plus } from "lucide-react";
import type { MemoryEntry, MemoryIndex, MemoryRequest } from "@sololab/shared-types";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, NativeSelect, SearchField, SettingRow, SettingsGroup, Switch, Textarea,
} from "@sololab/ui";
import { memoryRequest } from "../../bridge/memory";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { memoryModeHelp, MemoryModePicker, MemorySuggestions } from "./MemoryControls";

type Change = Exclude<MemoryRequest, { kind: "history" }>;
type Draft = Pick<MemoryEntry, "title" | "text" | "pinned" | "revision"> & { id?: string };

export function MemorySettings() {
  const [index, setIndex] = useState<MemoryIndex>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [deleting, setDeleting] = useState(false);
  const [versions, setVersions] = useState<MemoryEntry[]>([]);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const next = await memoryRequest({ kind: "index" });
      if (current === generation.current) setIndex(next);
    } catch (e) {
      if (current === generation.current) setError(String(e));
    }
  }, []);

  useEffect(() => {
    const listener = isTauriRuntime() ? listen("sololab://memory-changed", refresh) : undefined;
    void refresh();
    return () => { void listener?.then(unlisten => unlisten()); };
  }, [refresh]);

  async function change(request: Change) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await memoryRequest(request);
      ++generation.current;
      setIndex(next);
      if (request.kind === "save" || request.kind === "forget") {
        setDraft(undefined);
        setQuery("");
      }
    } catch (e) {
      setError(String(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function edit(entry?: MemoryEntry) {
    setError("");
    setDeleting(false);
    setVersions([]);
    if (entry) {
      setBusy(true);
      try {
        const history = await memoryRequest({ kind: "history", id: entry.id });
        if (!history.length) throw Error("记忆已删除，请重新选择。");
        setVersions(history);
        setDraft(history[0]);
      } catch (e) {
        setError(String(e));
        await refresh();
      } finally {
        setBusy(false);
      }
    } else {
      setDraft({ title: "", text: "", pinned: false, revision: 0 });
    }
  }

  const failure = error && <p role="alert" className="text-status-error wrap-anywhere">{error}</p>;
  if (!index) return failure ? <div>{failure}<Button onClick={() => void change({ kind: "index" })}>重试</Button></div>
    : <p role="status">正在读取记忆…</p>;

  const manual = index.memoryMode === "manual";
  const items = index.items.filter(item =>
    [item.title, item.text, ...item.tags].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));

  return <div className="space-y-5">
    <SettingsGroup>
      <SettingRow label="自动召回" htmlFor="memory-recall"
        description="每轮最多提供 4 条摘录，优先提供常驻记忆。关闭后 Agent 也无法通过工具读取记忆。">
        <Switch id="memory-recall" checked={index.recallMemory} aria-busy={busy}
          onChange={e => void change({ kind: "setRecall", enabled: e.currentTarget.checked })} />
      </SettingRow>
      <SettingRow label="记忆写入模式" description={memoryModeHelp[index.memoryMode]}>
        <MemoryModePicker value={index.memoryMode} busy={busy} onChange={mode => void change({ kind: "setMode", mode })} />
      </SettingRow>
      <SettingRow label="自动提炼" htmlFor="memory-extract"
        description={manual ? "手动模式下不提炼记忆。" : "回复完成后，在本机从「请记住」「我习惯」等表述中提取长期偏好。"}>
        <Switch id="memory-extract" checked={!manual && index.extractMemory} disabled={manual} aria-busy={busy}
          onChange={e => void change({ kind: "setExtract", enabled: e.currentTarget.checked })} />
      </SettingRow>
    </SettingsGroup>
    {!draft && failure}
    {!!index.suggestions.length && <section>
      <h2 className="font-medium">待确认的建议 · {index.suggestions.length}</h2>
      <div className="divide-y divide-line-subtle">
        <MemorySuggestions items={index.suggestions} busy={busy}
          onReview={(id, accept) => void change({ kind: "review", id, accept })} />
      </div>
    </section>}
    <section className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">已保存的记忆 · {index.items.length}</h2>
        <Button size="sm" disabled={busy} onClick={() => void edit()}><Plus />添加记忆</Button>
      </div>
      {(!!index.items.length || !!query) && <SearchField aria-label="搜索记忆" placeholder="搜索标题和内容…" value={query} onValueChange={setQuery} />}
      <div className="divide-y divide-line-subtle">
        {items.map(item => <article key={item.id} className="flex min-w-0 items-start gap-3 py-3">
          <div className="min-w-0 grow space-y-1 wrap-anywhere">
            <h3 className="text-ui font-medium">{item.title}</h3>
            <p className="line-clamp-3 select-text text-body whitespace-pre-wrap">{item.text}</p>
            <p className="text-caption text-content-secondary">
              {item.pinned ? "常驻" : "相关时使用"} · {item.author.startsWith("agent:") ? "Agent" : "本人"} · {new Date(item.updatedAt).toLocaleDateString()}
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void edit(item)}>编辑</Button>
        </article>)}
      </div>
      {!items.length && <p className="text-caption text-content-secondary">{index.items.length ? "没有匹配的记忆。" : "还没有记忆。可以添加一条希望 Agent 记住的偏好。"}</p>}
    </section>
    {isTauriRuntime() && <SettingsGroup>
      <SettingRow label="本地记忆库" description="记忆、版本历史和设置保存在 memory 文件夹中。">
        <Button size="sm" variant="outline" onClick={() => void invoke("open_memory_folder").catch(e => setError(String(e)))}>打开文件夹</Button>
      </SettingRow>
    </SettingsGroup>}
    {draft && <Dialog open onOpenChange={open => { if (!open && !busy) { setDraft(undefined); setError(""); } }}>
      <DialogContent>
        <form className="grid min-w-0 gap-4 wrap-anywhere" onSubmit={e => {
          e.preventDefault();
          const { id, revision: expectedRevision, title, text, pinned } = draft;
          if (deleting && id) void change({ kind: "forget", id, expectedRevision });
          else if (title.trim() && text.trim()) void change({ kind: "save", id, expectedRevision, title, text, pinned });
        }}>
          <DialogHeader>
            <DialogTitle>{deleting ? "删除记忆？" : draft.id ? "编辑记忆" : "添加记忆"}</DialogTitle>
            <DialogDescription>{deleting ? "将删除这条记忆、所有历史版本及相关建议。原始会话和备份不受影响。" : "所有项目和会话共用本机的记忆库。"}</DialogDescription>
          </DialogHeader>
          {deleting ? <p>{draft.title}</p> : <>
            {versions.length > 1 && <NativeSelect aria-label="载入历史版本" defaultValue="" onChange={e => {
              const version = versions[Number(e.currentTarget.value)];
              if (version) setDraft({ ...version, revision: draft.revision });
            }}>
              <option value="" disabled>载入历史版本，保存后生效</option>
              {versions.map((v, i) => <option key={v.revision} value={i}>第 {v.revision} 版 · {new Date(v.updatedAt).toLocaleString()}</option>)}
            </NativeSelect>}
            <div className="grid min-w-0 gap-2">
              <label htmlFor="memory-title">标题</label>
              <Input id="memory-title" autoFocus value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
            </div>
            <div className="grid min-w-0 gap-2">
              <label htmlFor="memory-body">记忆内容</label>
              <div className="max-h-48 overflow-y-auto p-1 -m-1">
                <Textarea id="memory-body" size="lg" value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} />
              </div>
            </div>
            <SettingRow label="常驻" htmlFor="memory-pinned" description="优先提供给 Agent，即使当前消息没有提到相关内容。">
              <Switch id="memory-pinned" checked={draft.pinned} onChange={e => setDraft({ ...draft, pinned: e.target.checked })} />
            </SettingRow>
          </>}
          {failure}
          <DialogFooter>
            {draft.id && !deleting && <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => setDeleting(true)}>删除记忆</Button>}
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              if (deleting) setDeleting(false);
              else { setDraft(undefined); setError(""); }
            }}>取消</Button>
            <Button type="submit" variant={deleting ? "destructive" : "default"}
              disabled={busy || (!deleting && (!draft.title.trim() || !draft.text.trim()))}>{deleting ? "确认删除" : "保存"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>}
  </div>;
}
