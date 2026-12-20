import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { HistoryExtension } from "@blocknote/core/extensions";
import { createReactInlineContentSpec, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/ariakit";
import { ActionMenu, Badge, Button, Input, NavigationItem, type MenuEntry } from "@sololab/ui";
import type { NoteBlock, NoteDocument } from "@sololab/shared-types";
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Columns2, Ellipsis, FileText, History,
  Link2, Maximize2, MoveRight, PanelLeft, Plus, Redo2, Star, Tags, Trash2, Undo2,
} from "lucide-react";
import { PageIcon, Tool, type OpenPage, type ShowPanel } from "./controls";
import { pageName, type PageTree } from "./model";
import type { NotesStore, Location } from "./store";
import { CodeBlockCopyLayer } from "./editor/CodeBlockTools";
import {
  handleSmartLinkPaste, linkChip, LinkChipContext, revertLinkChipToPlainLink,
} from "./editor/LinkChipNode";
import { NoteLinkMenu, type NoteLinkSuggestionItem } from "./editor/NoteLinkMenu";
import { SelectionToolbar } from "./editor/SelectionToolbar";
import { SideGutter } from "./editor/SideGutter";
import { buildSlashMenuItems, filterSlashMenuItems, SlashMenu, type SlashCommandItem } from "./editor/SlashMenu";
import "@blocknote/ariakit/style.css";

const PageLinks = createContext<{ tree: PageTree; open: OpenPage } | null>(null);

const noteLink = createReactInlineContentSpec({
  type: "noteLink", propSchema: { pageId: { default: "" } }, content: "none",
}, {
  render: function NoteLink({ inlineContent }) {
    const context = useContext(PageLinks);
    const id = inlineContent.props.pageId;
    const target = context?.tree.byId.get(id);
    if (!target) return <span className="note-link-missing" contentEditable={false}>已移除的笔记</span>;
    return <a className="note-link" contentEditable={false} href={"#note-" + id}
      onClick={e => { e.preventDefault(); context?.open(id); }}>
      <FileText aria-hidden="true" /><span>{pageName(target)}</span>
    </a>;
  },
});

// Give each built-in checkbox an accessible name before ProseMirror owns the DOM.
const checklist = defaultBlockSpecs.checkListItem;
const accessibleChecklist: typeof checklist = {
  ...checklist,
  implementation: {
    ...checklist.implementation,
    render(block, editor) {
      const view = checklist.implementation.render!.call(this, block, editor);
      const input = view.dom.querySelector("input");
      if (input && view.contentDOM) {
        view.contentDOM.id = "task-" + block.id;
        input.setAttribute("aria-labelledby", view.contentDOM.id);
        input.setAttribute("aria-label", "待办事项");
      }
      return view;
    },
  },
};
const schema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, checkListItem: accessibleChecklist },
  inlineContentSpecs: { ...defaultInlineContentSpecs, noteLink, linkChip },
});

const editorDictionary = {
  ...zh,
  placeholders: {
    ...zh.placeholders,
    default: "输入 '/' 插入块，或 '[[' 链接笔记",
    heading: "标题",
    checkListItem: "待办事项",
    bulletListItem: "列表项",
    numberedListItem: "列表项",
  },
};

interface Props {
  store: NotesStore;
  page: NoteDocument;
  tree: PageTree;
  open: OpenPage;
  panel: ShowPanel;
  compact: boolean;
  navOpen: boolean;
  toggleNav: () => void;
  onExpand: () => void;
  onWorkbench: () => void;
  search: (query: string) => void;
  saveState: ReactNode;
  jump?: Location;
}

function Breadcrumb({ page, tree, open, compact }: Pick<Props, "page" | "tree" | "open" | "compact">) {
  const parents = tree.ancestors(page.id);
  const parent = parents.at(-1);
  const visible = parents.slice(-2);
  const rest = parents.slice(0, -2);
  return <nav className="breadcrumb" aria-label="页面路径" data-tauri-drag-region>
    {compact && parent && <Tool small label={"返回「" + pageName(parent) + "」"} icon={ChevronLeft}
      onClick={() => open(parent.id)} />}
    {!compact && !!rest.length && <>
      <ActionMenu align="start" items={rest.map(p => ({ label: pageName(p), action: () => open(p.id) }))}>
        <Button aria-label="上级页面列表" variant="ghost" size="icon-xs"><Ellipsis /></Button>
      </ActionMenu>
      <ChevronRight aria-hidden="true" />
    </>}
    {!compact && visible.map(p => <span key={p.id} className="crumb">
      <a href={"#note-" + p.id} title={pageName(p)} onClick={e => { e.preventDefault(); open(p.id); }}>{pageName(p)}</a>
      <ChevronRight aria-hidden="true" />
    </span>)}
    <span title={pageName(page)} aria-current="page">{pageName(page)}</span>
  </nav>;
}

