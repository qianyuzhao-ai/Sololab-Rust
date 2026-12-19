import { binding, formatKeys, matchesKey } from "../../shortcuts";
import {
  Fragment,
  useState,
  useRef,
  useLayoutEffect,
  type RefObject,
} from "react";
import type { AvailableCommandInfo, NoteSuggestion } from "@sololab/shared-types";
import type { PromptReferenceAction } from "../PromptComposer";
import { Brain, Command, FileText, Globe, Maximize2, Minimize2, NotebookPen, Shapes } from "lucide-react";
import {
  matchingNotes,
  matchingTools,
  McpMention,
  mentionToken,
  NoteMention,
  restoreMentions,
  type BuiltinMcpTool,
} from "./noteMention";
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import {
  InlineMarkdown,
  newLine,
  parsePrompt,
  pastePrompt,
  serializePrompt,
} from "./promptMarkdown";
import { Button } from "../../ui/button";
import { NavigationItem } from "../../ui/navigation-item";
import { ScrollShadow } from "../../ui/scroll-shadow";

type EditorProps = {
  editor: RefObject<Editor | null>;
  text: string;
  setText: (text: string, noteIds?: string[]) => void;
  commands: AvailableCommandInfo[];
  referenceActions?: PromptReferenceAction[];
  notes?: NoteSuggestion[];
  noteIds?: string[];
  onQueryNotes?: () => void;
  placeholder: string;
  submit: () => void;
  submitAlternate?: () => void;
  attach: (files: File[]) => void;
};

