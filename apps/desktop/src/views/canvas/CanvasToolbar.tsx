import type { KeyboardEvent } from "react";
import {
  ArrowUpRightIcon, CircleIcon, CopyIcon, DiamondIcon, EraserIcon, HandIcon, MousePointer2Icon,
  PaintBucketIcon, PencilIcon, SlashIcon, SquareIcon, Trash2Icon, TypeIcon, type LucideIcon,
} from "lucide-react";
import { Button, SegmentedControl, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, cn } from "@sololab/ui";
import { inkClasses } from "./DrawingLayer";
import {
  colors, isShape, shortcuts, sizes, strokeWidths, type CanvasTool, type Drawing, type Style,
} from "./drawing";

const tools: [CanvasTool, string, LucideIcon][] = [
  ["select", "选择", MousePointer2Icon], ["hand", "平移画布", HandIcon],
  ["pen", "画笔", PencilIcon], ["rectangle", "矩形", SquareIcon], ["diamond", "菱形", DiamondIcon],
  ["ellipse", "椭圆", CircleIcon], ["arrow", "箭头", ArrowUpRightIcon], ["line", "直线", SlashIcon],
  ["text", "文字", TypeIcon], ["eraser", "橡皮擦", EraserIcon],
];

const names = { ink: "墨色", blue: "蓝色", purple: "紫色", pink: "粉色", orange: "橙色", mint: "绿色" };
const palette = colors.map((color) => [color,
  <span title={names[color]} className={cn("flex shrink-0", inkClasses[color])}>
    <span className="size-3.5 rounded-pill bg-current" />
    <span className="sr-only">{names[color]}</span>
  </span>,
] as const);
const weights = sizes.map((size, i) => [size,
  <span className="flex shrink-0" title={["细线", "中线", "粗线"][i]}>
    <svg width="14" height="12" aria-hidden="true">
      <path d="M2.5 6H11.5" stroke="currentColor" strokeLinecap="round" strokeWidth={strokeWidths[size]} />
    </svg>
    <span className="sr-only">{["细线", "中线", "粗线"][i]}</span>
  </span>,
] as const);
const fontSizes = sizes.map((size, i) => [size, ["小", "中", "大"][i]] as const);

export function DrawingStyle({ tool, style, selected, onChange }: {
  tool: CanvasTool;
  style: Style;
  selected: Drawing[];
  onChange: (change: Partial<Style>) => void;
}) {
  if (tool === "hand" || tool === "eraser" || (tool === "select" && !selected.length)) return null;
  const first = tool === "select" ? selected[0] : undefined;
  const text = (first?.kind ?? tool) === "text";
  const color = first && selected.some((d) => d.color !== first.color) ? "mixed" : first?.color ?? style.color;
  const size = first && selected.some((d) => d.size !== first.size) ? "mixed" : first?.size ?? style.size;
  const shapes = selected.filter((item) => "filled" in item);
  const filled = shapes.length ? shapes.every((s) => s.filled) : style.filled;
  const mixedFill = !filled && shapes.some((s) => s.filled);
  return (
    <div className="canvas-options canvas-style" role="group" aria-label="绘图样式">
      <SegmentedControl label="颜色" size="sm" className="w-40" options={palette} value={color}
        onValueChange={(color) => { if (color !== "mixed") onChange({ color }); }} />
      <SegmentedControl label={text ? "字号" : "线宽"} size="sm" className="w-22"
        options={text ? fontSizes : weights} value={size}
        onValueChange={(size) => { if (size !== "mixed") onChange({ size }); }} />
      {(!!shapes.length || isShape(tool)) && (
        <Button variant="ghost" size="icon-sm" title="填充图形" aria-label="填充图形" aria-pressed={mixedFill ? "mixed" : filled}
          onClick={() => onChange({ filled: !filled })}><PaintBucketIcon /></Button>
      )}
    </div>
  );
}

function navigateToolbar(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
  const current = controls.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  if (event.key === "Home") controls[0].focus();
  else if (event.key === "End") controls.at(-1)!.focus();
  else controls[(current + (event.key === "ArrowUp" ? -1 : 1) + controls.length) % controls.length].focus();
}

export function CanvasToolbar({ tool, choose, onDuplicate, onDelete }: {
  tool: CanvasTool;
  choose: (next: CanvasTool) => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}) {
  return (
    <TooltipProvider delayDuration={500} skipDelayDuration={300}>
      <div className="canvas-toolbar" role="toolbar" aria-label="画布工具" aria-orientation="vertical" onKeyDown={navigateToolbar}>
        {tools.map(([key, label, Icon]) => (
          <Tooltip key={key}>
            <TooltipTrigger asChild>
              <Button variant="tool" size="icon" aria-label={label} aria-keyshortcuts={shortcuts[key]}
                tabIndex={tool === key ? 0 : -1} aria-pressed={tool === key} onClick={() => choose(key)}>
                <Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left" sideOffset={8}>{label} · {shortcuts[key]}</TooltipContent>
          </Tooltip>
        ))}
        <span className="my-0.5 w-5 border-t border-line" />
        <Button variant="ghost" size="icon" aria-label="复制选中内容" title="复制选中内容 (⌘/Ctrl D)"
          tabIndex={-1} disabled={!onDuplicate} onClick={onDuplicate}><CopyIcon /></Button>
        <Button variant="ghost" size="icon" title="删除选中内容 (Delete / Backspace)" aria-label="删除选中内容"
          tabIndex={-1} disabled={!onDelete} onClick={onDelete}><Trash2Icon /></Button>
      </div>
    </TooltipProvider>
  );
}
