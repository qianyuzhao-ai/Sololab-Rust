import type { Note } from "./useNotes";

export function pathTo(pages: Note[], note: Note) {
  const path = [note];
  while (path[0].parentId) {
    const parent = pages.find((page) => page.id === path[0].parentId);
    if (!parent || path.includes(parent)) break;
    path.unshift(parent);
  }
  return path;
}

export function position(note: Note) {
  return note.position ?? note.createdAt;
}

export function comparePages(a: Note, b: Note) {
  return position(a) - position(b) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

export type Placement = "before" | "after" | "inside";

export function planMove(pages: Note[], source: Note, target: Note | null, placement: Placement) {
  if (target && pathTo(pages, target).some((item) => item.id === source.id)) return [];
  const parentId = target && (placement === "inside" ? target.id : target.parentId);
  const siblings = pages.filter((page) => page.parentId === parentId && page.id !== source.id);
  const index = target && placement !== "inside"
    ? siblings.findIndex((item) => item.id === target.id) + Number(placement === "after")
    : siblings.length;
  const left = siblings[index - 1];
  const right = siblings[index];
  const start = left ? position(left) : right ? position(right) - 2048 : 0;
  const end = right ? position(right) : start + 2048;
  // Keep moves to one file until there is no free integer between neighbors.
  if (end - start > 1) {
    return [{ page: source, parentId, position: Math.floor((start + end) / 2) }];
  }
  siblings.splice(index, 0, source);
  return siblings.map((page, i) => ({ page, parentId, position: (i + 1) * 1024 }));
}

function blockText(blocks: Note["blocks"]): string {
  return blocks.map((block) => {
    const text = block.content?.map((part) => part.type === "text"
      ? part.text : part.content.map((item) => item.text).join("")).join("") ?? "";
    return text + (block.children.length ? "\n" + blockText(block.children) : "");
  }).join("\n");
}

export function searchNotes(pages: Note[], query: string) {
  const key = query.trim().toLowerCase();
  return pages.filter((page) => (page.title || "无标题").toLowerCase().includes(key)
    || blockText(page.blocks).toLowerCase().includes(key));
}