export function PageEditor(props: Props) {
  const { page, store, tree, open, compact, toggleNav, panel, onExpand, onWorkbench, search, saveState, jump } = props;
  const [imageError, setImageError] = useState("");
  const editor = useCreateBlockNote({
    schema, dictionary: editorDictionary, tabBehavior: "prefer-indent",
    initialContent: page.blocks as typeof schema.PartialBlock[],
    domAttributes: { editor: { "aria-label": "笔记正文", "aria-multiline": "true" } },
    uploadFile: async file => {
      setImageError("");
      try {
        return await store.uploadImage(file);
      } catch (e) {
        setImageError(e instanceof Error ? e.message : String(e));
        throw e;
      }
    },
    resolveFileUrl: async url => {
      if (!url.startsWith("sololab-image:")) return url;
      try {
        return await store.call({ kind: "readImage", id: url.slice("sololab-image:".length) });
      } catch {
        setImageError("图片载入失败，请重新打开笔记。");
        return "data:,";
      }
    },
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [canUndo, setUndo] = useState(false);
  const [canRedo, setRedo] = useState(false);
  const children = tree.childrenOf(page.id);
  const index = store.index();
  const linked = index?.showBacklinks
    ? index.links.filter(l => l.targetId === page.id && l.pageId !== page.id)
      .flatMap(l => tree.byId.get(l.pageId) ?? [])
    : [];
  const addChild = () => panel("new", page.id);
  const protectedPage = page.id === "journal" || !!page.day;

  useEffect(() => {
    mountedRef.current = true;
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      mountedRef.current = false;
      observer.disconnect();
      store.composing = false;
    };
  }, [store]);

  useEffect(() => {
    const el = editor.domElement;
    if (!el) return;
    // BlockNote's SuggestionMenuController leaves aria-expanded="false" on the textbox root after closing.
    const stripExpanded = () => {
      if (el.getAttribute("role") === "textbox" && el.hasAttribute("aria-expanded")) {
        el.removeAttribute("aria-expanded");
      }
    };
    stripExpanded();
    const observer = new MutationObserver(stripExpanded);
    observer.observe(el, { attributes: true, attributeFilter: ["aria-expanded"] });
    return () => observer.disconnect();
  }, [editor]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { if (jump?.focus) editor.focus(); });
    return () => cancelAnimationFrame(frame);
  }, [editor]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const id = jump?.blockId;
    if (!scroller || !id) return;
    let timer: ReturnType<typeof setTimeout>;
    const frame = requestAnimationFrame(() => {
      const el = scroller.querySelector<HTMLElement>('.bn-block-outer[data-id="' + CSS.escape(id) + '"]');
      if (!el) return;
      const box = el.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
      scroller.scrollTop += box.top - bounds.top - bounds.height / 3;
      el.dataset.flash = "target";
      timer = setTimeout(() => el.removeAttribute("data-flash"), 1700);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      scroller.querySelector("[data-flash]")?.removeAttribute("data-flash");
    };
  }, [jump]);

  function changed() {
    if (store.composing || editor.prosemirrorView.composing || store.snapshot().current?.id !== page.id) return;
    store.edit({ blocks: editor.document as NoteBlock[] });
    const history = editor.getExtension(HistoryExtension);
    setUndo(!!history && editor.canExec(history.undoCommand));
    setRedo(!!history && editor.canExec(history.redoCommand));
  }

  const suggestions = async (query: string): Promise<NoteLinkSuggestionItem[]> => [...tree.byId.values()]
    .filter(p => p.id !== page.id && pageName(p).toLowerCase().includes(query.toLowerCase()))
    .slice(0, 40).map(p => ({
      pageId: p.id,
      title: pageName(p), group: "链接到笔记", icon: <FileText size={16} />,
      subtext: tree.ancestors(p.id).map(pageName).join(" / "),
      onItemClick: () => editor.insertInlineContent([{ type: "noteLink", props: { pageId: p.id } }, " "]),
    }));

  const slashItems = useMemo(() => buildSlashMenuItems(editor), [editor]);
  const linkChipActions = useMemo(() => ({
    revertToPlainLink: (url: string, title: string) => revertLinkChipToPlainLink(editor, url, title),
  }), [editor]);
  const actions: MenuEntry[] = [
    { label: "新建子页面", icon: Plus, action: addChild },
    { label: page.favorite ? "取消收藏" : "收藏", icon: Star, action: () => store.edit({ favorite: !page.favorite }) },
    { label: "版本历史", icon: History, action: () => panel("history") },
  ];
  if (!protectedPage) actions.push(
    { label: "移动到…", icon: MoveRight, action: () => panel("move") },
    null, { label: "移入回收站", icon: Trash2, destructive: true, action: () => panel("trash") },
  );

  return <main className="paper">
    <header className="bar" data-tauri-drag-region>
      <Tool label="切换笔记导航" icon={PanelLeft} pressed={props.navOpen} onClick={toggleNav} />
      <Breadcrumb {...{ page, tree, open, compact }} />
      {!compact && saveState}
      <div className="tools">
        <Tool label="撤销" icon={Undo2} disabled={!canUndo} onClick={() => editor.undo()} />
        <Tool label="重做" icon={Redo2} disabled={!canRedo} onClick={() => editor.redo()} />
        {!compact && <Tool label={page.favorite ? "取消收藏" : "收藏"} icon={Star}
          pressed={page.favorite} onClick={() => store.edit({ favorite: !page.favorite })} />}
        <ActionMenu align="end" items={actions}>
          <Button aria-label="页面操作" variant="ghost" size="icon-sm"><Ellipsis /></Button>
        </ActionMenu>
      </div>
      {compact
        ? <Tool icon={Maximize2} label="回到独立笔记空间" onClick={onExpand} />
        : <Button variant="outline" size="sm" onClick={onWorkbench}><Columns2 />在工作台打开</Button>}
    </header>
    {compact && <div className="compact-save">{saveState}</div>}
    {imageError && <div className="note-error" role="alert">
      <span>{imageError}</span>
      <Button variant="ghost" size="sm" onClick={() => setImageError("")}>关闭提示</Button>
    </div>}
    <div className="reading" ref={scrollRef}>
      <article>
        <div className="page-head">
          <h1>
            <Input variant="embedded" aria-label="笔记标题" placeholder="未命名笔记" title={page.title} value={page.title}
              onChange={e => store.edit({ title: e.target.value })}
              onCompositionStart={() => { store.composing = true; }}
              onCompositionEnd={() => {
                // WebKit dispatches the final input event after compositionend.
                setTimeout(() => {
                  if (!scrollRef.current) return;
                  store.composing = false;
                  store.saveInBackground();
                  store.resume();
                }, 0);
              }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  editor.focus();
                  editor.setTextCursorPosition(editor.document[0], "start");
                }
              }} />
          </h1>
          <div className="tags">
            {page.tags.map((tag, i) => <a key={tag} href="#search"
              onClick={e => { e.preventDefault(); search("#" + tag); }}>
              <Badge variant={([ "blue", "purple", "mint", "orange" ] as const)[i % 4]}>{tag}</Badge>
            </a>)}
            <Tool icon={Tags} label="编辑标签" onClick={() => panel("tags")} />
          </div>
        </div>
        <div
          ref={contentRef}
          className="content"
          onPasteCapture={e => handleSmartLinkPaste(e, editor, store, mountedRef)}
          onCompositionStartCapture={() => { store.composing = true; }}
          onCompositionEndCapture={() => {
            // The DOM can contain an uncommitted string until the next event loop turn.
            setTimeout(() => {
              if (!scrollRef.current) return;
              store.composing = false;
              changed();
              store.resume();
            }, 0);
          }}
        >
          <PageLinks.Provider value={{ tree, open }}>
            <LinkChipContext.Provider value={linkChipActions}>
              <BlockNoteView
                editor={editor}
                theme={dark ? "dark" : "light"}
                onChange={changed}
                slashMenu={false}
                formattingToolbar={false}
                sideMenu={false}
              >
                <SuggestionMenuController<(query: string) => Promise<SlashCommandItem[]>>
                  triggerCharacter="/"
                  getItems={async query => filterSlashMenuItems(slashItems, query)}
                  suggestionMenuComponent={SlashMenu}
                />
                <SuggestionMenuController<(query: string) => Promise<NoteLinkSuggestionItem[]>>
                  triggerCharacter="[["
                  getItems={suggestions}
                  suggestionMenuComponent={NoteLinkMenu}
                />
                <SelectionToolbar editor={editor} scrollRef={scrollRef} />
                <SideGutter editor={editor} hostRef={contentRef} scrollRef={scrollRef} />
              </BlockNoteView>
              <CodeBlockCopyLayer hostRef={contentRef} />
            </LinkChipContext.Provider>
          </PageLinks.Provider>
        </div>
        {!!children.length && <section className="subpages" aria-label="子页面">
          <header><h3>子页面</h3>
            <Tool small icon={Plus} label="新建子页面" onClick={addChild} />
          </header>
          {children.map(p => <NavigationItem variant="session" key={p.id} title={pageName(p)} onClick={() => open(p.id)}>
            <PageIcon page={p} /><span className="cut">{pageName(p)}</span>
          </NavigationItem>)}
        </section>}
        {!!linked.length && <div className="backlinks">
          <h3><Link2 aria-hidden="true" />提到此页的笔记 · {linked.length}</h3>
          {linked.map(p => <Button key={p.id} variant="ghost" size="sm" onClick={() => open(p.id)}>
            <PageIcon page={p} /><span className="cut">{pageName(p)}</span><ArrowUpRight />
          </Button>)}
        </div>}
      </article>
    </div>
  </main>;
}
