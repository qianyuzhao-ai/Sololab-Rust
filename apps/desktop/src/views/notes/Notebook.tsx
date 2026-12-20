import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { NotesIndex } from "@sololab/shared-types";
import { Button, NavigationItem, SegmentedControl } from "@sololab/ui";
import {
  ArrowUpRight, CalendarDays, Check, CircleAlert, Maximize2, NotebookPen,
  PanelLeft, Plus, RotateCcw, Square, SquareCheck,
} from "lucide-react";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { Navigation } from "./Navigation";
import { PageEditor } from "./PageEditor";
import { Panels } from "./Panels";
import { PageIcon, Tool, type OpenPage, type Panel, type ShowPanel } from "./controls";
import { pageName, pageTree, type PageTree } from "./model";
import type { NotesStore } from "./store";
import "./notes.css";

interface Props {
  store: NotesStore;
  space: boolean;
  onCapture: () => void;
  onExpand: () => void;
  onWorkbench: () => void;
  onBack: () => void;
}

// Store operations surface their failures next to the retained draft.
const run = (action: Promise<unknown>) => { void action.catch(() => {}); };

function Tasks({ store, tree, index, open }: { store: NotesStore; tree: PageTree; index: NotesIndex; open: OpenPage }) {
  const [which, setWhich] = useState<"all" | "todo" | "done">("all");
  const groups = new Map<string, NotesIndex["tasks"]>();
  for (const task of index.tasks) {
    if (which !== "all" && task.checked !== (which === "done")) continue;
    const items = groups.get(task.pageId) ?? [];
    items.push(task);
    groups.set(task.pageId, items);
  }
  return <article className="task-list">
    <h1>任务中心</h1>
    <SegmentedControl label="筛选任务" value={which} onValueChange={setWhich}
      options={[["all", "全部"], ["todo", "未完成"], ["done", "已完成"]]} />
    {!groups.size && <p className="empty">这里暂时没有任务。在笔记里输入「/」添加待办事项。</p>}
    {Array.from(groups, ([id, items]) => {
      const page = tree.byId.get(id);
      return page && <section key={id}>
        <h3>{pageName(page)}</h3>
        {items.map(task => {
          const text = task.text || "未命名任务";
          return <div className="task" key={task.blockId}>
            <Button variant="ghost" size="icon" role="checkbox" aria-checked={task.checked} aria-label={text}
              onClick={() => run(store.toggle(task, page))}>{task.checked ? <SquareCheck /> : <Square />}</Button>
            <a href={"#note-" + id} onClick={e => { e.preventDefault(); open(id, task.blockId); }}>
              {task.checked ? <s>{text}</s> : text}<ArrowUpRight aria-hidden="true" /></a>
          </div>;
        })}
      </section>;
    })}
  </article>;
}

