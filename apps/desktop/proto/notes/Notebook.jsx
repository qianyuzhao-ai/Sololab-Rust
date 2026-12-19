import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { createReactInlineContentSpec, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/ariakit";
import { ActionMenu, Badge, Button, Input, NavigationItem } from "@sololab/ui";
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Columns2, Ellipsis, FileText, Link2, Maximize2,
  MoveRight, PanelLeft, Plus, Redo2, Star, Tags, Undo2,
} from "lucide-react";
import { AgentChat } from "./AgentChat";
import { PageIcon, Tool } from "./controls";
import { pageName, reference, references } from "./library.mjs";

const Pages = createContext(null);
function NoteLink({ inlineContent }) {
  const context = useContext(Pages);
  const pageId = inlineContent.props.pageId;
  const target = context?.tree.byId.get(pageId);
  return <a className="note-link" contentEditable={false} href={"#note-" + pageId}
    onClick={e => { e.preventDefault(); if (target) context.open(pageId); }}>
    <FileText aria-hidden="true" />{target ? pageName(target) : "未找到笔记"}
  </a>;
}

const noteLink = createReactInlineContentSpec({
  type: "noteLink", propSchema: { pageId: { default: "" } }, content: "none",
}, { render: NoteLink });
// Give each built-in checkbox an accessible name before ProseMirror owns the DOM.
const checklist = defaultBlockSpecs.checkListItem;
const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    checkListItem: {
      ...checklist,
      implementation: {
        ...checklist.implementation,
        render(block, editor) {
          const view = checklist.implementation.render.call(this, block, editor);
          const input = view.dom.querySelector("input");
          if (input && view.contentDOM) {
            view.contentDOM.id = "task-" + block.id;
            input.setAttribute("aria-labelledby", view.contentDOM.id);
            input.setAttribute("aria-label", "待办事项");
          }
          return view;
        },
      },
    },
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, noteLink },
});

function Divider({ width, setWidth }) {
  return <div tabIndex={0} role="separator" aria-orientation="vertical" aria-label="调整笔记宽度"
    aria-valuenow={width} aria-valuemin={320} aria-valuemax={Math.max(320, window.innerWidth - 360)}
    className="divider"
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(window.innerWidth - e.clientX);
    }}
    onDoubleClick={() => setWidth(468)}
    onKeyDown={e => {
      const change = { ArrowLeft: width + 16, ArrowRight: width - 16, Home: 320, End: window.innerWidth, Enter: 468 };
      if (Object.hasOwn(change, e.key)) { e.preventDefault(); setWidth(change[e.key]); }
    }} />;
}

function Breadcrumb({ page, tree, open, compact }) {
  const parents = tree.ancestors(page.id);
  const parent = parents.at(-1);
  const visible = parents.slice(-2);
  const rest = parents.slice(0, parents.length - visible.length);
  return <nav className="breadcrumb" aria-label="页面路径">
    {compact && parent && <Tool label={`返回「${pageName(parent)}」`} icon={ChevronLeft} size="icon-xs" onClick={() => open(parent.id)} />}
    {!compact && !!rest.length && <>
      <ActionMenu align="start" items={rest.map(p => ({ label: pageName(p), action: () => open(p.id) }))}>
        <Button aria-label="上级页面列表" variant="ghost" size="icon-xs"><Ellipsis /></Button>
      </ActionMenu>
      <ChevronRight aria-hidden="true" />
    </>}
    {!compact && visible.map(p => <React.Fragment key={p.id}>
      <a href={"#note-" + p.id} title={pageName(p)} onClick={e => { e.preventDefault(); open(p.id); }}>{pageName(p)}</a>
      <ChevronRight aria-hidden="true" />
    </React.Fragment>)}
    <span title={pageName(page)} aria-current="page">{pageName(page)}</span>
  </nav>;
}

export function Notebook({ chat, ...props }) {
  const { work, tree, open, page } = props;
  const [preferred, prefer] = useState(468);
  const [viewport, setViewport] = useState(window.innerWidth);
  const width = Math.min(preferred, Math.max(320, viewport - 360));
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  return <div className={work ? "stage work" : "stage"} style={{ "--note-width": width + "px" }}>
    {work && <AgentChat {...{ chat, tree, open }} currentId={page.id} />}
    {work && <Divider width={width} setWidth={w => prefer(Math.min(Math.max(320,w),Math.max(320,viewport-360)))} />}
    <PageEditor key={page.id} {...props} viewport={viewport} />
  </div>;
}

