import type { NoteBlock, NoteDocument, NotePage, NoteSuggestion } from "@sololab/shared-types";

export const pageName = (page: NotePage) => page.title.trim() || "未命名笔记";

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
}

export function pageTree(pages: NotePage[]) {
  const byId = new Map(pages.map(page => [page.id, page]));
  const children = new Map<string | null, NotePage[]>();
  for (const page of pages) {
    const items = children.get(page.parentId) ?? [];
    items.push(page);
    children.set(page.parentId, items);
  }
  function ancestors(id: string) {
    const parents: NotePage[] = [];
    let cursor = byId.get(id)?.parentId;
    const seen = new Set([id]);
    while (cursor && !seen.has(cursor)) {
      const parent = byId.get(cursor);
      if (!parent) break;
      parents.unshift(parent);
      seen.add(parent.id);
      cursor = parent.parentId;
    }
    return parents;
  }
  function canMove(id: string, parentId: string | null) {
    return parentId === null || (byId.has(parentId) && parentId !== id && !ancestors(parentId).some(p => p.id === id));
  }
  return { byId, childrenOf: (id: string | null) => children.get(id) ?? [], ancestors, canMove };
}

export type PageTree = ReturnType<typeof pageTree>;

export function mentionOptions(pages: NotePage[], current?: string): NoteSuggestion[] {
  const tree = pageTree(pages);
  return pages.map(p => ({
    pageId: p.id, title: pageName(p), current: p.id === current,
    path: tree.ancestors(p.id).map(pageName).join(" / "),
  }));
}

export function blockText(value: unknown, tree: PageTree): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(v => blockText(v, tree)).join("");
  if (!value || typeof value !== "object") return "";
  if ("type" in value && value.type === "noteLink" && "props" in value) {
    const target = tree.byId.get((value.props as { pageId: string }).pageId);
    return target ? "[[" + pageName(target) + "]]" : "[[未找到笔记]]";
  }
  if ("type" in value && value.type === "linkChip" && "props" in value) {
    const props = value.props as { title?: string; url?: string };
    return props.title?.trim() || props.url || "";
  }
  if ("rows" in value && Array.isArray(value.rows)) {
    return value.rows.map(row => row.cells.map((c: unknown) => blockText(c, tree)).join("\t")).join("\n");
  }
  if ("text" in value && typeof value.text === "string") return value.text;
  return "content" in value ? blockText(value.content, tree) : "";
}

export function previewText(blocks: NoteBlock[], tree: PageTree): string {
  return blocks.map(b => {
    const prefix = b.type === "checkListItem" ? (b.props.checked ? "☑ " : "☐ ") : "";
    const value = b.type === "image" ? "图片 · " + (b.props.caption || b.props.name || "未命名图片")
      : blockText(b.content, tree);
    return prefix + value + (b.children.length ? "\n" + previewText(b.children, tree) : "");
  }).join("\n");
}

// SQLite can return keys in a different order than the editor. Object key order
// has no meaning in a block, while the order of inline fragments and children does.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (Array.isArray(b)) return false;
  const entries = (value: object) => Object.entries(value).filter(([, v]) => v !== undefined);
  const left = entries(a);
  return left.length === entries(b).length &&
    left.every(([key, value]) => Object.hasOwn(b, key) && equal(value, (b as Record<string, unknown>)[key]));
}

// Only the plain block types emitted by Rust need normalization. Keep the main
// workbench free of an eager import of the editor and its schema.
const colors = { textColor: "default", backgroundColor: "default" };
const aligned = { ...colors, textAlignment: "left" };
const blockDefaults: Record<string, Record<string, unknown>> = {
  paragraph: aligned, bulletListItem: aligned, numberedListItem: aligned, quote: colors,
  heading: { ...aligned, level: 1, isToggleable: false },
  checkListItem: { ...aligned, checked: false }, codeBlock: { language: "text" },
};

// A stale save may be retried automatically only when the edits are disjoint.
// Take the shape from one side, then overlay changes by ID. Never resurrect a
// deleted block, resolve a same-block conflict or combine competing moves.
export function mergeDocument(base: NoteDocument, local: NoteDocument, remote: NoteDocument): NoteDocument | null {
  if (base.id !== local.id || base.id !== remote.id) return null;
  const merged = { ...remote };
  for (const key of ["title", "tags", "parentId", "favorite"] as const) {
    if (equal(local[key], base[key])) continue;
    if (!equal(remote[key], base[key]) && !equal(local[key], remote[key])) return null;
    Object.assign(merged, { [key]: local[key] });
  }
  function flatten(blocks: NoteBlock[]) {
    const values = new Map<string, Omit<NoteBlock, "children">>();
    const shape: [string, string | null][] = [];
    function walk(items: NoteBlock[], parent: string | null) {
      for (const { children, ...item } of items) {
        if (blockDefaults[item.type]) item.props = { ...blockDefaults[item.type], ...item.props };
        values.set(item.id, item);
        shape.push([item.id, parent]);
        walk(children, item.id);
      }
    }
    walk(blocks, null);
    return { values, shape };
  }
  const b = flatten(base.blocks), l = flatten(local.blocks), r = flatten(remote.blocks);
  const shape = equal(b.shape, l.shape) ? r.shape : l.shape;
  if (!equal(b.shape, r.shape) && !equal(shape, r.shape)) return null;
  for (const [id, before] of b.values) {
    const left = l.values.get(id), right = r.values.get(id);
    if (!equal(before, left) && !equal(before, right) && !equal(left, right)) return null;
  }
  const tree = new Map<string, NoteBlock>();
  merged.blocks = [];
  for (const [id, parent] of shape) {
    const left = l.values.get(id), right = r.values.get(id);
    if (!b.values.has(id) && left && right && !equal(left, right)) return null;
    const value = equal(left, b.values.get(id)) ? right : left;
    if (!value) return null;
    const block = { ...value, children: [] as NoteBlock[] };
    tree.set(id, block);
    (parent === null ? merged.blocks : tree.get(parent)!.children).push(block);
  }
  return merged;
}
