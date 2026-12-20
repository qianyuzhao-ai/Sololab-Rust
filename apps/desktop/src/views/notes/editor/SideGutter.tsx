import { useCallback, useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { SideMenuExtension, SuggestionMenu } from "@blocknote/core/extensions";
import { useExtension, useExtensionState } from "@blocknote/react";
import { Button } from "@sololab/ui";
import {
  CheckSquare, Code2, Copy, GripVertical, Heading1, Heading2, Heading3,
  List, Pilcrow, Plus, Quote, Trash2,
} from "lucide-react";

interface Props {
  editor: BlockNoteEditor<any, any, any>;
  hostRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
}

const TURN_INTO_ITEMS = [
  { key: "paragraph", label: "正文", icon: Pilcrow, type: "paragraph" },
  { key: "h1", label: "一级标题", icon: Heading1, type: "heading", level: 1 },
  { key: "h2", label: "二级标题", icon: Heading2, type: "heading", level: 2 },
  { key: "h3", label: "三级标题", icon: Heading3, type: "heading", level: 3 },
  { key: "bullet", label: "无序列表", icon: List, type: "bulletListItem" },
  { key: "check", label: "检查清单", icon: CheckSquare, type: "checkListItem" },
  { key: "quote", label: "引用", icon: Quote, type: "quote" },
  { key: "code", label: "代码块", icon: Code2, type: "codeBlock" },
] as const;

function measureBlockAnchor(host: HTMLElement, blockId: string): { x: number; y: number } | null {
  const outer = host.querySelector<HTMLElement>(`.bn-block-outer[data-id="${CSS.escape(blockId)}"]`);
  if (!outer) return null;
  const content = outer.querySelector<HTMLElement>(":scope > .bn-block > .bn-block-content") ?? outer;
  const hostRect = host.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  const outerRect = outer.getBoundingClientRect();
  const lineStyle = getComputedStyle(content);
  const lineHeight = Number.parseFloat(lineStyle.lineHeight) || 24;
  const padTop = Number.parseFloat(lineStyle.paddingTop) || 0;
  // Vertically center the 24px gutter buttons with the first text line of the block.
  const firstLineCenter = contentRect.top + padTop + Math.min(lineHeight, 32) / 2;
  const y = Math.round(firstLineCenter - hostRect.top - 12);
  const x = Math.max(4, Math.round(outerRect.left - hostRect.left - 48));
  return { x, y };
}

function captureBlockTops(host: HTMLElement): Map<string, number> {
  const map = new Map<string, number>();
  host.querySelectorAll<HTMLElement>(".bn-block-outer[data-id]").forEach(el => {
    const id = el.dataset.id;
    if (id) map.set(id, el.getBoundingClientRect().top);
  });
  return map;
}

function animateBlockFlip(host: HTMLElement, before: Map<string, number>) {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const moved: Array<{ el: HTMLElement; dy: number }> = [];
  host.querySelectorAll<HTMLElement>(".bn-block-outer[data-id]").forEach(el => {
    const id = el.dataset.id;
    if (!id) return;
    const prevTop = before.get(id);
    if (prevTop === undefined) return;
    const dy = prevTop - el.getBoundingClientRect().top;
    if (Math.abs(dy) >= 2 && Math.abs(dy) <= 480) {
      moved.push({ el, dy });
    }
  });
  if (!moved.length) return;
  for (const { el, dy } of moved) {
    el.style.transition = "none";
    el.style.transform = `translate3d(0, ${dy}px, 0)`;
  }
  // Flush style before transitioning back to natural layout.
  void host.offsetHeight;
  for (const { el } of moved) {
    el.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "translate3d(0, 0, 0)";
    const cleanup = () => {
      el.style.transition = "";
      el.style.transform = "";
    };
    el.addEventListener("transitionend", cleanup, { once: true });
    setTimeout(cleanup, 260);
  }
}

function createDragGhost(blockEl: HTMLElement): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "sl-drag-ghost";
  const content = blockEl.querySelector<HTMLElement>(".bn-block-content");
  const text = content?.innerText?.trim() || "空块";
  const width = Math.min(Math.max(blockEl.getBoundingClientRect().width, 220), 560);
  ghost.style.width = `${Math.round(width)}px`;
  ghost.textContent = text.length > 90 ? text.slice(0, 90) + "…" : text;
  document.body.appendChild(ghost);
  return ghost;
}

