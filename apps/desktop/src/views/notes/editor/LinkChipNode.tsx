import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { createReactInlineContentSpec } from "@blocknote/react";
import { Button } from "@sololab/ui";
import {
  BookOpen, Check, CircleDot, Copy, ExternalLink, GitBranch, Globe, Layers, Unlink,
} from "lucide-react";
import type { NotesStore } from "../store";
import {
  cacheLinkMeta, getCachedLinkMeta, isSingleHttpUrl, mergeRemoteLinkMeta,
  parseSmartUrl, type LinkChipKind,
} from "./linkChip";

export interface LinkChipController {
  revertToPlainLink: (url: string, title: string) => void;
}

export const LinkChipContext = createContext<LinkChipController | null>(null);

function ChipIcon({ kind }: { kind: string }) {
  switch (kind as LinkChipKind) {
    case "linear":
      return <CircleDot aria-hidden="true" />;
    case "figma":
      return <Layers aria-hidden="true" />;
    case "github":
      return <GitBranch aria-hidden="true" />;
    case "notion":
    case "docs":
      return <BookOpen aria-hidden="true" />;
    default:
      return <Globe aria-hidden="true" />;
  }
}

export const linkChip = createReactInlineContentSpec({
  type: "linkChip",
  propSchema: {
    url: { default: "" },
    title: { default: "" },
    badge: { default: "" },
    kind: { default: "web" },
    pending: { default: "false" },
  },
  content: "none",
}, {
  render: function LinkChip({ inlineContent }) {
    const actions = useContext(LinkChipContext);
    const { url, title, badge, kind, pending } = inlineContent.props;
    const [menuOpen, setMenuOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => () => {
      clearTimeout(openTimer.current);
      clearTimeout(closeTimer.current);
    }, []);

    const scheduleOpen = () => {
      clearTimeout(closeTimer.current);
      if (menuOpen) return;
      openTimer.current = setTimeout(() => setMenuOpen(true), 260);
    };

    const scheduleClose = () => {
      clearTimeout(openTimer.current);
      closeTimer.current = setTimeout(() => setMenuOpen(false), 240);
    };

    const displayTitle = title || url;

    return <span
      className="sl-link-chip-wrap"
      contentEditable={false}
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
    >
      <a
        className="sl-link-chip"
        data-kind={kind}
        data-pending={pending}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={url}
        onClick={e => {
          // Allow Cmd/Ctrl+click or direct click to open external URL cleanly.
          e.stopPropagation();
        }}
      >
        <span className="sl-link-chip-icon"><ChipIcon kind={kind} /></span>
        <span className="sl-link-chip-title">{displayTitle}</span>
        {badge && <span className="sl-link-chip-badge">{badge}</span>}
      </a>
      {menuOpen && (
        <span
          className="sl-link-chip-popover"
          role="toolbar"
          aria-label="链接胶囊操作"
          onMouseEnter={() => clearTimeout(closeTimer.current)}
          onMouseLeave={scheduleClose}
          onMouseDown={e => e.preventDefault()}
        >
          <Button variant="ghost" size="icon-xs" asChild>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="打开链接"
              title="打开链接"
            >
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="复制链接"
            title="复制链接"
            onClick={() => {
              void navigator.clipboard?.writeText(url).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
          {actions && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="转为普通链接"
              title="转为普通链接"
              onClick={() => {
                setMenuOpen(false);
                actions.revertToPlainLink(url, displayTitle);
              }}
            >
              <Unlink aria-hidden="true" />
            </Button>
          )}
        </span>
      )}
    </span>;
  },
});

function replaceLinkRangeWithChip(
  editor: BlockNoteEditor<any, any, any>,
  url: string,
  props: { url: string; title: string; badge: string; kind: string; pending: string },
) {
  const view = editor.prosemirrorView;
  const { state } = view;
  const chipType = state.schema.nodes.linkChip;
  if (!chipType) return false;

  // Find the exact text run carrying the link mark matching `url` nearest the cursor.
  const cursor = state.selection.from;
  let best: { from: number; to: number; dist: number } | null = null;
  state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const linkMark = node.marks.find(m => m.type.name === "link" && m.attrs.href === url);
    if (!linkMark) return;
    const text = node.text ?? "";
    if (text.trim() !== url) return;
    const dist = Math.abs(pos + node.nodeSize - cursor);
    if (!best || dist < best.dist) {
      best = { from: pos, to: pos + node.nodeSize, dist };
    }
  });
  if (!best) return false;

  const target = best as { from: number; to: number };
  const chipNode = chipType.create(props);
  const tr = state.tr.replaceWith(target.from, target.to, chipNode);
  tr.setMeta("addToHistory", false);
  view.dispatch(tr);
  return true;
}

