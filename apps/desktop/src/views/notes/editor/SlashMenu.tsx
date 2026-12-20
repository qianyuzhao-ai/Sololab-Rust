import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BlockNoteEditor } from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import { useBlockNoteEditor, useExtensionState, type DefaultReactSuggestionItem, type SuggestionMenuProps } from "@blocknote/react";
import { Kbd } from "@sololab/ui";
import {
  CheckSquare, Code2, FileUp, Image as ImageIcon, List, ListOrdered,
  Minus, Quote, Table2,
} from "lucide-react";
import { highlightQuery, useAnimatedHeight } from "./highlight";

export type SlashPreviewKind =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "numbered"
  | "check"
  | "quote"
  | "code"
  | "divider"
  | "table"
  | "image"
  | "file";

export interface SlashCommandItem extends DefaultReactSuggestionItem {
  id: string;
  shortcut?: string;
  preview: SlashPreviewKind;
  tileLabel?: string;
}

function setOrInsertBlock(
  editor: BlockNoteEditor<any, any, any>,
  block: Record<string, unknown>,
) {
  const current = editor.getTextCursorPosition().block;
  const empty = Array.isArray(current.content) && current.content.length === 0;
  if (empty && current.type === "paragraph") {
    editor.updateBlock(current, block as any);
  } else {
    editor.insertBlocks([block as any], current, "after");
    const next = editor.getTextCursorPosition().nextBlock;
    if (next) editor.setTextCursorPosition(next, "end");
  }
}

export function buildSlashMenuItems(editor: BlockNoteEditor<any, any, any>): SlashCommandItem[] {
  const run = (block: Record<string, unknown>) => () => setOrInsertBlock(editor, block);
  return [
    {
      id: "paragraph",
      title: "段落",
      subtext: "普通正文文本",
      group: "基础块",
      aliases: ["p", "text", "paragraph", "zhengwen", "正文", "文本", "段落"],
      tileLabel: "T",
      preview: "paragraph",
      onItemClick: run({ type: "paragraph" }),
    },
    {
      id: "h1",
      title: "一级标题",
      subtext: "大号章节标题",
      group: "基础块",
      aliases: ["h", "h1", "heading", "heading1", "biaoti", "标题", "一级标题"],
      tileLabel: "H1",
      shortcut: "#",
      preview: "h1",
      onItemClick: run({ type: "heading", props: { level: 1 } }),
    },
    {
      id: "h2",
      title: "二级标题",
      subtext: "中号分区标题",
      group: "基础块",
      aliases: ["h", "h2", "heading", "heading2", "subheading", "biaoti", "标题", "二级标题", "副标题"],
      tileLabel: "H2",
      shortcut: "##",
      preview: "h2",
      onItemClick: run({ type: "heading", props: { level: 2 } }),
    },
    {
      id: "h3",
      title: "三级标题",
      subtext: "小节分组标题",
      group: "基础块",
      aliases: ["h", "h3", "heading", "heading3", "subheading", "biaoti", "标题", "三级标题"],
      tileLabel: "H3",
      shortcut: "###",
      preview: "h3",
      onItemClick: run({ type: "heading", props: { level: 3 } }),
    },
    {
      id: "bullet",
      title: "无序列表",
      subtext: "简洁的圆点项目列表",
      group: "基础块",
      aliases: ["ul", "bullet", "list", "bulletlist", "liebiao", "无序列表", "列表"],
      icon: <List aria-hidden="true" />,
      shortcut: "-",
      preview: "bullet",
      onItemClick: run({ type: "bulletListItem" }),
    },
    {
      id: "numbered",
      title: "有序列表",
      subtext: "自动编号的步骤列表",
      group: "基础块",
      aliases: ["ol", "numbered", "list", "numberedlist", "liebiao", "有序列表", "编号"],
      icon: <ListOrdered aria-hidden="true" />,
      shortcut: "1.",
      preview: "numbered",
      onItemClick: run({ type: "numberedListItem" }),
    },
    {
      id: "check",
      title: "检查清单",
      subtext: "带复选框的待办事项",
      group: "基础块",
      aliases: ["todo", "task", "check", "checklist", "daiban", "待办", "任务", "检查清单", "勾选"],
      icon: <CheckSquare aria-hidden="true" />,
      shortcut: "[]",
      preview: "check",
      onItemClick: run({ type: "checkListItem" }),
    },
    {
      id: "quote",
      title: "引用",
      subtext: "摘录、批注或要点强调",
      group: "基础块",
      aliases: ["quote", "blockquote", "bq", "yinyong", "引用", "摘录"],
      icon: <Quote aria-hidden="true" />,
      shortcut: ">",
      preview: "quote",
      onItemClick: run({ type: "quote" }),
    },
    {
      id: "code",
      title: "代码块",
      subtext: "带等宽排版与语言标识的代码片段",
      group: "基础块",
      aliases: ["code", "pre", "codeblock", "daima", "代码", "代码块"],
      icon: <Code2 aria-hidden="true" />,
      shortcut: "```",
      preview: "code",
      onItemClick: run({ type: "codeBlock", props: { language: "typescript" } }),
    },
    {
      id: "divider",
      title: "分隔线",
      subtext: "在视觉上分隔不同章节",
      group: "基础块",
      aliases: ["hr", "divider", "line", "fengexian", "分隔线", "分割线"],
      icon: <Minus aria-hidden="true" />,
      shortcut: "---",
      preview: "divider",
      onItemClick: run({ type: "divider" }),
    },
    {
      id: "table",
      title: "表格",
      subtext: "结构化对比与数据记录",
      group: "媒体与结构",
      aliases: ["table", "grid", "biaoge", "表格"],
      icon: <Table2 aria-hidden="true" />,
      preview: "table",
      onItemClick: run({
        type: "table",
        content: {
          type: "tableContent",
          rows: [
            { cells: ["", "", ""] },
            { cells: ["", "", ""] },
          ],
        },
      }),
    },
    {
      id: "image",
      title: "图片",
      subtext: "上传本地图片或粘贴截图",
      group: "媒体与结构",
      aliases: ["img", "image", "photo", "tupian", "图片", "插图"],
      icon: <ImageIcon aria-hidden="true" />,
      preview: "image",
      onItemClick: run({ type: "image" }),
    },
    {
      id: "file",
      title: "文件",
      subtext: "嵌入附件文件",
      group: "媒体与结构",
      aliases: ["file", "attachment", "wenjian", "文件", "附件"],
      icon: <FileUp aria-hidden="true" />,
      preview: "file",
      onItemClick: run({ type: "file" }),
    },
  ];
}