export function SideGutter({ editor, hostRef, scrollRef }: Props) {
  const sideMenu = useExtension(SideMenuExtension, { editor });
  const menuState = useExtensionState(SideMenuExtension, {
    editor,
    selector: state => (state ? { show: state.show, blockId: state.blockId } : undefined),
  });

  const gutterRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const prevVisibleRef = useRef(false);
  const preDragTopsRef = useRef<Map<string, number> | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const lastDragEndRef = useRef(0);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [gliding, setGliding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const show = Boolean(menuState?.show && menuState.blockId);
  const blockId = menuState?.blockId;

  useEffect(() => {
    const el = gutterRef.current;
    if (!el || !sideMenu) return;
    sideMenu.setMenuElement(el);
    return () => sideMenu.setMenuElement(undefined);
  }, [sideMenu]);

  const updatePosition = useCallback((allowGlide: boolean) => {
    const host = hostRef.current;
    if (!host || !blockId || !show) return;
    const next = measureBlockAnchor(host, blockId);
    if (!next) return;
    setGliding(allowGlide && prevVisibleRef.current);
    prevVisibleRef.current = true;
    setPos(next);
  }, [hostRef, blockId, show]);

  useEffect(() => {
    if (!show) {
      prevVisibleRef.current = false;
      setGliding(false);
      return;
    }
    updatePosition(true);
  }, [show, blockId, updatePosition]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const onScroll = () => {
      if (!menuOpen) sideMenu?.hideMenuIfNotFrozen();
      else updatePosition(false);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scrollRef, sideMenu, menuOpen, updatePosition]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    sideMenu?.unfreezeMenu({ restoreFocus });
  }, [sideMenu]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (actionsRef.current?.contains(target) || gutterRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu(true);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  function handleAddBlock() {
    if (!blockId) return;
    const block = editor.getBlock(blockId);
    if (!block) return;
    const isEmptyParagraph =
      block.type === "paragraph" &&
      Array.isArray(block.content) &&
      block.content.length === 0;
    const suggestionExt = editor.getExtension(SuggestionMenu);
    if (isEmptyParagraph) {
      editor.setTextCursorPosition(block, "start");
      editor.focus();
      suggestionExt?.openSuggestionMenu("/");
      return;
    }
    const inserted = editor.insertBlocks([{ type: "paragraph" }], block, "after");
    const target = inserted[0];
    if (target) {
      editor.setTextCursorPosition(target, "start");
      editor.focus();
      suggestionExt?.openSuggestionMenu("/");
    }
  }

  function handleDragStart(e: DragEvent<HTMLButtonElement>) {
    if (!blockId || !sideMenu) return;
    setMenuOpen(false);
    const host = hostRef.current;
    if (host) {
      preDragTopsRef.current = captureBlockTops(host);
      const blockEl = host.querySelector<HTMLElement>(`.bn-block-outer[data-id="${CSS.escape(blockId)}"]`);
      if (blockEl) {
        draggingIdRef.current = blockId;
        blockEl.dataset.dragging = "true";
        const ghost = createDragGhost(blockEl);
        e.dataTransfer?.setDragImage(ghost, 24, 18);
        requestAnimationFrame(() => ghost.remove());
      }
    }
    sideMenu.blockDragStart(e, blockId);
  }

  function handleDragEnd() {
    lastDragEndRef.current = Date.now();
    const host = hostRef.current;
    if (host && draggingIdRef.current) {
      host.querySelectorAll<HTMLElement>("[data-dragging]").forEach(el => el.removeAttribute("data-dragging"));
      draggingIdRef.current = null;
    }
    sideMenu?.blockDragEnd();
    const before = preDragTopsRef.current;
    preDragTopsRef.current = null;
    if (host && before) {
      requestAnimationFrame(() => animateBlockFlip(host, before));
    }
  }

  function handleToggleMenu() {
    // Ignore click immediately following a drag release.
    if (Date.now() - lastDragEndRef.current < 280) return;
    if (!blockId) return;
    if (menuOpen) {
      closeMenu(false);
    } else {
      sideMenu?.freezeMenu();
      setMenuOpen(true);
    }
  }

  function turnInto(choice: (typeof TURN_INTO_ITEMS)[number]) {
    if (!blockId) return;
    const block = editor.getBlock(blockId);
    if (!block) return;
    editor.updateBlock(
      block,
      "level" in choice
        ? { type: choice.type, props: { level: choice.level } }
        : { type: choice.type as any },
    );
    closeMenu(true);
  }

  function duplicateBlock() {
    if (!blockId) return;
    const block = editor.getBlock(blockId);
    if (!block) return;
    editor.insertBlocks(
      [{ type: block.type as any, props: { ...block.props } as any, content: block.content as any }],
      block,
      "after",
    );
    closeMenu(true);
  }

  function removeBlock() {
    if (!blockId) return;
    const block = editor.getBlock(blockId);
    if (!block) return;
    editor.removeBlocks([block]);
    closeMenu(true);
  }

  const activeBlock = blockId ? editor.getBlock(blockId) : undefined;

  return <div
    ref={gutterRef}
    className="sl-side-gutter"
    data-open={show || menuOpen ? "true" : "false"}
    data-gliding={gliding ? "true" : "false"}
    style={pos ? { transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` } : undefined}
  >
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label="在下方插入块"
      title="插入块"
      tabIndex={-1}
      onMouseDown={e => e.preventDefault()}
      onClick={handleAddBlock}
    >
      <Plus aria-hidden="true" />
    </Button>
    <span className="sl-gutter-drag">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="拖动重排或打开块菜单"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="拖动重排 · 点击打开菜单"
        tabIndex={-1}
        draggable
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={handleToggleMenu}
      >
        <GripVertical aria-hidden="true" />
      </Button>
    </span>
    {menuOpen && activeBlock && (
      <div
        ref={actionsRef}
        className="sl-block-menu"
        role="menu"
        aria-label="块操作"
        onMouseDown={e => e.preventDefault()}
      >
        <div className="sl-block-menu-label">转换为</div>
        <div className="sl-block-menu-grid">
          {TURN_INTO_ITEMS.map(item => {
            const Icon = item.icon;
            const current =
              activeBlock.type === item.type &&
              (!("level" in item) || (activeBlock.props as { level?: number }).level === item.level);
            return <div
              key={item.key}
              role="menuitem"
              tabIndex={0}
              data-active={current ? "true" : "false"}
              className="sl-block-menu-item"
              onClick={() => turnInto(item)}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); turnInto(item); } }}
            >
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
            </div>;
          })}
        </div>
        <div className="sl-block-menu-sep" role="separator" />
        <div
          role="menuitem"
          tabIndex={0}
          className="sl-block-menu-item"
          onClick={duplicateBlock}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); duplicateBlock(); } }}
        >
          <Copy aria-hidden="true" />
          <span>复制块</span>
        </div>
        <div
          role="menuitem"
          tabIndex={0}
          className="sl-block-menu-item sl-block-menu-danger"
          onClick={removeBlock}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); removeBlock(); } }}
        >
          <Trash2 aria-hidden="true" />
          <span>删除块</span>
        </div>
      </div>
    )}
  </div>;
}
