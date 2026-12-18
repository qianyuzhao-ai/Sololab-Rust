import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { ChevronRight, FileText, Plus, Search, Trash2, Undo2 } from "lucide-react";
import { Button, cn, Dialog, DialogContent, DialogDescription, DialogTitle, ScrollShadow } from "@sololab/ui";
import type { Note, Notes } from "../stores/useNotes";
import { pathTo, searchNotes, type Placement } from "../stores/noteTree";

const action = "grid size-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-oreo-hover";
const label = "flex h-7 items-center justify-between pl-2.5 pr-1.5 text-xs text-oreo-tertiary";

export function NotesSidebar({ notes }: { notes: Notes }) {
  const { pages, visible, active, select, create, update } = notes;
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [trash, setTrash] = useState(false);
  const [dragId, setDragId] = useState("");
  const [drop, setDrop] = useState<{ id: string; placement: Placement }>();
  const [removing, setRemoving] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const results = query ? searchNotes(visible, query) : [];
  const favorites = visible.filter((page) => page.favorite);
  const deleted = pages.filter((page) => page.deletedAt &&
    !pathTo(pages, page).slice(0, -1).some((ancestor) => ancestor.deletedAt));

  useEffect(() => {
    if (!active) return;
    const ancestors = pathTo(pages, active).slice(0, -1);
    setCollapsed((ids) => ids.filter((id) => !ancestors.some((page) => page.id === id)));
    setQuery("");
  }, [active?.id, active?.parentId]);

  function resetDrag() {
    setDragId("");
    setDrop(undefined);
  }

  function destination(event: DragEvent<HTMLElement>, target: Note | null): Placement | undefined {
    if (!dragId || (target && pathTo(pages, target).some((item) => item.id === dragId))) return;
    if (!target) return "inside";
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    return ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "inside";
  }

  function dropHandlers(target: Note | null) {
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        const placement = destination(event, target);
        if (!placement) return setDrop(undefined);
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDrop({ id: target?.id ?? "root", placement });
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        event.preventDefault();
        const placement = destination(event, target);
        const source = visible.find((page) => page.id === dragId);
        resetDrag();
        if (!source || !placement) return;
        notes.move(source, target, placement);
        if (target && placement === "inside") setCollapsed((ids) => ids.filter((id) => id !== target.id));
      },
    };
  }

  async function confirmPurge(note: Note) {
    setBusy(true);
    try {
      await notes.purge(note);
      setRemoving(undefined);
    } catch (err) {
      setFailure(String(err));
    } finally {
      setBusy(false);
    }
  }

  function row(note: Note, depth = 0, flat = false): ReactNode {
    const children = flat ? [] : visible.filter((page) => page.parentId === note.id);
    const folded = collapsed.includes(note.id);
    const name = note.title.trim() || "无标题";
    return (
      <div key={note.id}>
        <div
          {...(flat ? {} : dropHandlers(note))}
          draggable={!flat}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-sololab-note", note.id);
            setDragId(note.id);
          }}
          onDragEnd={resetDrag}
          data-drop={!flat && drop?.id === note.id ? drop.placement : undefined}
          className={cn("sl-note-row group flex h-8 items-center rounded-oreo-control pr-1.5 text-[13px] hover:bg-oreo-hover",
            dragId === note.id && "opacity-40",
            active?.id === note.id ? "bg-oreo-subtle text-foreground" : "text-oreo-secondary")}
          style={{ paddingLeft: 6 + Math.min(depth, 6) * 14 }}
        >
          {children.length ? (
            <button className={action} aria-expanded={!folded} aria-label={folded ? "展开" : "收起"}
              onClick={() => setCollapsed(folded ? collapsed.filter((id) => id !== note.id) : [...collapsed, note.id])}>
              <ChevronRight size={15} className={folded ? "" : "rotate-90"} />
            </button>
          ) : <FileText className="mx-[5px] shrink-0" size={14} />}
          <button className="h-full min-w-0 flex-1 cursor-pointer truncate pl-1 text-left" title={name}
            onClick={() => select(note.id)}>{name}</button>
          <button className={cn(action, "opacity-0 group-hover:opacity-100 focus:opacity-100")}
            title="新建子页面" onClick={() => create(note.id)}><Plus size={15} /></button>
        </div>
        {!folded && children.map((child) => row(child, depth + 1))}
      </div>
    );
  }

  return (
    <div className="mr-3 flex min-h-0 flex-1 flex-col gap-3">
      <label className="flex h-8 shrink-0 items-center gap-2 rounded-oreo-control bg-oreo-subtle px-2.5 text-oreo-tertiary">
        <Search size={14} />
        <input id="note-search" type="search" placeholder="搜索标题或正文" aria-label="搜索笔记"
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
            if (event.key === "Enter" && !event.nativeEvent.isComposing && results[0]) {
              select(results[0].id);
              setQuery("");
            }
          }} value={query} onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none" />
      </label>
      <ScrollShadow className="min-h-0 flex-1">
        {!query && favorites.length > 0 && (
          <section className="mb-4">
            <h3 className={label}>收藏</h3>
            {favorites.map((note) => row(note, 0, true))}
          </section>
        )}
        <h3 {...dropHandlers(null)} className={cn(label, drop?.id === "root" && "rounded bg-oreo-hover")}>
          {dragId ? "移到顶层" : query ? "搜索结果" : "全部笔记"}
          <button className={action} disabled={!notes.loaded} title="新建笔记" onClick={() => create()}><Plus size={16} /></button>
        </h3>
        {query && !results.length && <p className="p-2 text-xs text-oreo-tertiary">没有匹配的笔记</p>}
        {query
          ? results.map((note) => row(note, 0, true))
          : visible.filter((note) => !note.parentId).map((note) => row(note))}
        <section className="mt-5">
          <button className={cn(label, "w-full cursor-pointer gap-2")} onClick={() => setTrash(!trash)} aria-expanded={trash}>
            <Trash2 size={14} /> 回收站 <span className="ml-auto">{deleted.length}</span>
          </button>
          {trash && !deleted.length && <p className="p-2 text-xs text-oreo-tertiary">回收站为空</p>}
          {trash && deleted.map((note) => (
            <div key={note.id} className="flex items-center px-2 text-[13px] text-oreo-secondary">
              <span className="flex-1 truncate">{note.title || "无标题"}</span>
              <button title="恢复笔记" className={action} onClick={() => {
                update(note, { deletedAt: null }, true);
                select(note.id);
              }}><Undo2 size={14} /></button>
              <button title="彻底删除" className={cn(action, "hover:text-destructive")} onClick={() => {
                setFailure("");
                setRemoving(note);
              }}><Trash2 size={14} /></button>
            </div>
          ))}
        </section>
      </ScrollShadow>
      {removing && (
        <Dialog open onOpenChange={(open) => { if (!open && !busy) setRemoving(undefined); }}>
          <DialogContent className="w-[420px] rounded-[18px] bg-oreo-base p-6">
            <DialogTitle>彻底删除笔记？</DialogTitle>
            <DialogDescription className="break-all">
              「{removing.title || "无标题"}」及其 {pages.filter((page) =>
                page !== removing && pathTo(pages, page).includes(removing)).length} 个子页面将被永久删除，无法恢复。
            </DialogDescription>
            {failure && <p role="alert" className="text-xs text-destructive">{failure}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRemoving(undefined)}>取消</Button>
              <Button size="sm" variant="destructive" disabled={busy || notes.saving}
                onClick={() => void confirmPurge(removing)}>彻底删除</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