export function filterSlashMenuItems(items: SlashCommandItem[], query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const scored = items
    .map(item => {
      const title = item.title.toLowerCase();
      const sub = (item.subtext ?? "").toLowerCase();
      const aliases = (item.aliases ?? []).map(a => a.toLowerCase());
      if (title.startsWith(q)) return { item, score: 0 };
      if (aliases.some(a => a === q)) return { item, score: 1 };
      if (aliases.some(a => a.startsWith(q))) return { item, score: 2 };
      if (title.includes(q)) return { item, score: 3 };
      if (aliases.some(a => a.includes(q))) return { item, score: 4 };
      if (sub.includes(q)) return { item, score: 5 };
      return null;
    })
    .filter((entry): entry is { item: SlashCommandItem; score: number } => entry !== null);
  scored.sort((a, b) => a.score - b.score);
  return scored.map(entry => entry.item);
}

function SlashPreview({ item }: { item: SlashCommandItem }) {
  let body: ReactNode;
  switch (item.preview) {
    case "paragraph":
      body = <div className="sl-slash-pv-body">直接开始输入普通正文内容，支持行内格式与链接。</div>;
      break;
    case "h1":
      body = <>
        <div className="sl-slash-pv-h1">一级标题</div>
        <div className="sl-slash-pv-caption">用于文档核心章节与顶层结构。</div>
      </>;
      break;
    case "h2":
      body = <>
        <div className="sl-slash-pv-h2">二级标题</div>
        <div className="sl-slash-pv-caption">用于划分主要主题与模块。</div>
      </>;
      break;
    case "h3":
      body = <>
        <div className="sl-slash-pv-h3">三级标题</div>
        <div className="sl-slash-pv-caption">用于细分小节与要点标题。</div>
      </>;
      break;
    case "bullet":
      body = <ul className="sl-slash-pv-list">
        <li>梳理关键结论</li>
        <li>拆解执行细节</li>
        <li>保持条目清晰</li>
      </ul>;
      break;
    case "numbered":
      body = <ol className="sl-slash-pv-list sl-slash-pv-ol">
        <li>定位问题根因</li>
        <li>实现最小改动</li>
        <li>验证并提交</li>
      </ol>;
      break;
    case "check":
      body = <div className="sl-slash-pv-checks">
        <div className="sl-slash-pv-check" data-done="true"><span className="sl-slash-pv-box" /><span>确认交互细节</span></div>
        <div className="sl-slash-pv-check"><span className="sl-slash-pv-box" /><span>补齐边界测试</span></div>
      </div>;
      break;
    case "quote":
      body = <div className="sl-slash-pv-quote">
        <span>先让交互稳定、无闪烁，再打磨克制的过渡曲线。</span>
      </div>;
      break;
    case "code":
      body = <div className="sl-slash-pv-code">
        <span className="sl-slash-pv-code-lang">ts</span>
        <code>{"const rect = caretRect();"}</code>
      </div>;
      break;
    case "divider":
      body = <div className="sl-slash-pv-divider">
        <div className="sl-slash-pv-caption">上一节内容</div>
        <hr />
        <div className="sl-slash-pv-caption">下一节内容</div>
      </div>;
      break;
    case "table":
      body = <div className="sl-slash-pv-table" aria-hidden="true">
        <div><span>名称</span><span>状态</span></div>
        <div><span>斜杠菜单</span><span>已完成</span></div>
        <div><span>链接胶囊</span><span>进行中</span></div>
      </div>;
      break;
    case "image":
      body = <div className="sl-slash-pv-media">
        <ImageIcon aria-hidden="true" />
        <span>拖拽、上传或直接粘贴剪贴板图片</span>
      </div>;
      break;
    case "file":
      body = <div className="sl-slash-pv-media">
        <FileUp aria-hidden="true" />
        <span>嵌入参考文件到当前段落</span>
      </div>;
      break;
  }

  return <div className="sl-slash-preview" aria-hidden="true">
    <div key={item.id} className="sl-slash-preview-stage">
      {body}
    </div>
  </div>;
}

