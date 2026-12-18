import { binding, formatKeys, matchesKey } from "../../shortcuts";
import {
  useState,
  useRef,
  useLayoutEffect,
  type ReactNode,
  type RefObject,
} from "react";
import type { AvailableCommandInfo } from "@sololab/shared-types";
import { Command, FileCode2, Maximize2, Minimize2 } from "lucide-react";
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
import { cn } from "../../lib/utils";
import { ScrollShadow } from "../../ui/scroll-shadow";

type EditorProps = {
  children: ReactNode;
  editor: RefObject<Editor | null>;
  text: string;
  setText: (text: string) => void;
  commands: AvailableCommandInfo[];
  files: string[];
  placeholder: string;
  submit: () => void;
  submitAlternate?: () => void;
  attach: (files: File[]) => void;
};

export function PromptEditor({
  children,
  editor,
  text,
  setText,
  commands,
  files,
  placeholder,
  submit,
  submitAlternate,
  attach,
}: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ setText, attach });
  callbacks.current = { setText, attach };
  const value = useRef(text);
  const [active, select] = useState(0);
  const [token, setToken] = useState<string>();
  const [expanded, expand] = useState(false);
  const [long, setLong] = useState(false);

  function suggestions(instance: Editor) {
    const { $from, empty } = instance.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, "", "\n");
    const match =
      before.match(/(?:^|[\s，。])(@[^\s@]*)$/u)?.[1] ??
      ($from.start() === 1 ? before.match(/^(\/[^\s/]*)$/u)?.[1] : undefined);
    setToken(
      empty && !instance.view.composing && !instance.isActive("codeBlock")
        ? match
        : undefined,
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
        callbacks.current.setText(value.current);
        suggestions(current);
      },
      onBlur: () => setToken(undefined),
    });
    editor.current = instance;
    if (value.current)
      instance
        .chain()
        .setContent(parsePrompt(instance, value.current), { emitUpdate: false })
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
    value.current = text;
    setToken(undefined);
    instance
      .chain()
      .setContent(parsePrompt(instance, text), { emitUpdate: false })
      .setMeta("addToHistory", false)
      .run();
  }, [text, editor]);

  const slash = token?.startsWith("/");
  const needle = token?.slice(1).toLowerCase();
  const options =
    !token || needle === undefined
      ? []
      : slash
        ? commands
            .filter((c) =>
              [c.name, c.description].some((value) =>
                value?.toLowerCase().includes(needle),
              ),
            )
            .slice(0, 6)
            .map((c) => ({
              label: "/" + c.name,
              detail: c.description,
              hint: c.inputHint,
            }))
        : files
            .filter((f) => f.toLowerCase().includes(needle))
            .slice(0, 6)
            .map((f) => ({ label: "@" + f, detail: "项目文件", hint: null }));
  const index = active % Math.max(1, options.length);
  function choose(i: number) {
    const item = options[i];
    if (!item || !token) return;
    const current = editor.current;
    if (!current) return;
    const end = current.state.selection.from;
    current.view.dispatch(
      current.state.tr
        .insertText(item.label + " ", end - token.length, end)
        .scrollIntoView(),
    );
    current.commands.focus();
    setToken(undefined);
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
  return (
    <>
      {token && (
        <div
          role="listbox"
          aria-label={slash ? "指令" : "项目文件"}
          className="absolute bottom-[calc(100%+8px)] left-0 z-40 max-h-[35vh] w-[404px] max-w-full overflow-y-auto rounded-[14px] border bg-popover p-1.5 text-[13px] shadow-oreo-floating"
        >
          <div className="px-2.5 py-1.5 text-xs text-oreo-secondary">
            {slash ? "命令与工作流" : "引用项目路径"}
          </div>
          {!options.length && (
            <div className="px-2.5 py-2 text-oreo-secondary">
              没有匹配项 · {formatKeys(binding("collapse"))} 关闭
            </div>
          )}
          {options.map((o, i) => (
            <button
              type="button"
              key={o.label}
              role="option"
              id={"suggestion-" + i}
              aria-selected={i === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-oreo-hover",
                i === index && "bg-oreo-subtle",
              )}
            >
              {slash ? <Command size={15} /> : <FileCode2 size={15} />}
              <span className="min-w-0 flex-1 truncate" title={o.label}>
                {o.label}
              </span>
              <span className="max-w-[45%] truncate text-xs text-oreo-secondary">
                {o.hint || o.detail}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="flex w-8 shrink-0 flex-col items-center justify-end self-stretch">
        {(long || expanded) && (
          <button
            type="button"
            aria-label={expanded ? "收起编辑器" : "展开编辑器"}
            title={expanded ? "收起编辑器" : "展开编辑器"}
            className="grid size-8 cursor-pointer place-items-center rounded-full text-oreo-secondary hover:bg-oreo-hover"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        )}
        <div className="mt-auto">{children}</div>
      </div>
      <div className="relative min-w-0 flex-1 self-center">
        {!text && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 w-full truncate text-sm leading-5 text-oreo-placeholder"
          >
            {placeholder}
          </span>
        )}
        <ScrollShadow
          size={20}
          onKeyDownCapture={handleKey}
          onPointerDown={() => setToken(undefined)}
          onClick={(event) => {
            if (event.target === event.currentTarget)
              editor.current?.commands.focus("end");
          }}
          className={cn(
            "overscroll-contain",
            expanded ? "h-[min(44vh,480px)]" : "max-h-[180px]",
          )}
        >
          <div ref={host} />
        </ScrollShadow>
      </div>
    </>
  );
}
