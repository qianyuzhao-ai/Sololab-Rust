import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Plus } from "lucide-react";
import type { MemoryEntry, MemoryIndex, MemoryRequest, WorkspaceProject } from "@sololab/shared-types";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, NativeSelect, SearchField, SettingRow, SettingsGroup, Switch, Textarea,
} from "@sololab/ui";
import { memoryRequest } from "../../bridge/memory";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { memoryModeHelp, MemoryModePicker, MemorySuggestions, sourceLabel } from "./MemoryControls";

type Change = Exclude<MemoryRequest, { kind: "history" | "search" }>;
type Draft = Pick<MemoryEntry, "title" | "text" | "pinned" | "revision" | "projectId" | "source"> & { id?: string };

interface Props {
  projects: WorkspaceProject[];
  sessions: { id: string; acpSessionId: string; title: string }[];
  onSource: (id: string) => void;
}

export function MemorySettings({ projects, sessions, onSource }: Props) {
  const [scope, setScope] = useState("all");
  const [hits, setHits] = useState<string[]>([]);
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

  useEffect(() => {
    if (!query.trim()) { setHits([]); return; }
    let active = true;
    const timer = setTimeout(() => {
      void memoryRequest({ kind: "search", query }).then(ids => {
        if (active) setHits(ids);
      }).catch(e => { if (active) setError(String(e)); });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [query, index]);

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
        if (request.kind === "save" && scope !== "all") setScope(request.projectId || "global");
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
      setDraft({ title: "", text: "", pinned: false, revision: 0, projectId: scope === "all" || scope === "global" ? null : scope });
    }
  }

  const failure = error && <p role="alert" className="text-status-error wrap-anywhere">{error}</p>;
  if (!index) return failure ? <div>{failure}<Button onClick={() => void change({ kind: "index" })}>重试</Button></div>
    : <p role="status">正在读取记忆…</p>;

  const manual = index.memoryMode === "manual";
  const names = new Map(projects.map(p => [p.id, p.name]));
  for (const entry of [...index.items, ...index.suggestions]) {
    if (entry.projectId && !names.has(entry.projectId)) names.set(entry.projectId, "已移除的项目 · " + entry.projectId.slice(0, 8));
  }
  const scopeName = (id?: string | null) => id ? names.get(id) ?? "已移除的项目" : "全局";
  const options = [...names].map(([id, name]) => <option key={id} value={id}>{name}</option>);
  const byId = new Map(index.items.map(item => [item.id, item]));
  const items = (query.trim() ? hits.flatMap(id => byId.get(id) ?? []) : index.items)
    .filter(item => scope === "all" || (item.projectId ?? "global") === scope);
  const source = draft?.source;
  const oldId = versions[0]?.author.startsWith("agent:") ? versions[0].author.slice(6) : undefined;
  const sourceId = source?.sessionId ?? oldId;
  const session = sessions.find(s => s.id === sourceId)
    ?? sessions.find(s => !!source?.nativeSession && s.acpSessionId === source.nativeSession);

  return <div className="space-y-5">
    <SettingsGroup>
      <SettingRow label="自动召回" htmlFor="memory-recall"
        description="每轮提供适用的常驻记忆，不足 4 条时补充相关记忆。关闭后 Agent 无法读取记忆。">
        <Switch id="memory-recall" checked={index.recallMemory} aria-busy={busy}
          onChange={e => void change({ kind: "setRecall", enabled: e.currentTarget.checked })} />
      </SettingRow>
      <SettingRow label="记忆写入模式" description={memoryModeHelp[index.memoryMode]}>
        <MemoryModePicker value={index.memoryMode} busy={busy} onChange={mode => void change({ kind: "setMode", mode })} />
      </SettingRow>
      <SettingRow label="自动提炼" htmlFor="memory-extract"
        description={manual ? "手动模式下不提炼记忆。" : "回复完成后，在本机识别明确偏好和中英文纠错。项目中的纠错仅用于该项目。"}>
        <Switch id="memory-extract" checked={!manual && index.extractMemory} disabled={manual} aria-busy={busy}
          onChange={e => void change({ kind: "setExtract", enabled: e.currentTarget.checked })} />
      </SettingRow>
    </SettingsGroup>
    {!draft && failure}
    {!!index.suggestions.length && <section>
      <h2 className="font-medium">待确认的建议 · {index.suggestions.length}</h2>
      <div className="divide-y divide-line-subtle">
        <MemorySuggestions scopeName={scopeName} items={index.suggestions} busy={busy}
          onReview={(id, accept) => void change({ kind: "review", id, accept })} />
      </div>
    </section>}
    <section className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">已保存的记忆 · {items.length}</h2>
        <Button size="sm" disabled={busy} onClick={() => void edit()}><Plus />添加记忆</Button>
      </div>
      {(!!index.items.length || !!query) && <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 grow">
          <SearchField aria-label="搜索记忆" placeholder="搜索标题、标签和正文…" value={query} onValueChange={setQuery} />
        </div>
        <NativeSelect aria-label="筛选记忆范围" className="w-36" value={scope} onChange={e => setScope(e.target.value)}>
          <option value="all">全部范围</option>
          <option value="global">全局</option>
          {options}
        </NativeSelect>
      </div>}
      <div className="divide-y divide-line-subtle">
        {items.map(item => <article key={item.id} className="flex min-w-0 items-start gap-3 py-3">
          <div className="min-w-0 grow space-y-1 wrap-anywhere">
            <h3 className="text-ui font-medium">{item.title}</h3>
            <p className="line-clamp-3 select-text text-body whitespace-pre-wrap">{item.text}</p>
            <p className="text-caption text-content-secondary">
              {scopeName(item.projectId)} · {item.pinned ? "常驻" : "智能召回"} · {sourceLabel(item.source) || (item.author.startsWith("agent:") ? "Agent" : "本人")} · {new Date(item.updatedAt).toLocaleDateString("zh-CN")}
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
          else if (title.trim() && text.trim()) void change({ kind: "save", id, expectedRevision, title, text, pinned, projectId: draft.projectId });
        }}>
          <DialogHeader>
            <DialogTitle>{deleting ? "删除记忆？" : draft.id ? "编辑记忆" : "添加记忆"}</DialogTitle>
            <DialogDescription>{deleting ? "将删除这条记忆、所有历史版本及相关建议。原始会话和备份不受影响。" : "全局记忆适用于所有会话，项目记忆只在所选项目中生效。"}</DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 gap-4 overflow-y-auto p-1 -m-1" style={{ maxHeight: "58dvh" }}>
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
              <div className="flex items-center justify-between gap-2"><label htmlFor="memory-project">适用范围</label>
                <NativeSelect id="memory-project" className="w-40" value={draft.projectId ?? "global"}
                  onChange={e => setDraft({ ...draft, projectId: e.target.value === "global" ? null : e.target.value })}>
                  <option value="global">全局</option>
                  {options}
                </NativeSelect>
              </div>
              {sourceId && <div className="min-w-0 text-caption text-content-secondary wrap-anywhere">
                来源 · {sourceLabel(source) || "历史会话"} {source && new Date(source.capturedAt).toLocaleString("zh-CN")}
                {session ? <div><Button variant="link" size="sm" onClick={() => onSource(session.id)}>查看来源会话</Button> {session.title}</div>
                  : <p className="select-text">会话标识 {source?.nativeSession || sourceId}</p>}
              </div>}
              <div className="flex items-center justify-between gap-2"><label htmlFor="memory-pinned">常驻</label>
                <span className="grow text-caption text-content-secondary">{draft.pinned ? "每轮提供摘录" : "按相关性智能召回"}</span>
                <Switch id="memory-pinned" checked={draft.pinned} onChange={e => setDraft({ ...draft, pinned: e.target.checked })} />
              </div>
            </>}
            {failure}
          </div>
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
