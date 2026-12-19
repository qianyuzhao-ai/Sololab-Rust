import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, Input, NativeSelect, NavigationItem, SearchField, SegmentedControl, Textarea, TooltipProvider,
} from "@sololab/ui";
import {
  ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, LibraryBig, ListTodo, Moon,
  PanelLeft, Plus, Square, SquareCheck, SquarePen, Star, Sun, X,
} from "lucide-react";
import { Notebook } from "./Notebook";
import { PageIcon, Tool } from "./controls";
import {
  addDaily, captureBlock, daily, flatten, loadLibrary, localDay, newPage, pageName, pageTree, plain, submitMessage, toggleTask, writer,
} from "./library.mjs";
import "@blocknote/ariakit/style.css";
import "@sololab/ui/tokens.css";
import "./notes.css";

const today = () => localDay();

function Sidebar({ pages, tree, closed, togglePage, active, open, tasks, onDialog, theme, toggleTheme, toggleNav, goToday, query, setQuery }) {
  const key = query.trim().toLowerCase();
  const found = key ? pages.filter(p =>
    [p.title, ...p.tags.map(t => "#" + t), ...flatten(p.blocks).map(b => plain(b.content))]
      .some(s => s.toLowerCase().includes(key))) : [];
  const favorites = pages.filter(p => p.favorite);
  const hidden = tree.ancestors(active).some(p => closed.has(p.id));
  const list = useRef(null);
  const parentId = tree.byId.get(active)?.parentId;
  useEffect(() => {
    if (!key) list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [active, key, parentId]);
  function item(p, inTree = false) {
    const selected = active === p.id && (inTree || key || (hidden && active !== today()));
    return <NavigationItem key={p.id} variant="session" title={pageName(p)} aria-current={selected ? "page" : undefined}
      onClick={() => open(p.id)}>
      <PageIcon page={p} /><span className="cut">{pageName(p)}</span>
      {inTree && <span className="add-space" aria-hidden="true" />}
    </NavigationItem>;
  }
  function branch(p, depth) {
    const children = tree.childrenOf(p.id);
    const expanded = !closed.has(p.id);
    const Arrow = expanded ? ChevronDown : ChevronRight;
    return <li key={p.id}>
      <div className="page-row" style={{ "--depth": Math.min(depth, 5) }}>
        {!!children.length && <div className="page-toggle">
          <Button variant="ghost" size="icon-sm" aria-expanded={expanded}
            aria-label={`${expanded ? "收起" : "展开"}「${pageName(p)}」的子页面`} onClick={() => togglePage(p.id)}>
            <Arrow aria-hidden="true" />
          </Button>
        </div>}
        {item(p, true)}
        <div className="page-add">
          <Tool label={`在「${pageName(p)}」下新建子页面`} icon={Plus} size="icon-xs" onClick={() => onDialog("new", p.id)} />
        </div>
      </div>
      {!!children.length && expanded && <ul>{children.map(child => branch(child, depth + 1))}</ul>}
    </li>;
  }
  return <aside className="library">
    <header className="bar library-head">
      <LibraryBig aria-hidden="true" /><strong>笔记</strong>
      <span className="grow" /><Tool icon={Plus} label="新建笔记" onClick={() => onDialog("new")} />
      <span className="small-only"><Tool label="收起笔记导航" icon={X} onClick={toggleNav} /></span>
    </header>
    <div className="library-search">
      <SearchField aria-label="搜索笔记" placeholder="搜索笔记和标签" value={query} onValueChange={setQuery} />
    </div>
    <nav className="nav" aria-label="笔记导航">
      {key ? <>
        <h3>搜索结果 · {found.length}</h3>
        {found.map(p => item(p))}
        {!found.length && <p className="empty">没有匹配的笔记，试试其他关键词。</p>}
      </> : <>
        <div className="shortcuts">
          <NavigationItem onClick={() => onDialog("capture")}><SquarePen />快速捕获</NavigationItem>
          <NavigationItem aria-current={hidden && active === today() ? "page" : undefined} onClick={goToday}><CalendarDays />今日笔记</NavigationItem>
          <NavigationItem aria-current={active === "tasks" ? "page" : undefined} onClick={() => open("tasks")}>
            <ListTodo />任务中心<span className="grow" /><Badge>{tasks.filter(t => !t.block.props?.checked).length}</Badge>
          </NavigationItem>
        </div>
        {!!favorites.length && <><h3><Star />收藏</h3>{favorites.map(p => item(p))}</>}
        <h3 id="all-pages">全部页面</h3>
        <ul ref={list} className="page-tree" aria-labelledby="all-pages">{tree.childrenOf(null).map(p => branch(p, 0))}</ul>
      </>}
    </nav>
    <footer className="library-footer">
      <span>SoloLab · 本机原型</span>
      <Tool label={theme === "light" ? "切换深色" : "切换浅色"} icon={theme === "light" ? Moon : Sun} onClick={toggleTheme} />
    </footer>
  </aside>;
}

function Tasks({ tasks, open, change, saveState, toggleNav }) {
  const [which, setWhich] = useState("all");
  const subset = tasks.filter(({ block }) => which === "all" || (which === "done") === !!block.props?.checked);
  return <main className="paper">
    <header className="bar"><Tool label="切换笔记导航" icon={PanelLeft} onClick={toggleNav} />
      <strong>任务中心</strong><span className="grow" />{saveState}</header>
    <div className="reading">
      <article className="task-list">
        <h1>任务中心</h1>
        <SegmentedControl label="筛选任务" value={which} onValueChange={setWhich}
          options={[["all","全部"],["todo","未完成"],["done","已完成"]]} />
        {!subset.length && <p className="empty">这里暂时没有任务。在笔记里输入「/」添加待办事项。</p>}
        {Object.values(Object.groupBy(subset, task => task.page.id)).map(group => <section key={group[0].page.id}>
          <h3>{pageName(group[0].page)}</h3>
          {group.map(({ page, block }) => {
            const checked = !!block.props?.checked;
            const name = plain(block.content) || "未命名任务";
            return <div className="task" key={block.id}>
              <Button variant="ghost" size="icon" role="checkbox" aria-checked={checked} aria-label={name}
                onClick={() => change(page.id, { blocks: toggleTask(page.blocks, block.id) })}>
                {checked ? <SquareCheck /> : <Square />}</Button>
              <a href={"#note-" + page.id} onClick={e => { e.preventDefault(); open(page.id, block.id); }}>
                {checked ? <s>{name}</s> : name}<ArrowUpRight aria-hidden="true" /></a>
            </div>;
          })}
        </section>)}
      </article>
    </div>
  </main>;
}

function EditDialog({ kind, parentId, close, page, tree, save }) {
  const [value, setValue] = useState(kind === "tags" ? page.tags.join(" ") : "");
  const [destination, setDestination] = useState(page?.parentId ?? "");
  const parent = tree.byId.get(parentId);
  const [title, description] = {
    new: parent ? ["新建子页面", `在「${pageName(parent)}」下创建页面。`] : ["新建笔记", "新页面会出现在「全部页面」的顶层。"],
    move: ["移动页面", "选择新的上级页面。所有子页面会一起移动。"],
    capture: ["快速捕获", "保存后直接追加到今日笔记，保留当前页面。"],
    tags: ["编辑标签", "用空格或逗号分隔，清空后保存可移除全部标签。"],
  }[kind];
  const disabled = kind === "move" ? destination === (page.parentId ?? "") : kind !== "tags" && !value.trim();
  return <Dialog open onOpenChange={v => { if (!v) close(); }}>
    <DialogContent>
      <form className="edit-dialog" onSubmit={e => { e.preventDefault(); if (!disabled) save(value, destination || null); }}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {kind === "move"
          ? <NativeSelect aria-label="上级页面" value={destination} onChange={e => setDestination(e.target.value)}>
              <option value="">顶层</option>
              {[...tree.byId.values()].filter(p => tree.canMove(page.id, p.id)).map(p =>
                <option key={p.id} value={p.id}>{[...tree.ancestors(p.id), p].map(pageName).join(" / ")}</option>)}
            </NativeSelect>
          : kind === "capture"
          ? <Textarea size="lg" aria-label="随手记录" value={value} placeholder="记下此刻的想法…" onChange={e => setValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault(); e.currentTarget.form.requestSubmit();
              }
            }} />
          : <Input aria-label={kind === "new" ? "新笔记标题" : "标签"} value={value}
              placeholder={kind === "new" ? "笔记标题" : "读书 学习"} onChange={e => setValue(e.target.value)} />}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>取消</Button>
          <Button type="submit" disabled={disabled}>{{ capture: "追加到今天", new: "创建", move: "移动", tags: "保存" }[kind]}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function App({ initial }) {
  const [pages, setPages] = useState(initial.pages);
  const tree = pageTree(pages);
  const store = useRef(pages);
  const [status, setStatus] = useState(initial.revision ? "saved" : "sample");
  const [writes] = useState(() => writer(initial.revision, setStatus));
  const [selection, select] = useState(() => {
    const last = localStorage.getItem("notes-last");
    return tree.byId.has(last) ? last : tree.byId.has("reading") ? "reading" : pages[0].id;
  });
  const [dialog, setDialog] = useState(null);
  const [closed, setClosed] = useState(() => new Set());
  const [work, setWork] = useState(false);
  const draft = useRef(null);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [jump, setJump] = useState(null);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const [nav, setNav] = useState(innerWidth > 720);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState(null);
  const editorRef = useRef(null);
  const createdId = useRef(null);
  const page = tree.byId.get(selection);
  const tasks = pages.flatMap(page => flatten(page.blocks).filter(b => b.type === "checkListItem").map(block => ({ page, block })));

  async function send(parts) {
    setError("");
    setBusy(true);
    try {
      const message = await submitMessage(parts, writes);
      setMessages(previous => [...previous, message]);
      return true;
    } catch (error) {
      setError(error.message || "发送失败，草稿已保留。");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function commit(next) {
    store.current = next;
    setPages(next);
    writes.write(next);
  }
  function change(id, patch) {
    commit(store.current.map(p => p.id === id ? { ...p, ...patch } : p));
  }
  function togglePage(id) {
    setClosed(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function onDialog(kind, parentId = null) {
    setDialog({ kind, parentId });
  }
  function open(id, blockId = null) {
    writes.flush();
    const ancestors = pageTree(store.current).ancestors(id);
    setClosed(previous => {
      const next = new Set(previous);
      for (const p of ancestors) next.delete(p.id);
      return next;
    });
    select(id);
    setFilter("");
    setJump(blockId);
    setNotice(null);
    if (id !== "tasks") localStorage.setItem("notes-last", id);
    if (innerWidth <= 720) setNav(false);
  }
  function toggleNav() { setNav(v => !v); }
  function toggleTheme() {
    const value = theme === "light" ? "dark" : "light";
    setTheme(value);
    document.documentElement.dataset.theme = value;
    localStorage.setItem("notes-theme", value);
  }
  function goToday() {
    const entry = daily();
    const next = addDaily(store.current, entry);
    if (next !== store.current) commit(next);
    open(entry.id);
  }
  function save(value, destination) {
    const trimmed = value.trim();
    if (dialog.kind === "move") {
      if (!tree.canMove(page.id, destination)) return;
      change(page.id, { parentId: destination });
      open(page.id);
    } else if (dialog.kind === "new") {
      const created = newPage(trimmed, dialog.parentId);
      createdId.current = created.id;
      commit([...store.current, created]);
      open(created.id);
    } else if (dialog.kind === "tags") {
      change(page.id, { tags: [...new Set(trimmed.split(/[\s,，#]+/).filter(Boolean))] });
    } else {
      const now = new Date();
      const note = store.current.find(p => p.id === localDay(now));
      const newBlock = captureBlock(value, now);
      if (note && selection === note.id) {
        const editor = editorRef.current;
        editor.insertBlocks([newBlock], editor.document.at(-1), "after");
        setJump(newBlock.id);
      } else if (note) change(note.id, { blocks: [...note.blocks, newBlock] });
      else {
        const created = daily(now);
        created.blocks.push(newBlock);
        commit(addDaily(store.current, created));
      }
      setNotice({ day: localDay(now), id: newBlock.id });
    }
    setDialog(null);
  }

  useEffect(() => {
    const compact = matchMedia("(max-width: 720px)");
    function adjustNav() { setNav(!compact.matches); }
    compact.addEventListener("change", adjustNav);
    return () => compact.removeEventListener("change", adjustNav);
  }, []);

  useEffect(() => {
    if (createdId.current !== selection) return;
    const frame = requestAnimationFrame(() => {
      createdId.current = null;
      editorRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [selection]);

  useEffect(() => {
    function guard(e) {
      if (writes.dirty()) { e.preventDefault(); e.returnValue = true; writes.flush(); }
    }
    function key(e) {
      if (e.isComposing || dialog) return;
      if (e.key === "Escape" && nav && innerWidth <= 720) setNav(false);
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault(); onDialog("capture");
      }
    }
    const flush = () => { if (document.hidden) writes.flush(); };
    window.addEventListener("beforeunload", guard);
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("keydown", key);
    };
  }, [dialog, writes, nav]);

  const saveState = <div className="save" role="status">{status === "sample" ? "示例笔记" : status === "saved" ? <><Check />已保存</>
    : status === "pending" ? "保存中…" : <><CircleAlert />未保存</>}</div>;
  const failed = !["saved", "pending", "sample"].includes(status);
  return <TooltipProvider delayDuration={350}>
    <div className="shell">
      {nav && !work && <Sidebar {...{ pages, tree, closed, togglePage, tasks, open, onDialog }} active={selection}
        theme={theme} toggleTheme={toggleTheme} toggleNav={toggleNav} goToday={goToday} query={filter} setQuery={setFilter} />}
      {page
        ? <Notebook {...{ page, pages, tree, open, change, work, setWork, toggleNav, theme, saveState, editorRef, jump, onDialog }}
            chat={{ draft, messages, busy, send, error }}
            search={q => { setWork(false); setNav(true); setFilter(q); }}
            clearJump={() => setJump(null)} />
        : <Tasks {...{ tasks, open, change, saveState, toggleNav }} />}
    </div>
    {dialog && <EditDialog {...dialog} close={() => setDialog(null)} page={page} tree={tree} save={save} />}
    {failed && <div className="notice" role="alert">
      <CircleAlert />{status === "conflict" ? "其他窗口已修改笔记库。请先导出本地草稿，再刷新。" :
        status === "large" ? "内容超过原型容量，请先导出草稿。" : "保存失败，草稿仍在当前窗口。"}
      <Button size="sm" variant="outline" onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(pages)], { type: "application/json" }));
        const a = document.createElement("a"); a.href = url; a.download = "notes-draft.json"; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>导出草稿</Button>
      {status !== "conflict" && <Button size="sm" onClick={() => writes.retry()}>重试</Button>}
    </div>}
    {notice && !failed && <div className="notice" role="status">
      <Check />已追加到今日笔记
      <Button size="sm" variant="ghost" onClick={() => open(notice.day, notice.id)}>查看</Button>
      <Tool label="关闭通知" icon={X} onClick={() => setNotice(null)} />
    </div>}
  </TooltipProvider>;
}

const root = createRoot(document.getElementById("root"));
loadLibrary().then(initial => root.render(<App initial={initial} />)).catch(() => {
  root.render(<main className="error" role="alert">未连接到原型笔记库。请使用独立的原型开发服务器。
    <Button variant="outline" onClick={() => location.reload()}>重新连接</Button></main>);
});
