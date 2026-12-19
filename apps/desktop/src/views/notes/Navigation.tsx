import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { NotePage, NotesIndex, NoteSearchHit } from "@sololab/shared-types";
import { ActionMenu, Badge, Button, NavigationItem, SearchField } from "@sololab/ui";
import {
  Archive, ArrowLeft, Brain, CalendarDays, ChevronDown, ChevronRight,
  Ellipsis, ListTodo, Plus, SquarePen, Star, Trash2, X,
} from "lucide-react";
import { PageIcon, Tool, type OpenPage, type ShowPanel } from "./controls";
import { localDay, pageName, type PageTree } from "./model";
import type { NotesStore } from "./store";

interface Props {
  compact: boolean;
  store: NotesStore;
  tree: PageTree;
  index: NotesIndex;
  active: string;
  query: string;
  setQuery: (q: string) => void;
  open: OpenPage;
  panel: ShowPanel;
  today: () => void;
  onCapture: () => void;
  onBack: () => void;
  close: () => void;
}

export function Navigation({
  compact, tree, index, active, query, setQuery, open, store, panel, today, onBack, onCapture, close,
}: Props) {
  const [hits, setHits] = useState<NoteSearchHit[]>([]);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLUListElement>(null);
  const favorites = index.pages.filter(p => p.favorite);
  const key = query.trim();
  const hidden = tree.ancestors(active).some(p => closed.has(p.id));
  const parentId = tree.byId.get(active)?.parentId;
  useEffect(() => {
    if (!key) return;
    let ignore = false;
    const timer = setTimeout(() => {
      void store.call({ kind: "search", query: key }).then(results => {
        if (!ignore) { setHits(results); setError(""); }
      }).catch(e => { if (!ignore) setError(String(e)); });
    }, 100);
    return () => { clearTimeout(timer); ignore = true; };
  }, [key, store, index]);

  useEffect(() => {
    if (key) return;
    setClosed(prev => {
      const next = new Set(prev);
      for (const p of tree.ancestors(active)) next.delete(p.id);
      return next;
    });
    const frame = requestAnimationFrame(() => list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [active, key, parentId]);

  function toggle(id: string) {
    setClosed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function item(page: NotePage, inTree = false, blockId?: string) {
    const selected = active === page.id && (inTree || key || (hidden && !page.day));
    return <NavigationItem key={page.id} variant="session" title={pageName(page)}
      aria-current={selected ? "page" : undefined} onClick={() => open(page.id, blockId)}>
      <PageIcon page={page} /><span className="cut">{pageName(page)}</span>
      {inTree && <span className="add-space" aria-hidden="true" />}
    </NavigationItem>;
  }

  function branch(page: NotePage, depth: number): React.ReactNode {
    const children = tree.childrenOf(page.id);
    const expanded = !closed.has(page.id);
    const Arrow = expanded ? ChevronDown : ChevronRight;
    return <li key={page.id}>
      <div className="page-row" style={{ "--depth": Math.min(depth, 5) } as CSSProperties}>
        {!!children.length && <div className="page-toggle">
          <Button variant="ghost" size="icon-sm" aria-expanded={expanded}
            aria-label={(expanded ? "收起" : "展开") + "「" + pageName(page) + "」的子页面"}
            onClick={() => toggle(page.id)}><Arrow aria-hidden="true" /></Button>
        </div>}
        {item(page, true)}
        <div className="page-add">
          <Tool small icon={Plus} label={"在「" + pageName(page) + "」下新建子页面"} onClick={() => panel("new", page.id)} />
        </div>
      </div>
      {!!children.length && expanded && <ul>{children.map(child => branch(child, depth + 1))}</ul>}
    </li>;
  }

  return <aside className="library" aria-label="笔记导航">
    <header className="bar library-head" data-tauri-drag-region>
      {!compact && <Tool label="返回工作台" icon={ArrowLeft} onClick={onBack} />}
      <strong>笔记</strong><span className="grow" data-tauri-drag-region />
      <Tool label="新建笔记" icon={Plus} onClick={() => panel("new")} />
      {compact && <Tool label="收起笔记导航" icon={X} onClick={close} />}
    </header>
    <div className="library-search">
      <SearchField autoFocus={compact} aria-label="搜索笔记" placeholder="搜索笔记和标签" value={query} onValueChange={setQuery} />
    </div>
    <nav className="nav" aria-label="笔记页面">
      {key ? <>
        <h3>搜索结果 · {hits.length}</h3>
        {hits.map(hit => {
          const page = tree.byId.get(hit.pageId);
          return page && item(page, false, hit.blockId ?? undefined);
        })}
        {error ? <p role="alert">{error}</p> : !hits.length && <p className="empty">没有匹配的笔记</p>}
      </> : <>
        <div className="shortcuts">
          <NavigationItem onClick={onCapture}><SquarePen />快速捕获</NavigationItem>
          <NavigationItem onClick={today} aria-current={hidden && active === "day-" + localDay() ? "page" : undefined}>
            <CalendarDays />今日笔记
          </NavigationItem>
          <NavigationItem aria-current={active === "tasks" ? "page" : undefined} onClick={() => open("tasks")}>
            <ListTodo />任务中心<span className="grow" /><Badge>{index.tasks.filter(t => !t.checked).length}</Badge>
          </NavigationItem>
          {!!index.suggestions.length && <NavigationItem onClick={() => panel("memory")}>
            <Brain />记忆建议<span className="grow" /><Badge>{index.suggestions.length}</Badge>
          </NavigationItem>}
        </div>
        {!!favorites.length && <><h3><Star />收藏</h3>{favorites.map(p => item(p))}</>}
        <h3 id="all-notes-pages">全部页面</h3>
        <ul ref={list} className="page-tree" aria-labelledby="all-notes-pages">
          {tree.childrenOf(null).map(p => branch(p, 0))}
        </ul>
      </>}
    </nav>
    <footer className="library-footer">
      <Button variant="ghost" size="sm" onClick={() => open("trash")}><Trash2 />回收站</Button>
      <ActionMenu align="end" items={[
        { label: "管理 Agent 记忆", icon: Brain, action: () => panel("memory") },
        { label: "备份笔记库", icon: Archive, action: () => panel("backup") },
      ]}>
        <Button aria-label="笔记库操作" variant="ghost" size="icon-sm"><Ellipsis /></Button>
      </ActionMenu>
    </footer>
  </aside>;
}
