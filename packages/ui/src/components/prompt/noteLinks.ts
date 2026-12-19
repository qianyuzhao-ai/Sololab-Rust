export type BuiltinMcpServer =
  | "sololab-browser"
  | "sololab-canvas"
  | "sololab-notes"
  | "sololab-memory";

export interface BuiltinMcpTool {
  server: BuiltinMcpServer;
  label: string;
  keywords: readonly string[];
}

export const BUILTIN_MCP_TOOLS: readonly BuiltinMcpTool[] = [
  {
    server: "sololab-browser",
    label: "浏览器",
    keywords: ["浏览器", "browser", "sololab-browser", "web", "网页", "mcp"],
  },
  {
    server: "sololab-canvas",
    label: "画布",
    keywords: ["画布", "canvas", "sololab-canvas", "原型", "mcp"],
  },
  {
    server: "sololab-notes",
    label: "笔记",
    keywords: ["笔记", "notes", "note", "sololab-notes", "mcp"],
  },
  {
    server: "sololab-memory",
    label: "记忆",
    keywords: ["记忆", "memory", "sololab-memory", "mcp"],
  },
];

// Note links are internal Markdown anchors. Reading a page additionally requires
// an explicit ID from a composer atom (or the original submitted message).
export const noteAnchor = /^#sololab-note-([a-zA-Z0-9_-]+)$/;
export const mcpAnchor = /^#sololab-mcp-(sololab-(?:browser|canvas|notes|memory))$/;
const noteLinks = /\[(@(?:\\.|[^\]\\])*)\]\(#sololab-note-([a-zA-Z0-9_-]+)\)/g;
const mcpLinks = /\[(@(?:\\.|[^\]\\])*)\]\(#sololab-mcp-(sololab-(?:browser|canvas|notes|memory))\)/g;
const allLinks = /\[(@(?:\\.|[^\]\\])*)\]\(#sololab-(note|mcp)-([a-zA-Z0-9_-]+)\)/g;

const MCP_HINT_START = "\n\n<sololab-mcp-hint>\n";
const MCP_HINT_PREFIX =
  "The user explicitly referenced these built-in SoloLab MCP servers:";
const MCP_HINT_END = "</sololab-mcp-hint>";

export function mentionToken(before: string) {
  return before.match(/(?:^|[^\p{L}\p{N}_.+-]|\p{Script=Han})([@＠](?!\s)[^@＠\n\ufffc]*)$/u)?.[1];
}

export function matchingTools(query: string): BuiltinMcpTool[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...BUILTIN_MCP_TOOLS];
  return BUILTIN_MCP_TOOLS.filter((tool) =>
    tool.keywords.some((kw) => kw.toLowerCase().includes(needle)),
  );
}

export function visiblePrompt(text: string) {
  return text
    .replace(noteLinks, (_, label: string) => label.replace(/\\(.)/g, "$1"))
    .replace(mcpLinks, (_, label: string) => label.replace(/\\(.)/g, "$1"));
}

export function retainedNotes(text: string, selected?: string[]) {
  if (!selected?.length) return [];
  const present = new Set(Array.from(text.matchAll(noteLinks), match => match[2]));
  return selected.filter(id => present.has(id));
}

export function referencedMcpServers(text: string): BuiltinMcpServer[] {
  const seen = new Set<BuiltinMcpServer>();
  for (const match of text.matchAll(mcpLinks)) {
    seen.add(match[2] as BuiltinMcpServer);
  }
  return [...seen];
}

export function wirePrompt(text: string) {
  const servers = referencedMcpServers(text);
  if (!servers.length) return text;
  return (
    text +
    MCP_HINT_START +
    `${MCP_HINT_PREFIX} ${servers.join(", ")}. Prefer using their MCP tools when fulfilling this request.\n` +
    MCP_HINT_END
  );
}