export default function Notebook({ store, space, onCapture, onExpand, onWorkbench, onBack }: Props) {
  const { current, index, location, dirty, busy, conflict, error, editorKey } = useSyncExternalStore(store.subscribe, store.snapshot);
  const [query, filter] = useState("");
  const [dialog, setDialog] = useState<{ kind: Panel; parentId?: string }>();
  const [nav, setNav] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (space) return;
    const observer = new ResizeObserver(([entry]) => {
      // Allow 248px for the library and at least 320px for the compact editor.
      setWide(entry.contentRect.width >= 248 + 320);
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, [space]);
  const docked = space || wide;
  const navOpen = docked ? nav : drawer;
  const toggleNav = () => docked ? setNav(v => !v) : setDrawer(v => !v);
  const active = location?.id ?? "";
  const tree = useMemo(() => pageTree(index?.pages.map(p => p.id === current?.id
    ? { ...p, title: current.title, favorite: current.favorite, parentId: current.parentId } : p) ?? []),
    [index, current?.id, current?.title, current?.favorite, current?.parentId]);

  useEffect(() => { setDrawer(false); }, [docked]);
  useEffect(() => {
    if (!drawer || docked || dialog) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) setDrawer(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [drawer, docked, dialog]);

  const open: OpenPage = (id, blockId) => {
    setDrawer(false);
    filter("");
    run(store.open(id, blockId));
  };
  const today = () => { setDrawer(false); run(store.today()); };
  const panel: ShowPanel = (kind, parentId) => {
    setDrawer(false);
    setDialog({ kind, parentId });
  };
  const saveState = <span className="save" role="status">
    {error ? <><CircleAlert />{dirty ? "未保存" : "操作失败"}</> :
      dirty ? "保存中…" : <><Check />{isTauriRuntime() ? "已保存" : "临时预览"}</>}
  </span>;
  const recent = index?.pages.filter(p => p.id !== "journal")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5) ?? [];

  return <div ref={root} className="sl-notes" data-docked={docked} data-compact={!space} data-navigation={navOpen}>
    {index && navOpen && <Navigation compact={!space} drawer={!docked} {...{ store, tree, index, active, query, open, panel, today, onCapture, onBack }}
      close={toggleNav} setQuery={filter} />}
    <div className="note-viewport" inert={!docked && navOpen}>
      {error && <div className="note-error" role="alert">
        <span>{error}</span>
        {dirty && <Button size="sm" variant="outline" onClick={() => run(store.saveCopy())}>另存草稿</Button>}
        {conflict
          ? <Button size="sm" variant="outline" onClick={() => panel("conflict")}>查看冲突</Button>
          : <Button size="sm" variant="outline" onClick={() => run(dirty ? store.flush() : location ? store.reload() : store.load())}>重试</Button>}
      </div>}
      {!index || !location ? <div className="note-home">
        {!error && <p>正在打开笔记…</p>}
        {space && <Button variant="ghost" onClick={onBack}>返回工作台</Button>}
      </div> : current ?
        <PageEditor key={editorKey} page={current} compact={!space} jump={location}
          {...{ store, tree, open, panel, onExpand, onWorkbench, navOpen, toggleNav, saveState }}
          search={q => { filter(q); if (docked) setNav(true); else setDrawer(true); }} />
        : <main className="paper">
          <header className="bar" data-tauri-drag-region>
            <Tool icon={PanelLeft} label="切换笔记导航" pressed={navOpen} onClick={toggleNav} />
            <strong>{active === "tasks" ? "任务中心" : active === "trash" ? "回收站" : "笔记"}</strong>
            <span className="grow" data-tauri-drag-region />
            {!space && <Tool icon={Maximize2} label="回到独立笔记空间" onClick={onExpand} />}
          </header>
          <div className="reading">
            {active === "tasks" ? <Tasks {...{ store, tree, index, open }} /> :
              active === "trash" ? <article className="task-list">
                <h1>回收站</h1>
                {!index.trash.length && <p className="empty">回收站是空的。</p>}
                {index.trash.map(p => <div className="task" key={p.id}>
                  <PageIcon page={p} /><span className="cut grow">{pageName(p)}</span>
                  <Button variant="ghost" size="sm" onClick={() => run(store.restore(p.id))}><RotateCcw />恢复</Button>
                </div>)}
              </article> :
              <div className="note-home">
                <NotebookPen aria-hidden="true" />
                <h1>{recent.length ? "最近编辑" : "开始写笔记"}</h1>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => panel("new")}><Plus />新建页面</Button>
                  <Button variant="outline" onClick={today}><CalendarDays />打开今日笔记</Button>
                </div>
                {!!recent.length && <div className="mt-3 w-full">{recent.map(p => <NavigationItem key={p.id} onClick={() => open(p.id)}>
                  <PageIcon page={p} /><span className="cut">{pageName(p)}</span>
                </NavigationItem>)}</div>}
                {!isTauriRuntime() && <p className="text-caption text-content-secondary">临时预览，关闭开发服务器后数据会清空。</p>}
              </div>}
          </div>
        </main>}
      {busy && <span className="sr-only" role="status">正在处理笔记</span>}
    </div>
    {!docked && navOpen && <div className="note-scrim" aria-hidden="true" onClick={() => setDrawer(false)} />}
    {dialog && <Panels {...dialog} {...{ store, tree }} page={current} close={() => { setDialog(undefined); filter(""); }} />}
  </div>;
}