export function SlashMenu({
  items,
  selectedIndex,
  onItemClick,
}: SuggestionMenuProps<SlashCommandItem>) {
  const editor = useBlockNoteEditor();
  const query = useExtensionState(SuggestionMenu, {
    editor,
    selector: state => state?.query ?? "",
  }) ?? "";

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const listInnerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  const activeIndex = hoveredIndex !== null && hoveredIndex < items.length
    ? hoveredIndex
    : (selectedIndex ?? 0);
  const activeItem = items[activeIndex] ?? items[0];

  // Clear pointer override when keyboard navigation moves selectedIndex.
  useEffect(() => {
    setHoveredIndex(null);
  }, [selectedIndex, query]);

  useEffect(() => {
    const target = itemRefs.current[selectedIndex ?? 0];
    target?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const groups = useMemo(() => {
    const result: Array<{ name: string; entries: Array<{ item: SlashCommandItem; index: number }> }> = [];
    const byName = new Map<string, { name: string; entries: Array<{ item: SlashCommandItem; index: number }> }>();
    items.forEach((item, index) => {
      const name = item.group ?? "基础块";
      let group = byName.get(name);
      if (!group) {
        group = { name, entries: [] };
        byName.set(name, group);
        result.push(group);
      }
      group.entries.push({ item, index });
    });
    return result;
  }, [items]);

  const { height, animate } = useAnimatedHeight(
    listInnerRef,
    316,
    `${items.length}:${query}`,
  );

  if (!items.length) {
    return <div className="bn-suggestion-menu sl-slash-menu sl-slash-empty" role="listbox" aria-label="块命令菜单">
      <div className="sl-slash-empty-text">没有匹配的块命令</div>
    </div>;
  }

  return <div
    className="bn-suggestion-menu sl-slash-menu"
    data-animate-height={animate ? "true" : "false"}
    style={height ? { height } : undefined}
    onMouseDown={e => e.preventDefault()}
  >
    <div className="sl-slash-list" role="listbox" aria-label="块命令菜单">
      <div ref={listInnerRef} className="sl-slash-list-inner">
        {groups.map(group => (
          <div key={group.name} className="sl-slash-group" role="group" aria-label={group.name}>
            <div className="sl-slash-group-label">{group.name}</div>
            {group.entries.map(({ item, index }) => {
              const isSelected = index === activeIndex;
              return <div
                key={item.id}
                ref={el => { itemRefs.current[index] = el; }}
                role="option"
                aria-selected={isSelected}
                data-active={isSelected ? "true" : "false"}
                className="sl-slash-item"
                onPointerMove={e => {
                  if (lastPointer.current?.x === e.clientX && lastPointer.current?.y === e.clientY) return;
                  lastPointer.current = { x: e.clientX, y: e.clientY };
                  if (hoveredIndex !== index) setHoveredIndex(index);
                }}
                onClick={() => onItemClick?.(item)}
              >
                <span className="sl-slash-tile" aria-hidden="true">
                  {item.tileLabel ? <span className="sl-slash-tile-text">{item.tileLabel}</span> : item.icon}
                </span>
                <span className="sl-slash-copy">
                  <span className="sl-slash-title">{highlightQuery(item.title, query)}</span>
                  {item.subtext && <span className="sl-slash-sub">{item.subtext}</span>}
                </span>
                {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
              </div>;
            })}
          </div>
        ))}
      </div>
    </div>
    {activeItem && <SlashPreview item={activeItem} />}
  </div>;
}
