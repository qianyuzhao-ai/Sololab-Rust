import {
  Extension,
  markInputRule,
  type Editor,
  type JSONContent,
} from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { tableDataToMarkdown } from "streamdown";

// StarterKit normally requires whitespace before inline delimiters. Chinese
// sentences often have no space between the preceding text and a bold span.
export const InlineMarkdown = Extension.create({
  name: "promptInlineMarkdown",
  addInputRules() {
    const { bold, code, strike } = this.editor.schema.marks;
    return [
      markInputRule({ find: /\*\*([^*\n]+)\*\*$/, type: bold }),
      markInputRule({ find: /`([^`\n]+)`$/, type: code }),
      markInputRule({ find: /~~([^~\n]+)~~$/, type: strike }),
    ];
  },
});

function hasMarkdown(value: string) {
  return /^ {0,3}(?:#{1,6} |>|[-+*] |\d+[.)] |```|~~~|\|?\s*:?-{3,}:?\s*\|)|\*\*[^*]+\*\*|(?:^|\s)[*_][^*_\n]+[*_](?:\s|$)|__[^_]+__|~~[^~]+~~|`[^`\n]+`|\[[^\]]+\]\(/m.test(
    value,
  );
}

function clipboardTable(data: DataTransfer) {
  const html = data.getData("text/html");
  let rows: string[][] = [];
  if (/<table\b/i.test(html)) {
    // An inert template keeps pasted markup and external resources off the page.
    const template = document.createElement("template");
    template.innerHTML = html;
    const table = template.content.querySelector("table");
    if (!table || template.content.querySelectorAll("table").length !== 1)
      return;
    rows = Array.from(table.rows, (row) =>
      Array.from(row.cells, (cell) => cell.textContent.trim()),
    );
    table.remove();
    template.content
      .querySelectorAll("style, script")
      .forEach((node) => node.remove());
    if (template.content.textContent?.trim()) return;
  } else {
    const plain = data.getData("text/plain");
    if (!plain.includes("\t") || plain.startsWith("\t")) return;
    rows = plain
      .replace(/\r\n?/g, "\n")
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => line.split("\t"));
  }
  const [headers, ...body] = rows;
  if (
    !headers ||
    headers.length < 2 ||
    !body.length ||
    body.some((row) => row.length !== headers.length)
  )
    return;
  return tableDataToMarkdown({ headers, rows: body });
}

// Plain prompts (especially paths, CLI flags and snippets) must not gain
// Markdown escapes or double line breaks just because they were edited.
export function serializePrompt(editor: Editor) {
  const doc = editor.state.doc;
  const lines: string[] = [];
  let plain = true;
  doc.forEach((block) => {
    if (block.type.name !== "paragraph") plain = false;
    block.forEach((child) => {
      if (!child.isText || child.marks.length) plain = false;
    });
    lines.push(block.textContent);
  });
  if (plain) return lines.join("\n");
  return editor.getMarkdown().replace(/^\n+|\n+$/g, "");
}

export function parsePrompt(editor: Editor, text: string): JSONContent {
  if (
    (hasMarkdown(text) ||
      text.includes("](#sololab-note-") ||
      text.includes("](#sololab-mcp-")) &&
    editor.markdown
  ) {
    return editor.markdown.parse(text);
  }
  return {
    type: "doc",
    content: text.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    })),
  };
}

export function pastePrompt(
  editor: Editor,
  data: DataTransfer,
  attach: (files: File[]) => void,
) {
  const { state, view } = editor;
  const plain = data.getData("text/plain");
  const code = editor.isActive("codeBlock") || editor.isActive("code");
  const table = code ? undefined : clipboardTable(data);
  if (!table && data.files.length) {
    attach(Array.from(data.files));
    return true;
  }
  const value = table ?? plain;
  if (!value) return false;
  if (code || (!value.includes("\n") && !hasMarkdown(value))) {
    view.dispatch(state.tr.insertText(value).scrollIntoView());
    return true;
  }
  const doc = state.schema.nodeFromJSON(parsePrompt(editor, value));
  const inline =
    doc.childCount === 1 && doc.firstChild?.type.name === "paragraph";
  const slice = inline
    ? Slice.maxOpen(doc.content)
    : new Slice(doc.content, 0, 0);
  view.dispatch(state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

// Complete a typed GFM table when Shift+Enter follows the delimiter row.
function completeTable(editor: Editor) {
  const { doc, selection } = editor.state;
  const { $from } = selection;
  if (
    !selection.empty ||
    $from.depth !== 1 ||
    !$from.index(0) ||
    $from.parentOffset !== $from.parent.content.size ||
    !/^\s*\|?\s*:?-{3,}:?\s*\|/.test($from.parent.textContent)
  )
    return false;
  const header = doc.child($from.index(0) - 1);
  if (header.type.name !== "paragraph" || !header.textContent.includes("|"))
    return false;
  const start = $from.before() - header.nodeSize;
  const source = editor.markdown?.serialize({
    type: "doc",
    content: [header.toJSON()],
  });
  const table = editor.markdown?.parse(source + "\n" + $from.parent.textContent)
    .content?.[0];
  if (table?.type !== "table") return false;
  const firstRow = table.content?.[0];
  if (!firstRow?.content?.length) return false;
  const row = {
    type: "tableRow",
    content: firstRow.content.map(() => ({
      type: "tableCell",
      content: [{ type: "paragraph" }],
    })),
  };
  return editor
    .chain()
    .insertContentAt(
      { from: start, to: $from.after() },
      { ...table, content: [firstRow, row] },
    )
    .setTextSelection(
      start + 1 + editor.schema.nodeFromJSON(firstRow).nodeSize + 3,
    )
    .scrollIntoView()
    .run();
}

export function newLine(editor: Editor) {
  const { commands } = editor;
  if (editor.isActive("listItem")) {
    return (
      commands.splitListItem("listItem") || commands.liftListItem("listItem")
    );
  }
  if (editor.isActive("codeBlock")) return commands.newlineInCode();
  return completeTable(editor) || commands.splitBlock();
}
