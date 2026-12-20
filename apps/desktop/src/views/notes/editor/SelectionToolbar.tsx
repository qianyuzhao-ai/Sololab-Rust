import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { useEditorSelectionChange } from "@blocknote/react";
import { Button, Input } from "@sololab/ui";
import {
  Bold, Check, ChevronDown, Code, Italic, Link2, Strikethrough, Trash2, Underline, X,
} from "lucide-react";

type BlockTypeChoice = {
  key: string;
  label: string;
  type: string;
  level?: 1 | 2 | 3;
};

const BLOCK_TYPES: BlockTypeChoice[] = [
  { key: "paragraph", label: "正文", type: "paragraph" },
  { key: "h1", label: "一级标题", type: "heading", level: 1 },
  { key: "h2", label: "二级标题", type: "heading", level: 2 },
  { key: "h3", label: "三级标题", type: "heading", level: 3 },
  { key: "bullet", label: "无序列表", type: "bulletListItem" },
  { key: "numbered", label: "有序列表", type: "numberedListItem" },
  { key: "check", label: "检查清单", type: "checkListItem" },
  { key: "quote", label: "引用", type: "quote" },
  { key: "code", label: "代码块", type: "codeBlock" },
];

interface ToolbarState {
  open: boolean;
  x: number;
  y: number;
  placement: "above" | "below";
  blockKey: string;
  blockLabel: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  linkUrl: string;
}

const CLOSED: ToolbarState = {
  open: false,
  x: 0,
  y: 0,
  placement: "above",
  blockKey: "paragraph",
  blockLabel: "正文",
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  linkUrl: "",
};

function currentBlockMeta(editor: BlockNoteEditor<any, any, any>) {
  try {
    const block = editor.getTextCursorPosition().block;
    if (block.type === "heading") {
      const level = Number((block.props as { level?: number }).level ?? 1);
      const hit = BLOCK_TYPES.find(b => b.type === "heading" && b.level === level);
      if (hit) return { key: hit.key, label: hit.label };
    }
    const hit = BLOCK_TYPES.find(b => b.type === block.type);
    if (hit) return { key: hit.key, label: hit.label };
  } catch {
    // Editor not ready or selection outside blocks.
  }
  return { key: "paragraph", label: "正文" };
}

function getSelectionRect(editor: BlockNoteEditor<any, any, any>): DOMRect | null {
  const domSel = window.getSelection();
  if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
    const range = domSel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return rect;
    const rects = range.getClientRects();
    if (rects.length > 0) return rects[0];
  }
  const view = editor.prosemirrorView;
  const { from, to, empty } = view.state.selection;
  if (empty) return null;
  try {
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    const left = Math.min(start.left, end.left);
    const right = Math.max(start.right, end.right);
    const top = Math.min(start.top, end.top);
    const bottom = Math.max(start.bottom, end.bottom);
    return new DOMRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
  } catch {
    return null;
  }
}

interface Props {
  editor: BlockNoteEditor<any, any, any>;
  scrollRef: RefObject<HTMLDivElement | null>;
}