export function PromptEditor({
  editor,
  text,
  setText,
  commands,
  referenceActions,
  notes,
  noteIds,
  onQueryNotes,
  placeholder,
  submit,
  submitAlternate,
  attach,
}: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ setText, attach, onQueryNotes });
  callbacks.current = { setText, attach, onQueryNotes };
  const dismissed = useRef<number | null>(null);
  const value = useRef(text);
  const [active, select] = useState(0);
  const [token, setToken] = useState<string>();
  const [expanded, expand] = useState(false);
  const [long, setLong] = useState(false);

  function suggestions(instance: Editor) {
    const { $from, empty } = instance.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, "", "\n");
    const match =
      mentionToken(before) ??
      ($from.start() === 1 ? before.match(/^(\/[^\s/]*)$/u)?.[1] : undefined);
    if (!match || $from.pos - match.length !== dismissed.current) dismissed.current = null;
    const show = empty && instance.isFocused && !instance.view.composing &&
      !instance.isActive("codeBlock") && !instance.isActive("code") && dismissed.current == null;
    if (show && match && !match.startsWith("/")) callbacks.current.onQueryNotes?.();
    setToken(
      show ? match : undefined,
    );
    select(0);
  }

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const instance = new Editor({
      element,
      extensions: [
        StarterKit.configure({
          link: { openOnClick: false, autolink: false, linkOnPaste: false },
          trailingNode: {
            notAfter: [
              "orderedList",
              "bulletList",
              "heading",
              "blockquote",
              "codeBlock",
            ],
          },
        }),
        Markdown,
        InlineMarkdown,
        NoteMention,
        McpMention,
        TableKit.configure({ table: { renderWrapper: true } }),
      ],
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-label": "输入消息",
          "aria-multiline": "true",
          class: "sl-prompt-document",
        },
        handleDOMEvents: {
          compositionstart: () => { setToken(undefined); },
          compositionend: () => {
            setTimeout(() => { if (!instance.isDestroyed) suggestions(instance); }, 0);
          },
          paste: (_, event) => {
            if (
              !event.clipboardData ||
              !pastePrompt(
                instance,
                event.clipboardData,
                callbacks.current.attach,
              )
            )
              return false;
            event.preventDefault();
            return true;
          },
        },
      },
      onUpdate: ({ editor: current }) => {
        value.current = serializePrompt(current);
        const ids = new Set<string>();
        current.state.doc.descendants(node => {
          if (node.type.name === "noteMention") ids.add(node.attrs.pageId);
        });
        callbacks.current.setText(value.current, ids.size ? [...ids] : undefined);
        suggestions(current);
      },
      onBlur: () => setToken(undefined),
    });
    editor.current = instance;
    if (value.current)
      instance
        .chain()
        .setContent(restoreMentions(parsePrompt(instance, value.current), noteIds), { emitUpdate: false })
        .setMeta("addToHistory", false)
        .run();
    const observer = new ResizeObserver(() =>
      setLong(instance.view.dom.offsetHeight > 155),
    );
    observer.observe(instance.view.dom);
    return () => {
      observer.disconnect();
      instance.destroy();
      editor.current = null;
    };
  }, [editor]);

  useLayoutEffect(() => {
    const instance = editor.current;
    if (!text) expand(false);
    if (!instance || text === value.current) return;
    const wasFocused = document.activeElement === instance.view.dom;
    value.current = text;
    dismissed.current = null;
    setToken(undefined);
    instance
      .chain()
      .setContent(restoreMentions(parsePrompt(instance, text), noteIds), { emitUpdate: false })
      .setMeta("addToHistory", false)
      .run();
    if (wasFocused) instance.view.focus();
  }, [text, editor, noteIds]);

  useLayoutEffect(() => {
    const current = editor.current;
    if (!current || !noteIds?.length || !notes || current.view.composing) return;
    const tr = current.state.tr;
    current.state.doc.descendants((node, pos) => {
      if (node.type.name !== "noteMention") return;
      const title = notes.find(note => note.pageId === node.attrs.pageId)?.title;
      if (title && title !== node.attrs.title) tr.setNodeMarkup(pos, undefined, { ...node.attrs, title });
    });
    if (tr.docChanged) current.view.dispatch(tr.setMeta("addToHistory", false));
  }, [editor, notes, noteIds]);

  type SuggestionOption = {
    key: string;
    label: string;
    title?: string;
    detail?: string | null;
    hint?: string | null;
    note?: NoteSuggestion;
    tool?: BuiltinMcpTool;
    select?: () => void;
  };
  const slash = token?.startsWith("/");
  const needle = token?.slice(1).toLowerCase();
  const commandItems: SuggestionOption[] =
    token && slash && needle !== undefined
      ? commands
          .filter((c) =>
            [c.name, c.description].some((value) =>
              value?.toLowerCase().includes(needle),
            ),
          )
          .slice(0, 6)
          .map((c) => ({
            key: "/" + c.name,
            label: "/" + c.name,
            title: "/" + c.name,
            detail: c.description,
            hint: c.inputHint,
          }))
      : [];
  const toolItems: SuggestionOption[] =
    token && !slash && needle !== undefined
      ? matchingTools(needle).map((tool) => ({
          key: "mcp:" + tool.server,
          tool,
          label: "@" + tool.label,
          title: tool.label + " (" + tool.server + ")",
          detail: tool.server,
        }))
      : [];
  const matches = token && !slash ? matchingNotes(notes ?? [], needle ?? "") : [];
  const noteItems: SuggestionOption[] = matches.slice(0, 30).map((note) => ({
    key: note.pageId,
    note,
    label: "@" + note.title,
    title: [note.path, note.title].filter(Boolean).join(" / "),
    detail: note.current ? "当前页" : note.path || "笔记",
  }));
  const actionItems: SuggestionOption[] =
    token && !slash && needle !== undefined
      ? (referenceActions ?? [])
          .filter((a) => (a.label + " " + a.detail).toLowerCase().includes(needle))
          .map((a) => ({
            key: "action:@" + a.label,
            label: "@" + a.label,
            title: "@" + a.label,
            detail: a.detail,
            select: a.select,
          }))
      : [];
  const mentionGroups = [
    { id: "prompt-group-tools", label: "内置工具", items: toolItems },
    { id: "prompt-group-notes", label: "笔记页面", items: noteItems },
    { id: "prompt-group-actions", label: "浏览器引用", items: actionItems },
  ].filter((group) => group.items.length > 0);
  const options: SuggestionOption[] =
    !token || needle === undefined
      ? []
      : slash
        ? commandItems
        : [...toolItems, ...noteItems, ...actionItems];
  const index = active % Math.max(1, options.length);
  useLayoutEffect(() => {
    const el = editor.current?.view.dom;
    if (!el) return;
    if (token) el.setAttribute("aria-controls", "prompt-options");
    else el.removeAttribute("aria-controls");
    if (options.length) el.setAttribute("aria-activedescendant", "suggestion-" + index);
    else el.removeAttribute("aria-activedescendant");
  }, [editor, token, index, options.length]);
  function choose(i: number) {
    const item = options[i];
    if (!item || !token) return;
    const current = editor.current;
    if (!current) return;
    const end = current.state.selection.from;
    const tr = current.state.tr;
    if (item.select) {
      // Only choosing an action may capture live context. Typing/pasting its label does nothing.
      tr.delete(end - token.length, end);
    } else if (item.note) {
      const atom = current.schema.nodes.noteMention.create({
        pageId: item.note.pageId, title: item.note.title,
      });
      tr.replaceWith(end - token.length, end, atom);
    } else if (item.tool) {
      const atom = current.schema.nodes.mcpMention.create({
        server: item.tool.server, label: item.tool.label,
      });
      tr.replaceWith(end - token.length, end, atom);
    } else {
      dismissed.current = end - token.length;
      tr.insertText(item.label + " ", end - token.length, end);
    }
    current.view.dispatch(tr.scrollIntoView());
    current.view.focus();
    current.commands.focus();
    setToken(undefined);
    item.select?.();
  }

  function handleKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const current = editor.current;
    if (
      !current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      current.view.composing
    )
      return;
    if (matchesKey("collapse", event)) {
      event.preventDefault();
      event.stopPropagation();
      if (token) dismissed.current = current.state.selection.from - token.length;
      setToken(undefined);
      expand(false);
      return;
    }
    if (options.length && (matchesKey("up", event) || matchesKey("down", event))) {
      const next =
        (index + (matchesKey("up", event) ? -1 : 1) + options.length) %
        options.length;
      select(next);
      document
        .getElementById("suggestion-" + next)
        ?.scrollIntoView({ block: "nearest" });
    } else if (
      options.length &&
      (matchesKey("complete", event) || matchesKey("choose", event))
    ) {
      choose(index);
    } else if (token && !slash && matchesKey("choose", event)) {
      // An empty or still loading list should not submit an incomplete reference.
      dismissed.current = current.state.selection.from - token.length;
      setToken(undefined);
    } else if (
      matchesKey("send", event) ||
      matchesKey("sendAlternate", event) ||
      matchesKey("newline", event)
    ) {
      setToken(undefined);
      if (matchesKey("newline", event)) newLine(current);
      else if (matchesKey("sendAlternate", event)) (submitAlternate ?? submit)();
      else submit();
    } else {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        setToken(undefined);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  function optionIcon(o: SuggestionOption) {
    if (slash) return <Command aria-hidden="true" />;
    if (o.tool) {
      if (o.tool.server === "sololab-browser") return <Globe aria-hidden="true" />;
      if (o.tool.server === "sololab-memory") return <Brain aria-hidden="true" />;
      if (o.tool.server === "sololab-canvas") return <Shapes aria-hidden="true" />;
      return <NotebookPen aria-hidden="true" />;
    }
    if (o.select) return <Globe aria-hidden="true" />;
    return <FileText aria-hidden="true" />;
  }

  function renderOption(o: SuggestionOption, i: number) {
    return (
      <NavigationItem
        key={o.key}
        title={o.title ?? o.label}
        tabIndex={-1}
        role="option"
        id={"suggestion-" + i}
        aria-selected={i === index}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choose(i)}
      >
        {optionIcon(o)}
        <span className="min-w-0 flex-1 truncate" title={o.label}>
          {o.label}
        </span>
        <span className="max-w-2/5 truncate text-caption text-content-secondary">
          {o.hint || o.detail}
        </span>
      </NavigationItem>
    );
  }

  let optionCursor = 0;

  return (
    <>
      {token && (
        <div
          role="listbox"
          id="prompt-options"
          aria-label={slash ? "指令" : "内置工具与笔记"}
          className="absolute bottom-full left-0 z-(--z-dropdown) mb-2 max-h-72 w-101 max-w-full overflow-y-auto rounded-group border bg-surface-raised p-1.5 text-ui shadow-floating"
        >
          {slash && (
            <div aria-hidden="true" className="px-2.5 py-1.5 text-caption text-content-secondary">
              命令与工作流
            </div>
          )}
          {!options.length && (
            <div role="option" aria-disabled="true" aria-selected="false" className="px-2.5 py-2 text-content-secondary">
              没有匹配项 · {formatKeys(binding("collapse"))} 关闭
            </div>
          )}
          {slash
            ? commandItems.map((o, i) => renderOption(o, i))
            : mentionGroups.map((group, groupIndex) => {
                const start = optionCursor;
                optionCursor += group.items.length;
                return (
                  <Fragment key={group.id}>
                    {groupIndex > 0 && (
                      <div
                        role="presentation"
                        aria-hidden="true"
                        className="mx-1.5 my-1 h-px bg-line-subtle"
                      />
                    )}
                    <div role="group" aria-labelledby={group.id}>
                      <div
                        id={group.id}
                        role="presentation"
                        className="px-2.5 pt-1 pb-1 text-meta text-content-tertiary"
                      >
                        {group.label}
                      </div>
                      {group.items.map((o, i) => renderOption(o, start + i))}
                    </div>
                  </Fragment>
                );
              })}
        </div>
      )}
      <div className="relative min-w-0 flex-1">
        {!text && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 right-0.5 left-2.5 truncate text-body text-content-placeholder"
          >
            {placeholder}
          </span>
        )}
        <ScrollShadow
          size={20}
          onKeyDownCapture={handleKey}
          onPointerDown={() => setToken(undefined)}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              editor.current?.view.focus();
              editor.current?.commands.focus("end");
            }
          }}
          viewport={expanded ? "expanded" : "editor"}
        >
          <div ref={host} />
        </ScrollShadow>
      </div>
      {(long || expanded) && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={expanded ? "收起编辑器" : "展开编辑器"}
          title={expanded ? "收起编辑器" : "展开编辑器"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
      )}
    </>
  );
}