// The message editor is a plain textarea. Track only the ranges of references
// that were actually sent. New text, even an identical @title, is never resolved
// against the library by guessing its name.
export function editablePrompt(text: string, selected?: string[]) {
  const ranges: { start: number; end: number; markdown: string; id?: string }[] = [];
  let removed = 0;
  const visible = text.replace(
    allLinks,
    (markdown, label: string, kind: string, target: string, offset: number) => {
      const authorizedNote = kind === "note" && !!selected?.includes(target);
      const validMcp = kind === "mcp" && mcpAnchor.test("#sololab-mcp-" + target);
      if (!authorizedNote && !validMcp) return markdown;
      const title = label.replace(/\\(.)/g, "$1");
      const start = offset - removed;
      ranges.push({
        start,
        end: start + title.length,
        markdown,
        ...(authorizedNote ? { id: target } : {}),
      });
      removed += markdown.length - title.length;
      return title;
    },
  );
  return { text: visible, ranges };
}

export function editPrompt(prev: ReturnType<typeof editablePrompt>, text: string, cursor: number) {
  let left = 0;
  while (left < cursor && left < prev.text.length && prev.text[left] === text[left]) left++;
  const delta = text.length - prev.text.length;
  let right = prev.text.length;
  while (right > left && right + delta > cursor && prev.text[right - 1] === text[right + delta - 1]) right--;
  return { text, ranges: prev.ranges.flatMap(r => {
    if (r.end <= left) return [r];
    if (r.start >= right) return [{ ...r, start: r.start + delta, end: r.end + delta }];
    return [];
  }) };
}

export function submittedPrompt(edit: ReturnType<typeof editablePrompt>) {
  let text = edit.text;
  for (const r of [...edit.ranges].reverse()) {
    text = text.slice(0, r.start) + r.markdown + text.slice(r.end);
  }
  return {
    text,
    ids: [...new Set(edit.ranges.flatMap(r => (r.id ? [r.id] : [])))],
  };
}

function stripMcpHint(text: string) {
  const start = text.lastIndexOf(MCP_HINT_START);
  if (start < 0 || !text.trimEnd().endsWith(MCP_HINT_END)) return text;
  const end = text.lastIndexOf(MCP_HINT_END);
  const inner = text.slice(start + MCP_HINT_START.length, end).trim();
  if (!inner.startsWith(MCP_HINT_PREFIX)) return text;
  return text.slice(0, start);
}

// The Rust host appends the context only on the ACP wire. The transcript may
// arrive in multiple chunks, so remove the wrapper after assembling a message.
export function replayedPrompt(text: string) {
  const memory = text.lastIndexOf("\n\n<sololab-memory-context>\n");
  if (memory >= 0 && text.trimEnd().endsWith("</sololab-memory-context>")) {
    try {
      const entries = JSON.parse(text.slice(memory).trim().split("\n").at(-2) ?? "");
      if (Array.isArray(entries) && entries.every(e => typeof e.memoryId === "string" && typeof e.text === "string")) {
        text = text.slice(0, memory);
      }
    } catch { /* Keep user-authored markup intact. */ }
  }
  const start = text.lastIndexOf("\n\n<sololab-note-context>\n");
  if (start >= 0 && text.trimEnd().endsWith("</sololab-note-context>")) {
    try {
      const docs = JSON.parse(text.slice(start).trim().split("\n").at(-2) ?? "");
      if (Array.isArray(docs) && docs.every(d => typeof d.pageId === "string" && typeof d.text === "string")) {
        const body = stripMcpHint(text.slice(0, start));
        // Automatically recalled material never becomes an explicit @ mention,
        // even when plain Markdown happens to contain a matching internal anchor.
        const selected = docs.filter(d => d.origin !== "memory").map(d => d.pageId);
        return selected.length ? { text: body, noteIds: retainedNotes(body, selected) } : { text: body };
      }
    } catch { /* fall through */ }
  }
  return { text: stripMcpHint(text) };
}