function updateChipAttrsInDoc(
  editor: BlockNoteEditor<any, any, any>,
  url: string,
  patch: Partial<{ title: string; badge: string; kind: string; pending: string }>,
) {
  const view = editor.prosemirrorView;
  const { state } = view;
  let tr = state.tr;
  let touched = false;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "linkChip" || node.attrs.url !== url) return;
    tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch });
    touched = true;
  });
  if (touched) {
    tr.setMeta("addToHistory", false);
    view.dispatch(tr);
  }
}

export function revertLinkChipToPlainLink(
  editor: BlockNoteEditor<any, any, any>,
  url: string,
  title: string,
) {
  const view = editor.prosemirrorView;
  const { state } = view;
  const linkMark = state.schema.marks.link;
  let targetPos: number | null = null;
  let targetSize = 0;
  state.doc.descendants((node, pos) => {
    if (targetPos !== null) return false;
    if (node.type.name === "linkChip" && node.attrs.url === url) {
      targetPos = pos;
      targetSize = node.nodeSize;
      return false;
    }
  });
  if (targetPos === null) return;
  const textNode = linkMark
    ? state.schema.text(title || url, [linkMark.create({ href: url })])
    : state.schema.text(url);
  const tr = state.tr.replaceWith(targetPos, targetPos + targetSize, textNode);
  view.dispatch(tr);
  editor.focus();
}

export function handleSmartLinkPaste(
  e: React.ClipboardEvent,
  editor: BlockNoteEditor<any, any, any>,
  store: NotesStore,
  mountedRef: React.RefObject<boolean>,
): boolean {
  if (store.composing || editor.prosemirrorView.composing) return false;
  if (e.clipboardData.files.length > 0) return false;

  const plain = e.clipboardData.getData("text/plain");
  const url = isSingleHttpUrl(plain);
  if (!url) return false;

  const pmSel = editor.prosemirrorView.state.selection;
  if (!pmSel.empty) return false;

  try {
    const block = editor.getTextCursorPosition().block;
    if (block.type === "codeBlock") return false;
  } catch {
    return false;
  }

  e.preventDefault();
  e.stopPropagation();

  // Briefly display the pasted URL before morphing smoothly into a chip (matching the demo).
  editor.insertInlineContent([{ type: "link", href: url, content: url }, " "]);

  const local = parseSmartUrl(url);
  const cached = getCachedLinkMeta(url);
  const reducedMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const morphDelay = reducedMotion ? 0 : 220;

  setTimeout(() => {
    if (!mountedRef.current) return;
    const initial = cached ? mergeRemoteLinkMeta(local, cached) : local;
    replaceLinkRangeWithChip(editor, url, {
      url: initial.url,
      title: initial.title,
      badge: initial.badge,
      kind: initial.kind,
      pending: cached ? "false" : "true",
    });

    if (cached) return;

    void store.call({ kind: "fetchLinkMeta", url }).then(remote => {
      if (!mountedRef.current) return;
      cacheLinkMeta(remote);
      const merged = mergeRemoteLinkMeta(local, remote);
      updateChipAttrsInDoc(editor, url, {
        title: merged.title,
        badge: merged.badge,
        kind: merged.kind,
        pending: "false",
      });
    }).catch(() => {
      if (!mountedRef.current) return;
      updateChipAttrsInDoc(editor, url, { pending: "false" });
    });
  }, morphDelay);

  return true;
}
