import { parseMarkdown, schema } from "../stores/noteBlocks";
import { filterSuggestionItems, getDefaultSlashMenuItems } from "@blocknote/core/extensions";
import { zh } from "@blocknote/core/locales";
import { BlockNoteView } from "@blocknote/mantine";
import { SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import {
  ArrowLeft, ChevronRight, Download, FolderInput, Heading1, Heading2, Heading3, List, ListChecks,
  ListOrdered, Minus, NotebookPen, Plus, Quote, SquareCode, Star, Trash2, Type, Upload,
} from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { exportMarkdown } from "../bridge/noteExport";
import { Button } from "@sololab/ui";
import type { ThemePreference } from "@sololab/shared-types";
import { pathTo, type Note, type Notes } from "../stores/useNotes";
import "@blocknote/mantine/style.css";
import "./notes.css";

const icons = {
  heading: Heading1, heading_2: Heading2, heading_3: Heading3,
  paragraph: Type, bullet_list: List, numbered_list: ListOrdered,
  check_list: ListChecks, quote: Quote, code_block: SquareCode, divider: Minus,
};

function Editor({ note, update, theme, ref }: {
  note: Note;
  update: Notes["update"];
  theme: ThemePreference;
  ref: Ref<() => string>;
}) {
  const editor = useCreateBlockNote({
    schema,
    initialContent: note.blocks.length ? note.blocks : undefined,
    dictionary: {
      ...zh,
      placeholders: { ...zh.placeholders, default: "输入文字，或按 / 插入内容" },
    },
  });
  useImperativeHandle(ref, () => () => {
    const title = note.title.trim();
    const markdown = editor.blocksToMarkdownLossy([
      ...(title ? [{ type: "heading" as const, props: { level: 1 as const }, content: title }] : []),
      ...editor.document,
    ]);
    return markdown.trimEnd() + "\n";
  }, [editor, note.title]);

  return (
    <article className="sl-note mx-auto w-full max-w-[880px] pt-[8vh] pb-[35vh]">
      <input
        className="mb-5 w-full bg-transparent text-[36px] leading-tight font-bold tracking-tight outline-none placeholder:text-oreo-tertiary"
        aria-label="笔记标题"
        placeholder="无标题"
        autoFocus={!note.title && !note.blocks.length}
        value={note.title}
        onChange={(event) => update(note, { title: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            editor.focus();
          }
        }}
      />
      <BlockNoteView editor={editor} theme={theme === "system" ? undefined : theme}
        slashMenu={false} emojiPicker={false}
        onChange={() => update(note, { blocks: editor.document })}>
        <SuggestionMenuController triggerCharacter="/" getItems={async (query) => {
          const items = getDefaultSlashMenuItems(editor).flatMap((item) => {
            if (!(item.key in icons)) return [];
            const Icon = icons[item.key as keyof typeof icons];
            return [{
              ...item,
              group: item.key.startsWith("heading") ? "标题" : "基础块",
              aliases: [...(item.aliases ?? []), item.key.replaceAll("_", " ")],
              icon: <Icon size={18} />,
            }];
          });
          return filterSuggestionItems(items, query);
        }} />
      </BlockNoteView>
    </article>
  );
}

export default function NotesView({ notes, theme, onBack }: {
  notes: Notes;
  theme: ThemePreference;
  onBack: () => void;
}) {
  const { active, visible, update, select, create, error, saving } = notes;
  const getMarkdown = useRef<() => string>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");

  async function importFiles(files: File[]) {
    if (!files.length || importing) return;
    setImporting(true);
    setMessage("");
    const failures: string[] = [];
    for (const file of files) {
      try {
        const page = await parseMarkdown(file);
        create(null, page);
      } catch (err) {
        failures.push(`${file.name}（${err instanceof Error ? err.message : String(err)}）`);
      }
    }
    const count = files.length - failures.length;
    const detail = failures.length ? `，导入失败 · ${failures.join("、")}` : "";
    setMessage(`已导入 ${count} 篇笔记${detail}`);
    setImporting(false);
  }

  async function download() {
    if (!active || !getMarkdown.current || exporting) return;
    setExporting(true);
    setMessage("");
    try {
      setMessage(await exportMarkdown(active.title, getMarkdown.current()));
    } catch (err) {
      setMessage(`导出失败 · ${String(err)}`);
    } finally {
      setExporting(false);
    }
  }
  return (
    <main className="flex h-full min-w-0 flex-col">
      <header data-tauri-drag-region className="sl-chat-titlebar flex h-14 shrink-0 items-center gap-1 pr-5 pb-3 text-xs text-oreo-secondary">
        <Button size="icon-sm" variant="ghost" title="返回聊天" onClick={onBack}><ArrowLeft size={15} /></Button>
        <span className="px-1">笔记</span>
        {active && pathTo(visible, active).map((page) => (
          <button key={page.id} className="flex min-w-0 cursor-pointer items-center gap-1 rounded px-1 py-1 hover:bg-oreo-hover"
            onClick={() => select(page.id)}>
            <ChevronRight size={13} className="shrink-0" /><span className="max-w-40 truncate">{page.title || "无标题"}</span>
          </button>
        ))}
        <span className="ml-auto shrink-0 px-2 text-oreo-tertiary" role="status">
          {!error && active && (saving ? "保存中…" : "已保存到本机")}
        </span>
        {active && (
          <>
            <Button size="icon-sm" variant="ghost" title={active.favorite ? "取消收藏" : "收藏"}
              onClick={() => update(active, { favorite: !active.favorite }, true)}>
              <Star size={15} fill={active.favorite ? "currentColor" : "none"} />
            </Button>
            <label className="relative grid size-7 shrink-0 place-items-center rounded hover:bg-oreo-hover" title="移动笔记">
              <FolderInput size={15} />
              <select
                aria-label="移动笔记"
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                value={active.parentId ?? ""}
                onChange={(event) => update(active, { parentId: event.target.value || null }, true)}
              >
                <option value="">全部笔记</option>
                {visible.map((page) => {
                  const path = pathTo(visible, page);
                  if (path.some((item) => item.id === active.id)) return null;
                  return <option key={page.id} value={page.id}>{path.map((item) => item.title || "无标题").join(" / ")}</option>;
                })}
              </select>
            </label>
            <Button size="icon-sm" variant="ghost" title="导出 Markdown" disabled={exporting}
              onClick={() => void download()}><Download size={15} /></Button>
            <Button size="icon-sm" variant="ghost" title="移动到最近删除"
              onClick={() => update(active, { deletedAt: Date.now() }, true)}><Trash2 size={15} /></Button>
          </>
        )}
        <input
          hidden
          ref={picker}
          type="file"
          accept=".md,.markdown,.mdown"
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void importFiles(files);
          }}
        />
        <Button size="icon-sm" variant="ghost" title="导入 Markdown" disabled={!notes.loaded || importing}
          onClick={() => picker.current?.click()}><Upload size={15} /></Button>
        <Button size="icon-sm" variant="ghost" title="新建笔记" disabled={!notes.loaded}
          onClick={() => create()}><Plus size={16} /></Button>
      </header>
      {message && (
        <div role="status" className="flex items-center gap-3 bg-oreo-subtle px-6 py-2 text-xs">
          <span className="min-w-0 flex-1 break-all">{message}</span>
          <button className="cursor-pointer text-oreo-secondary" onClick={() => setMessage("")}>关闭</button>
        </div>
      )}
      {error && <div role="alert" className="bg-oreo-subtle px-6 py-2 text-sm">
        {notes.loaded ? "笔记未保存" : "笔记读取失败"} · {error}
        <button className="ml-3 cursor-pointer underline" onClick={notes.retry}>重试</button>
      </div>}
      {active ? (
        <div key={active.id} className="min-h-0 flex-1 overflow-auto">
          <Editor ref={getMarkdown} note={active} update={update} theme={theme} />
        </div>
      ) : notes.loaded && (
        <div className="m-auto flex flex-col items-center gap-4 pb-16">
          <NotebookPen size={32} strokeWidth={1.4} className="text-oreo-tertiary" />
          <h2 className="text-lg font-medium">还没有笔记</h2>
          <div className="flex gap-2">
            <Button onClick={() => create()}><Plus size={16} />新建笔记</Button>
            <Button variant="ghost" disabled={importing} onClick={() => picker.current?.click()}>
              <Upload size={16} />{importing ? "正在导入…" : "导入 Markdown"}
            </Button>
          </div>
        </div>
      )}
    </main>
  );
}
