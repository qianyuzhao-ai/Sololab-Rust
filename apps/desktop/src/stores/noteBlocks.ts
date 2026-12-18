import { createCallout } from "../views/NoteCallout";
import { BlockNoteEditor, BlockNoteSchema, createHeadingBlockSpec, defaultBlockSpecs } from "@blocknote/core";

const { paragraph, bulletListItem, numberedListItem, checkListItem, quote, codeBlock, divider } = defaultBlockSpecs;
export const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph, heading: createHeadingBlockSpec({ levels: [1, 2, 3], allowToggleHeadings: false }),
    bulletListItem, numberedListItem, checkListItem, quote, codeBlock, divider,
    toggleListItem: defaultBlockSpecs.toggleListItem,
    callout: createCallout(),
  },
});
export type NoteBlock = typeof schema.Block;

const markdownExtension = /\.(md|markdown|mdown)$/i;

function createParser() {
  return BlockNoteEditor.create({ schema });
}

let parser: ReturnType<typeof createParser> | undefined;

export async function parseMarkdown(file: File) {
  if (!markdownExtension.test(file.name)) throw new Error("请选择 Markdown 文件");
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("请将文件保存为 UTF-8 编码");
  }
  if (text.includes("\0")) throw new Error("文件包含二进制数据");
  if (!text.trim()) throw new Error("文件为空");

  parser ??= createParser();
  const blocks = parser.tryParseMarkdownToBlocks(text);
  if (!blocks.length) throw new Error("未识别到可导入的文本块");

  // The exporter writes the page title as the leading H1.
  const first = blocks[0];
  let title = file.name.replace(markdownExtension, "").trim() || "无标题";
  if (first.type === "heading" && first.props.level === 1 && !first.children.length) {
    const heading = first.content.map((item) =>
      item.type === "text" ? item.text : item.content.map((part) => part.text).join("")
    ).join("").trim();
    if (heading) {
      title = heading;
      blocks.shift();
    }
  }
  return { title, blocks };
}