export function SelectionToolbar({ editor, scrollRef }: Props) {
  const [state, setState] = useState<ToolbarState>(CLOSED);
  const [gliding, setGliding] = useState(false);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [linkMode, setLinkMode] = useState(false);
  const [linkInput, setLinkInput] = useState("");

  const toolbarRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const pointerSelectingRef = useRef(false);
  const wasOpenRef = useRef(false);
  const linkModeRef = useRef(false);
  linkModeRef.current = linkMode;

  const measure = useCallback((allowGlide: boolean) => {
    if (pointerSelectingRef.current) return;
    if (linkModeRef.current) return;

    const view = editor.prosemirrorView;
    const pmSel = view?.state?.selection;
    const editorEl = editor.domElement;
    if (!view || !pmSel || pmSel.empty || !editorEl) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        setTypeMenuOpen(false);
        setGliding(false);
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
      }
      return;
    }

    // Do not show formatting toolbar inside code blocks or when editor isn't editable.
    if (!editor.isEditable) return;
    try {
      const current = editor.getTextCursorPosition().block;
      if (current.type === "codeBlock") {
        wasOpenRef.current = false;
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
        return;
      }
    } catch {
      return;
    }

    // Ensure selection actually resides inside this editor instance.
    const domSel = window.getSelection();
    if (domSel && domSel.anchorNode && !editorEl.contains(domSel.anchorNode)) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
      }
      return;
    }

    const rect = getSelectionRect(editor);
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      wasOpenRef.current = false;
      setState(prev => (prev.open ? { ...prev, open: false } : prev));
      return;
    }

    // Hide if scrolled completely out of the reading viewport.
    const scroller = scrollRef.current;
    if (scroller) {
      const bounds = scroller.getBoundingClientRect();
      if (rect.bottom < bounds.top + 8 || rect.top > bounds.bottom - 8) {
        wasOpenRef.current = false;
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
        return;
      }
    }

    const toolbarWidth = toolbarRef.current?.offsetWidth || 312;
    const toolbarHeight = toolbarRef.current?.offsetHeight || 38;
    const centerX = rect.left + rect.width / 2;
    const clampedX = Math.max(
      12 + toolbarWidth / 2,
      Math.min(window.innerWidth - 12 - toolbarWidth / 2, centerX),
    );
    const spaceAbove = scroller ? rect.top - scroller.getBoundingClientRect().top : rect.top;
    const placement: "above" | "below" = spaceAbove > toolbarHeight + 16 ? "above" : "below";
    const y = placement === "above"
      ? rect.top - toolbarHeight - 10
      : rect.bottom + 10;

    const styles = editor.getActiveStyles();
    const blockMeta = currentBlockMeta(editor);
    const linkUrl = editor.getSelectedLinkUrl() ?? "";

    setGliding(allowGlide && wasOpenRef.current);
    wasOpenRef.current = true;
    setState({
      open: true,
      x: Math.round(clampedX - toolbarWidth / 2),
      y: Math.round(y),
      placement,
      blockKey: blockMeta.key,
      blockLabel: blockMeta.label,
      bold: Boolean(styles.bold),
      italic: Boolean(styles.italic),
      underline: Boolean(styles.underline),
      strike: Boolean(styles.strike),
      code: Boolean(styles.code),
      linkUrl,
    });
  }, [editor, scrollRef]);

  useEditorSelectionChange(() => {
    if (!pointerSelectingRef.current) {
      measure(true);
    }
  }, editor);

  useEffect(() => {
    const editorEl = editor.domElement;
    if (!editorEl) return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (toolbarRef.current?.contains(e.target as Node)) return;
      if (editorEl.contains(e.target as Node)) {
        pointerSelectingRef.current = true;
        setTypeMenuOpen(false);
        if (linkModeRef.current) setLinkMode(false);
        if (wasOpenRef.current) {
          wasOpenRef.current = false;
          setGliding(false);
          setState(prev => (prev.open ? { ...prev, open: false } : prev));
        }
      } else if (wasOpenRef.current || linkModeRef.current) {
        wasOpenRef.current = false;
        setTypeMenuOpen(false);
        setLinkMode(false);
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
      }
    };

    const onPointerUp = () => {
      if (!pointerSelectingRef.current) return;
      pointerSelectingRef.current = false;
      requestAnimationFrame(() => measure(false));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (wasOpenRef.current || typeMenuOpen || linkModeRef.current)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeMenuOpen) {
          setTypeMenuOpen(false);
          return;
        }
        if (linkModeRef.current) {
          setLinkMode(false);
          editor.focus();
          return;
        }
        wasOpenRef.current = false;
        setState(prev => (prev.open ? { ...prev, open: false } : prev));
        editor.focus();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [editor, measure, typeMenuOpen]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const onScroll = () => {
      if (!wasOpenRef.current) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => measure(false));
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [scrollRef, measure]);

  useEffect(() => {
    if (linkMode) {
      requestAnimationFrame(() => linkInputRef.current?.focus());
    }
  }, [linkMode]);

  function toggleStyle(style: "bold" | "italic" | "underline" | "strike" | "code") {
    editor.toggleStyles({ [style]: true });
    editor.focus();
    requestAnimationFrame(() => measure(true));
  }

  function switchBlockType(choice: BlockTypeChoice) {
    const selected = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
    for (const block of selected) {
      editor.updateBlock(block, choice.level
        ? { type: choice.type as any, props: { level: choice.level } }
        : { type: choice.type as any });
    }
    setTypeMenuOpen(false);
    editor.focus();
    requestAnimationFrame(() => measure(true));
  }

  function applyLink() {
    const raw = linkInput.trim();
    if (!raw) {
      setLinkMode(false);
      editor.focus();
      return;
    }
    const normalized = /^https?:\/\//i.test(raw) || raw.startsWith("mailto:") ? raw : `https://${raw}`;
    editor.createLink(normalized);
    setLinkMode(false);
    editor.focus();
    requestAnimationFrame(() => measure(true));
  }

  function removeLink() {
    const linkExt = editor.getExtension("linkToolbar") as { deleteLink?: () => void } | undefined;
    linkExt?.deleteLink?.();
    setLinkMode(false);
    editor.focus();
    requestAnimationFrame(() => measure(true));
  }

  return <div
    ref={toolbarRef}
    className="sl-selection-toolbar"
    role="toolbar"
    aria-label="文本格式工具栏"
    data-open={state.open ? "true" : "false"}
    data-gliding={gliding ? "true" : "false"}
    data-placement={state.placement}
    style={{ transform: `translate3d(${state.x}px, ${state.y}px, 0)` }}
    onMouseDown={e => {
      if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
    }}
  >
    <div className="sl-st-surface">
      {linkMode ? (
        <form
          className="sl-st-link-form"
          onSubmit={e => {
            e.preventDefault();
            applyLink();
          }}
        >
          <Link2 className="sl-st-link-lead" aria-hidden="true" />
          <div className="sl-st-link-input-wrap">
            <Input
              ref={linkInputRef}
              variant="embedded"
              type="url"
              inputMode="url"
              placeholder="输入或粘贴链接…"
              aria-label="链接地址"
              value={linkInput}
              onChange={e => setLinkInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setLinkMode(false);
                  editor.focus();
                }
              }}
            />
          </div>
          <Button type="submit" variant="default" size="icon-sm" aria-label="应用链接">
            <Check aria-hidden="true" />
          </Button>
          {state.linkUrl && (
            <Button variant="ghost" size="icon-sm" aria-label="移除链接" onClick={removeLink}>
              <Trash2 aria-hidden="true" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="取消"
            onClick={() => {
              setLinkMode(false);
              editor.focus();
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </form>
      ) : (
        <>
          <div className="sl-st-type-wrap">
            <Button
              variant="ghost"
              size="sm"
              aria-haspopup="listbox"
              aria-expanded={typeMenuOpen}
              onClick={() => setTypeMenuOpen(v => !v)}
            >
              <span>{state.blockLabel}</span>
              <ChevronDown aria-hidden="true" />
            </Button>
            {typeMenuOpen && (
              <div className="sl-st-type-menu" role="listbox" aria-label="切换块类型">
                {BLOCK_TYPES.map(choice => (
                  <div
                    key={choice.key}
                    role="option"
                    aria-selected={choice.key === state.blockKey}
                    data-active={choice.key === state.blockKey ? "true" : "false"}
                    className="sl-st-type-option"
                    onClick={() => switchBlockType(choice)}
                  >
                    <span>{choice.label}</span>
                    {choice.key === state.blockKey && <Check aria-hidden="true" />}
                  </div>
                ))}
              </div>
            )}
          </div>
          <span className="sl-st-sep" aria-hidden="true" />
          <div className="sl-st-group">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="加粗"
              aria-pressed={state.bold}
              title="加粗 (⌘B)"
              onClick={() => toggleStyle("bold")}
            >
              <Bold aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="斜体"
              aria-pressed={state.italic}
              title="斜体 (⌘I)"
              onClick={() => toggleStyle("italic")}
            >
              <Italic aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="下划线"
              aria-pressed={state.underline}
              title="下划线 (⌘U)"
              onClick={() => toggleStyle("underline")}
            >
              <Underline aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="删除线"
              aria-pressed={state.strike}
              title="删除线"
              onClick={() => toggleStyle("strike")}
            >
              <Strikethrough aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="行内代码"
              aria-pressed={state.code}
              title="行内代码 (⌘E)"
              onClick={() => toggleStyle("code")}
            >
              <Code aria-hidden="true" />
            </Button>
          </div>
          <span className="sl-st-sep" aria-hidden="true" />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={state.linkUrl ? "编辑链接" : "添加链接"}
            aria-pressed={Boolean(state.linkUrl)}
            title={state.linkUrl ? "编辑链接" : "添加链接"}
            onClick={() => {
              setTypeMenuOpen(false);
              setLinkInput(state.linkUrl);
              setLinkMode(true);
            }}
          >
            <Link2 aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  </div>;
}
