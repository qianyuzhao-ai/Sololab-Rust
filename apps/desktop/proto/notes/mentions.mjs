import { pageName, pageTree } from "./library.mjs";

// Match the text before the caret. A mention node is represented by U+FFFC.
export function mentionQuery(before) {
  const match = before.match(/(?:^|[^\p{L}\p{N}_.+-]|\p{Script=Han})([@＠]([^@＠\n\ufffc]*))$/u);
  return match ? { length: match[1].length, query: match[2] } : null;
}

export function noteOptions(tree, currentId, query) {
  const key = query.trim().toLocaleLowerCase();
  const matches = [];
  for (const page of tree.byId.values()) {
    const title = pageName(page);
    const name = title.toLocaleLowerCase();
    const path = tree.ancestors(page.id).map(pageName).join(" / ");
    const rank = name === key ? 0 : name.startsWith(key) ? 1 : name.includes(key) ? 2
      : path.toLocaleLowerCase().includes(key) ? 3 : -1;
    if (rank >= 0) matches.push({ page, title, path, rank, current: page.id === currentId });
  }
  return matches.sort((a, b) => a.rank - b.rank || Number(b.current) - Number(a.current));
}

function inlineText(value, tree) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(v => inlineText(v, tree)).join("");
  if (value?.type === "noteLink") {
    const target = tree.byId.get(value.props.pageId);
    return target ? "[[" + pageName(target) + "]]" : "[[未找到笔记]]";
  }
  if (value?.type === "link") return "[" + inlineText(value.content, tree) + "](" + value.href + ")";
  if (value?.rows) return value.rows.map(row => row.cells.map(cell => inlineText(cell, tree)).join("\t")).join("\n");
  return value?.text ?? (value?.content ? inlineText(value.content, tree) : "");
}

function blockText(blocks, tree, depth = 0) {
  const lines = [];
  for (const block of blocks) {
    let prefix = "";
    if (block.type === "heading") prefix = "#".repeat(Math.max(1, Math.min(6, block.props?.level ?? 2))) + " ";
    if (block.type === "quote") prefix = "> ";
    if (block.type === "bulletListItem") prefix = "- ";
    if (block.type === "numberedListItem") prefix = "1. ";
    if (block.type === "checkListItem") prefix = block.props?.checked ? "- [x] " : "- [ ] ";
    const text = inlineText(block.content, tree);
    lines.push("  ".repeat(depth) + prefix + (block.type === "codeBlock"
      ? "```" + (block.props?.language ?? "") + "\n" + text + "\n```" : text));
    if (block.children?.length) lines.push(blockText(block.children, tree, depth + 1));
  }
  return lines.join("\n");
}

// Resolve only explicit note nodes. Linked pages and children are not expanded.
export function agentContext(parts, pages, revision) {
  const tree = pageTree(pages);
  const notes = new Map();
  for (const part of parts) {
    if (typeof part === "string" || notes.has(part.pageId)) continue;
    const page = tree.byId.get(part.pageId);
    if (!page) return null;
    notes.set(page.id, {
      pageId: page.id, title: pageName(page), path: tree.ancestors(page.id).map(pageName),
      tags: page.tags, text: blockText(page.blocks, tree),
    });
  }
  return {
    revision,
    parts: parts.map(part => typeof part === "string" ? part : {
      pageId: part.pageId, title: notes.get(part.pageId).title,
    }),
    notes: [...notes.values()],
  };
}
