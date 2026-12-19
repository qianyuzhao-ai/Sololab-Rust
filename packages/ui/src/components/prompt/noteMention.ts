import { Node, type JSONContent } from "@tiptap/core";
import type { NoteSuggestion } from "@sololab/shared-types";

import {
  matchingTools,
  mcpAnchor,
  mentionToken,
  noteAnchor,
  type BuiltinMcpTool,
} from "./noteLinks";

export { matchingTools, mentionToken, type BuiltinMcpTool };

export function matchingNotes(notes: NoteSuggestion[], query: string) {
  const needle = query.trim().toLowerCase();
  return notes.flatMap(note => {
    const name = note.title.toLowerCase();
    const rank = name === needle ? 0 : name.startsWith(needle) ? 1 :
      name.includes(needle) ? 2 : note.path.toLowerCase().includes(needle) ? 3 : -1;
    return rank < 0 ? [] : [{ note, rank }];
  }).sort((a, b) => a.rank - b.rank || Number(!!b.note.current) - Number(!!a.note.current))
    .map(item => item.note);
}

// Only explicit editor atoms authorize a note read. The Markdown form survives
// ACP transcript replay and carries the stable ID even when the title changes.
export const NoteMention = Node.create({
  name: "noteMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ pageId: { default: "" }, title: { default: "" } }),
  renderHTML: ({ node }) => ["span", {
    "data-note-id": node.attrs.pageId,
    class: "rounded-tiny bg-tag-blue-surface px-1 text-tag-blue",
  }, "@" + node.attrs.title],
  renderText: ({ node }) => "@" + node.attrs.title,
  renderMarkdown(node) {
    const title = String(node.attrs?.title).replace(/([\\\[\]*_`<>~])/g, "\\$1");
    return "[@" + title + "](#sololab-note-" + node.attrs?.pageId + ")";
  },
});

export const McpMention = Node.create({
  name: "mcpMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ server: { default: "" }, label: { default: "" } }),
  renderHTML: ({ node }) => ["span", {
    "data-mcp-server": node.attrs.server,
    class: "rounded-tiny bg-tag-purple-surface px-1 text-tag-purple",
  }, "@" + node.attrs.label],
  renderText: ({ node }) => "@" + node.attrs.label,
  renderMarkdown(node) {
    const label = String(node.attrs?.label).replace(/([\\\[\]*_`<>~])/g, "\\$1");
    return "[@" + label + "](#sololab-mcp-" + node.attrs?.server + ")";
  },
});

// Only restore note links that belong to a saved draft, never links from the clipboard.
// Built-in MCP server mentions carry no private data and are restored by exact server ID.
export function restoreMentions(node: JSONContent, selected?: string[]): JSONContent {
  const href = node.marks?.find(m => m.type === "link")?.attrs?.href;
  if (typeof href === "string" && node.text?.startsWith("@")) {
    const id = selected?.length ? noteAnchor.exec(href)?.[1] : undefined;
    if (id && selected?.includes(id)) {
      return { type: "noteMention", attrs: { pageId: id, title: node.text.slice(1) } };
    }
    const server = mcpAnchor.exec(href)?.[1];
    if (server) {
      return { type: "mcpMention", attrs: { server, label: node.text.slice(1) } };
    }
  }
  return node.content ? { ...node, content: node.content.map(n => restoreMentions(n, selected)) } : node;
}
