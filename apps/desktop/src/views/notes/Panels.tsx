import { useEffect, useState, useSyncExternalStore } from "react";
import type { MemoryMode, NoteDocument, NoteVersion } from "@sololab/shared-types";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, NativeSelect, SegmentedControl,
} from "@sololab/ui";
import type { Panel } from "./controls";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { pageName, previewText, type PageTree } from "./model";
import type { NotesStore } from "./store";

interface Props {
  store: NotesStore;
  tree: PageTree;
  page?: NoteDocument;
  kind: Panel;
  parentId?: string;
  close: () => void;
}

export function Panels({ store, tree, page, kind, parentId, close }: Props) {
  const [value, setValue] = useState(kind === "tags" ? page!.tags.join(" ") : "");
  const [destination, setDestination] = useState(page?.parentId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState("");
  const [versions, setVersions] = useState<NoteVersion[]>([]);
  const [selected, select] = useState<NoteDocument>();
  const index = useSyncExternalStore(store.subscribe, store.index)!;
  const conflict = store.snapshot().conflict;
  const parent = parentId ? tree.byId.get(parentId) : null;
  const [title, description] = {
    new: parent ? ["新建子页面", "在「" + pageName(parent) + "」下创建页面。"] : ["新建笔记", "新页面会出现在「全部页面」的顶层。"],
    move: ["移动页面", "所有子页面会一起移动，已有的引用保持不变。"],
    tags: ["编辑标签", "用空格或逗号分隔，清空后保存可移除全部标签。"],
    trash: ["移入回收站", "这篇笔记和全部子页面会一起移入回收站，之后可以恢复。"],
    backup: ["备份笔记库", file
      ? isTauriRuntime() ? "已完成校验，备份文件保存在本机。" : "已完成校验。预览库及备份会在开发服务器关闭后清空。"
      : "创建一份独立的 SQLite 副本，包含笔记、本地图片和历史版本。"],
    conflict: ["笔记有不同版本", "两边的改动无法自动合并。另存草稿会创建新页面，保留原页和当前草稿。"],
    history: ["版本历史", "恢复标题、标签和正文。恢复前的内容仍可在历史版本中查看。"],
    memory: ["Agent 记忆", "此设置应用于「Agent 记忆」及其子页面。"],
  }[kind];

  useEffect(() => {
    if (kind !== "history" || !page) return;
    let ignore = false;
    void store.flush().then(() => store.call({ kind: "history", id: page.id })).then(items => {
      if (!ignore) setVersions(items);
    }).catch(e => setError(String(e)));
    return () => { ignore = true; };
  }, [kind, store, page?.id]);

  async function perform(fn: () => Promise<unknown>, done = true) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      if (done) close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  function save() {
    if (kind === "new") return store.create(value.trim(), parentId ?? null);
    if (kind === "trash") return store.trash();
    if (kind === "history" && selected) return store.revert(selected.revision);
    if (kind === "move") {
      store.edit({ parentId: destination || null });
    } else if (kind === "tags") {
      store.edit({ tags: [...new Set(value.trim().split(/[\s,，#]+/).filter(Boolean))] });
    }
    return store.flush();
  }

  async function configure(mode: MemoryMode) {
    await store.call({ kind: "setMemoryMode", mode });
    await store.refresh();
  }
  async function review(id: string, accept: boolean) {
    await store.flush();
    await store.call({ kind: "reviewMemory", id, accept });
    await store.externalChange();
  }

  const disabled = busy || (kind === "new" && !value.trim()) ||
    (kind === "move" && destination === (page?.parentId ?? "")) ||
    (kind === "history" && (!selected || selected.revision === page?.revision));

  return <Dialog open onOpenChange={v => { if (!v && !busy) close(); }}>
    <DialogContent size={kind === "history" || kind === "conflict" ? "lg" : "default"}>
      <form className="grid min-w-0 gap-4 wrap-anywhere" onSubmit={e => {
        e.preventDefault();
        if (!disabled && kind !== "memory" && kind !== "backup" && kind !== "conflict") void perform(save);
      }}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {kind === "conflict" && conflict && page && <div className="grid min-w-0 grid-cols-2 gap-3">
          {[page, conflict].map((doc, i) => <section key={i} className="min-w-0">
            <h3 className="mb-2 text-ui font-medium">{i ? "已保存的版本" : "本地草稿"}</h3>
            <div className="max-h-64 select-text overflow-auto rounded-control bg-surface-panel p-3 text-body whitespace-pre-wrap">
              <strong>{pageName(doc)}</strong>
              {!!doc.tags.length && <p>{doc.tags.map(t => "#" + t).join(" ")}</p>}
              <p>{previewText(doc.blocks, tree)}</p>
            </div>
          </section>)}
        </div>}
        {kind === "move" && <NativeSelect aria-label="上级页面" value={destination} onChange={e => setDestination(e.target.value)}>
          <option value="">顶层</option>
          {[...tree.byId.values()].filter(p => tree.canMove(page!.id, p.id)).map(p =>
            <option key={p.id} value={p.id}>{[...tree.ancestors(p.id), p].map(pageName).join(" / ")}</option>)}
        </NativeSelect>}
        {(kind === "new" || kind === "tags") && <Input autoFocus aria-label={kind === "new" ? "新笔记标题" : "标签"} value={value}
          placeholder={kind === "new" ? "笔记标题" : "读书 学习"} onChange={e => setValue(e.target.value)} />}
        {kind === "backup" && file && <p role="status" className="select-text rounded-control bg-surface-muted p-3 font-mono text-caption">{file}</p>}
        {kind === "history" && <>
          <NativeSelect aria-label="选择历史版本" value={selected?.revision ?? ""} disabled={busy}
            onChange={e => {
              const revision = Number(e.target.value);
              void perform(async () => select(await store.call({ kind: "version", id: page!.id, revision })), false);
            }}>
            <option disabled value="">选择要查看的版本</option>
            {versions.map(v => <option key={v.revision} value={v.revision}>
              {v.revision === page?.revision ? "当前 · " : ""}第 {v.revision} 版 · {new Date(v.updatedAt).toLocaleString("zh-CN")} · {v.author.startsWith("agent:") ? "Agent" : v.author === "restore" ? "恢复" : "本人"}
            </option>)}
          </NativeSelect>
          {selected && <div className="max-h-64 overflow-y-auto rounded-control bg-surface-panel p-4 text-body whitespace-pre-wrap">
            <h3 className="mb-3 font-semibold">{pageName(selected)}</h3>{previewText(selected.blocks, tree)}
          </div>}
        </>}
        {kind === "memory" && <>
          <SegmentedControl label="记忆写入模式" value={index.memoryMode}
            options={[["manual","手动"],["review","半自动"],["auto","自动"]]}
            onValueChange={mode => void perform(() => configure(mode), false)} />
          <p className="text-ui text-content-secondary">
            {{ manual: "由你亲自记录，Agent 可以查阅记忆。", review: "Agent 提出建议，由你确认后写入。", auto: "允许 Agent 直接写入，之后可以从版本历史恢复。" }[index.memoryMode]}
          </p>
          {!!index.suggestions.length && <div className="grid max-h-64 gap-3 overflow-y-auto">
            {index.suggestions.map(s => <section key={s.id} className="grid gap-2 border-t border-line-subtle pt-3">
              <strong className="text-ui">{s.title}</strong>
              <p className="text-body whitespace-pre-wrap">{s.text}</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void perform(() => review(s.id, false), false)}>忽略</Button>
                <Button size="sm" disabled={busy} onClick={() => void perform(() => review(s.id, true), false)}>接受建议</Button>
              </div>
            </section>)}
          </div>}
        </>}
        {error && <p role="alert" className="text-ui text-status-error">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>{kind === "memory" || file ? "完成" : "取消"}</Button>
          {kind === "backup" && !file && <Button disabled={busy} onClick={() => void perform(async () => {
            await store.flush();
            setFile(await store.call({ kind: "backup" }));
          }, false)}>创建备份</Button>}
          {kind === "conflict" && <>
            <Button disabled={busy} variant="destructive" onClick={() => void perform(store.reload)}>放弃草稿并读取最新版本</Button>
            <Button disabled={busy} onClick={() => void perform(store.saveCopy)}>另存草稿</Button>
          </>}
          {kind !== "backup" && kind !== "memory" && kind !== "conflict" && <Button type="submit" disabled={disabled}
            variant={kind === "trash" ? "destructive" : "default"}>
            {{ new: "创建", move: "移动", tags: "保存", trash: "移入回收站", history: "恢复此版本" }[kind]}
          </Button>}
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
