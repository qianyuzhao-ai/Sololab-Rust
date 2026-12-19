// Note links are internal Markdown anchors. Reading a page additionally requires
// an explicit ID from a composer atom (or the original submitted message).
export const noteAnchor = /^#sololab-note-([a-zA-Z0-9_-]+)$/;
const links = /\[(@(?:\\.|[^\]\\])*)\]\(#sololab-note-([a-zA-Z0-9_-]+)\)/g;

export function visiblePrompt(text: string) {
  return text.replace(links, (_, label: string) => label.replace(/\\(.)/g, "$1"));
}

export function retainedNotes(text: string, selected?: string[]) {
  if (!selected?.length) return [];
  const present = new Set(Array.from(text.matchAll(links), match => match[2]));
  return selected.filter(id => present.has(id));
}

// The message editor is a plain textarea. Track only the ranges of references
// that were actually sent. New text, even an identical @title, is never resolved
// against the library by guessing its name.
export function editablePrompt(text: string, selected?: string[]) {
  const ranges: { start: number; end: number; markdown: string; id: string }[] = [];
  let removed = 0;
  const visible = text.replace(links, (markdown, label: string, id: string, offset: number) => {
    if (!selected?.includes(id)) return markdown;
    const title = label.replace(/\\(.)/g, "$1");
    const start = offset - removed;
    ranges.push({ start, end: start + title.length, markdown, id });
    removed += markdown.length - title.length;
    return title;
  });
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
  return { text, ids: [...new Set(edit.ranges.map(r => r.id))] };
}

// The Rust host appends the context only on the ACP wire. The transcript may
// arrive in multiple chunks, so remove the wrapper after assembling a message.
export function replayedPrompt(text: string) {
  const start = text.lastIndexOf("\n\n<sololab-note-context>\n");
  if (start < 0 || !text.trimEnd().endsWith("</sololab-note-context>")) return { text };
  try {
    const docs = JSON.parse(text.slice(start).trim().split("\n").at(-2) ?? "");
    if (!Array.isArray(docs) || !docs.every(d => typeof d.pageId === "string" && typeof d.text === "string")) return { text };
    const body = text.slice(0, start);
    // Automatically recalled material never becomes an explicit @ mention,
    // even when plain Markdown happens to contain a matching internal anchor.
    const selected = docs.filter(d => d.origin !== "memory").map(d => d.pageId);
    return selected.length ? { text: body, noteIds: retainedNotes(body, selected) } : { text: body };
  } catch { return { text }; }
}