function PageEditor({ page, pages, tree, open, change, work, setWork, toggleNav, theme, saveState, onDialog, search, editorRef, jump, clearJump, viewport }) {
  const editor = useCreateBlockNote({
    schema, dictionary: zh, tabBehavior: "prefer-indent", initialContent: page.blocks,
    domAttributes: { editor: { "aria-label": "笔记正文", "aria-multiline": "true" } },
  });
  const composing = useRef(false);
  const scrollRef = useRef(null);
  const markTimer = useRef();
  const [canUndo, setUndo] = useState(false);
  const [canRedo, setRedo] = useState(false);
  const linked = pages.filter(p => p !== page && references(p.blocks, page.id));
  const children = tree.childrenOf(page.id);
  const addChild = () => onDialog("new", page.id);

  useEffect(() => {
    editorRef.current = editor;
    return () => {
      clearTimeout(markTimer.current);
      editorRef.current = null;
    };
  }, [editor, editorRef]);

  function reveal(id) {
    const scroller = scrollRef.current;
    const el = scroller?.querySelector('.bn-block-outer[data-id="' + CSS.escape(id) + '"]');
    if (!el) return;
    const box = el.getBoundingClientRect(), frame = scroller.getBoundingClientRect();
    if (box.top < frame.top + 10 || box.bottom > frame.bottom - 10)
      scroller.scrollTop += box.top - frame.top - frame.height / 3;
    clearTimeout(markTimer.current);
    scroller.querySelector("[data-flash]")?.removeAttribute("data-flash");
    el.dataset.flash = "target";
    markTimer.current = setTimeout(() => el.removeAttribute("data-flash"), 1700);
  }

  useEffect(() => {
    if (!jump) return;
    const frame = requestAnimationFrame(() => { reveal(jump); clearJump(); });
    return () => cancelAnimationFrame(frame);
  }, [jump]);

  function changed() {
    if (composing.current || editor.prosemirrorView.composing) return;
    change(page.id, { blocks: editor.document });
    const history = editor.getExtension("history");
    setUndo(history && editor.canExec(history.undoCommand));
    setRedo(history && editor.canExec(history.redoCommand));
  }

  const suggestions = async query => pages.filter(p => p.id !== page.id &&
    p.title.toLowerCase().includes(query.toLowerCase())).map(p => ({
    title: p.title || "未命名笔记", group: "链接到笔记", icon: <FileText size={16} />,
    onItemClick: () => editor.insertInlineContent([reference(p.id), " "]),
  }));

  return <main className="paper">
    <header className="bar">
      {!work && <Tool label="切换笔记导航" icon={PanelLeft} onClick={toggleNav} />}
      <Breadcrumb {...{ page, tree, open }} compact={work || viewport < 890} />
      {!work && saveState}
      <div className="tools">
        <Tool label="撤销" icon={Undo2} disabled={!canUndo} onClick={() => editor.undo()} />
        <Tool label="重做" icon={Redo2} disabled={!canRedo} onClick={() => editor.redo()} />
        {!work && <Tool label={page.favorite ? "取消收藏" : "收藏笔记"} icon={Star}
          aria-pressed={!!page.favorite} onClick={() => change(page.id, { favorite: !page.favorite })} />}
        <ActionMenu align="end" items={[
          { label: "新建子页面", icon: Plus, action: addChild },
          { label: "移动到…", icon: MoveRight, action: () => onDialog("move") },
        ]}>
          <Button aria-label="页面操作" variant="ghost" size="icon-sm"><Ellipsis /></Button>
        </ActionMenu>
      </div>
      {work
        ? <Tool icon={Maximize2} label="回到独立笔记空间" onClick={() => setWork(false)} />
        : viewport < 470
          ? <Tool label="在工作台打开" icon={Columns2} onClick={() => setWork(true)} />
          : <Button variant="outline" size="sm" onClick={() => setWork(true)}><Columns2 />在工作台打开</Button>}
    </header>
    {work && <div className="compact-save">{saveState}</div>}
    <div className="reading" ref={scrollRef}>
      <article>
        <div className="page-head">
          <h1>
            <Input variant="embedded" aria-label="笔记标题" placeholder="未命名笔记" title={page.title} value={page.title}
              onChange={e => change(page.id, { title: e.target.value })}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  editor.focus();
                  editor.setTextCursorPosition(editor.document[0], "start");
                }
              }} />
          </h1>
          <div className="tags">
            {page.tags.map((tag,i) => <a key={tag} href="#search"
              onClick={e => { e.preventDefault(); search("#" + tag); }}>
              <Badge variant={["blue","purple","mint","orange"][i%4]}>{tag}</Badge>
            </a>)}
            <Tool icon={Tags} label="编辑标签" onClick={() => onDialog("tags")} />
          </div>
        </div>
        <div className="content"
          onCompositionStartCapture={() => { composing.current = true; }}
          onCompositionEndCapture={() => {
            composing.current = false;
            // Wait for the editor to commit the IME text even when a hidden WebView stops painting.
            setTimeout(() => { if (editorRef.current === editor) changed(); }, 0);
          }}>
          <Pages.Provider value={{ tree, open }}>
            <BlockNoteView editor={editor} theme={theme} onChange={changed}>
              <SuggestionMenuController triggerCharacter="[[" getItems={suggestions} />
            </BlockNoteView>
          </Pages.Provider>
        </div>
        {!!children.length && <section className="subpages" aria-label="子页面">
          <header>
            <h3>子页面</h3>
            <Button variant="ghost" size="sm" onClick={addChild}><Plus />新建子页面</Button>
          </header>
          {children.map(p => <NavigationItem variant="session" key={p.id} title={pageName(p)} onClick={() => open(p.id)}>
            <PageIcon page={p} /><span className="cut">{pageName(p)}</span>
          </NavigationItem>)}
        </section>}
        {linked.length > 0 && <div className="backlinks">
          <h3><Link2 aria-hidden="true" />提到此页的笔记 · {linked.length}</h3>
          {linked.map(p => <Button key={p.id} variant="ghost" size="sm" onClick={() => open(p.id)}>
            <PageIcon page={p} /><span className="cut">{pageName(p)}</span><ArrowUpRight />
          </Button>)}
        </div>}
      </article>
    </div>
  </main>;
}
