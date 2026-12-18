import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, FileText, Plus, Search, Trash2, Undo2 } from "lucide-react";
import { cn, ScrollShadow } from "@sololab/ui";
import { pathTo, type Note, type Notes } from "../stores/useNotes";

const action = "grid size-6 shrink-0 cursor-pointer place-items-center rounded hover:bg-oreo-hover";
const label = "flex h-7 items-center justify-between pl-2.5 pr-1.5 text-xs text-oreo-tertiary";

export function NotesSidebar({ notes }: { notes: Notes }) {
  const { pages, visible, active, select, create, update } = notes;
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [trash, setTrash] = useState(false);
  const favorites = visible.filter((page) => page.favorite);
  const deleted = pages.filter((page) => page.deletedAt &&
    !pathTo(pages, page).slice(0, -1).some((ancestor) => ancestor.deletedAt));

  useEffect(() => {
    if (!active) return;
    const ancestors = pathTo(pages, active).slice(0, -1);
    setCollapsed((ids) => ids.filter((id) => !ancestors.some((page) => page.id === id)));
    setQuery("");
  }, [active?.id, active?.parentId]);

  function row(note: Note, depth = 0, flat = false): ReactNode {
    const children = flat ? [] : visible.filter((page) => page.parentId === note.id);
    const folded = collapsed.includes(note.id);
    const name = note.title.trim() || "无标题";
    return (
      <div key={note.id}>
        <div
          className={cn("group flex h-8 items-center rounded-oreo-control pr-1.5 text-[13px] hover:bg-oreo-hover",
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
        <input type="search" placeholder="搜索笔记标题" value={query} onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none" />
      </label>
      <ScrollShadow className="min-h-0 flex-1">
        {!query && favorites.length > 0 && (
          <section className="mb-4">
            <h3 className={label}>收藏</h3>
            {favorites.map((note) => row(note, 0, true))}
          </section>
        )}
        <h3 className={label}>
          {query ? "搜索结果" : "全部笔记"}
          <button className={action} disabled={!notes.loaded} title="新建笔记" onClick={() => create()}><Plus size={16} /></button>
        </h3>
        {query
          ? visible.filter((note) => (note.title || "无标题").toLowerCase().includes(query.trim().toLowerCase())).map((note) => row(note, 0, true))
          : visible.filter((note) => !note.parentId).map((note) => row(note))}
        {deleted.length > 0 && (
          <section className="mt-5">
            <button className={cn(label, "w-full cursor-pointer gap-2")} onClick={() => setTrash(!trash)} aria-expanded={trash}>
              <Trash2 size={14} /> 最近删除 <span className="ml-auto">{deleted.length}</span>
            </button>
            {trash && deleted.map((note) => (
              <div key={note.id} className="flex items-center px-2 text-[13px] text-oreo-secondary">
                <span className="flex-1 truncate">{note.title || "无标题"}</span>
                <button title="恢复笔记" className={action} onClick={() => {
                  update(note, { deletedAt: null }, true);
                  select(note.id);
                }}><Undo2 size={14} /></button>
              </div>
            ))}
          </section>
        )}
      </ScrollShadow>
    </div>
  );
}
