import { useState, useLayoutEffect, type RefObject } from "react";
import type { AvailableCommandInfo } from "@sololab/shared-types";
import { Command, FileCode2, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "../../lib/utils";

type EditorProps = {
  editor: RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText: (text: string) => void;
  commands: AvailableCommandInfo[];
  files: string[];
  placeholder?: string;
  submit: () => void;
  attach: (files: File[]) => void;
};

export function PromptEditor({
  editor,
  text,
  setText,
  commands,
  files,
  placeholder,
  submit,
  attach,
}: EditorProps) {
  const [cursor, move] = useState(0);
  const [active, select] = useState(0);
  const [open, toggle] = useState(false);
  const [expanded, expand] = useState(false);
  const [collapsed, collapse] = useState(false);
  const [long, setLong] = useState(false);
  const before = text.slice(0, cursor);
  const token =
    before.match(/(?:^|[\s，。])(@[^\s@]*)$/u)?.[1] ??
    before.match(/^(\/[^\s/]*)$/u)?.[1];
  const slash = token?.startsWith("/");
  const needle = token?.slice(1).toLowerCase();
  const options =
    !open || !token || needle === undefined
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
    const prefix = text.slice(0, cursor - token.length) + item.label + " ";
    setText(prefix + text.slice(cursor));
    toggle(false);
    requestAnimationFrame(() => {
      editor.current?.focus();
      editor.current?.setSelectionRange(prefix.length, prefix.length);
    });
  }
  useLayoutEffect(() => {
    if (!text) {
      collapse(false);
      expand(false);
    }
    const el = editor.current;
    if (!el) return;
    el.style.height = "60px";
    setLong(el.scrollHeight > 155);
    el.style.height = expanded
      ? "min(44vh, 480px)"
      : Math.min(180, el.scrollHeight) + "px";
  }, [text, expanded, editor, collapsed]);
  return (
    <>
      {open && token && (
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
              没有匹配项 · Esc 关闭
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
      {collapsed && text && (
        <div className="flex items-center gap-2 rounded-lg bg-oreo-elevated p-2 text-[13px]">
          <FileCode2 size={16} />
          <span className="flex-1">
            粘贴的文本 · {text.split("\n").length} 行
          </span>
          <button
            type="button"
            onClick={() => {
              collapse(false);
              requestAnimationFrame(() => editor.current?.focus());
            }}
          >
            展开编辑
          </button>
          <button
            type="button"
            onClick={() => {
              setText("");
              collapse(false);
            }}
          >
            移除
          </button>
        </div>
      )}
      <div className="relative" hidden={collapsed && !!text}>
        {(long || expanded) && (
          <button
            type="button"
            aria-label={expanded ? "收起编辑器" : "展开编辑器"}
            className="absolute top-0 right-0 rounded-md p-1 hover:bg-oreo-hover"
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        )}
        <textarea
          aria-label="输入消息"
          aria-activedescendant={
            options.length ? "suggestion-" + index : undefined
          }
          ref={editor}
          rows={2}
          value={text}
          placeholder={placeholder ?? "输入消息，@ 引用文件，/ 使用指令"}
          className={cn(
            "block min-h-[60px] w-full resize-none bg-transparent text-[14px] leading-[22px] outline-none placeholder:text-oreo-placeholder",
            (long || expanded) && "pr-7",
          )}
          onChange={(e) => {
            setText(e.target.value);
            move(e.target.selectionStart);
            select(0);
            toggle(!(e.nativeEvent as InputEvent).isComposing);
          }}
          onCompositionEnd={(e) => {
            move(e.currentTarget.selectionStart);
            toggle(true);
          }}
          onBlur={() => toggle(false)}
          onSelect={(e) => move(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              attach(Array.from(e.clipboardData.files));
            } else if (
              !text &&
              e.clipboardData.getData("text/plain").split("\n").length > 24
            ) {
              collapse(true);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Escape") {
              toggle(false);
              expand(false);
              return;
            }
            if (options.length) {
              if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                const next =
                  (index + (e.key === "ArrowUp" ? -1 : 1) + options.length) %
                  options.length;
                select(next);
                document
                  .getElementById("suggestion-" + next)
                  ?.scrollIntoView({ block: "nearest" });
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                e.preventDefault();
                choose(index);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              toggle(false);
              submit();
            }
          }}
        />
      </div>
    </>
  );
}
