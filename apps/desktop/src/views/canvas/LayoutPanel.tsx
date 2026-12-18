import { useState } from "react";
import { BoxIcon, MousePointerClickIcon, TypeIcon } from "lucide-react";
import { canContain, type Layer, type snippets, type StyleChanges } from "./designSource";
import type { Pick, Property } from "./designChannel";
import { pinChanges, pinMode, type Pin } from "./layout";

const align = { normal: "默认", start: "起点", center: "居中", end: "终点", stretch: "拉伸" };
const distribute = { ...align, "space-between": "两端对齐", "space-around": "环绕", "space-evenly": "均分" };
const directions = { row: "横向", column: "纵向", "row-reverse": "横向反转", "column-reverse": "纵向反转" };

function Select({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1 text-oreo-secondary">
      {label}
      <select
        aria-label={label} className="h-7 min-w-0 rounded-md bg-oreo-subtle px-1 text-foreground"
        value={value} onChange={(event) => onChange(event.target.value)}
      >
        {!Object.hasOwn(options, value) && <option value={value}>{value}</option>}
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

export function TextField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [draft, setDraft] = useState<string>();
  return (
    <label className="mb-2 grid gap-1 text-oreo-secondary">
      文本
      <input
        aria-label="文本" className="h-7 w-full rounded-md bg-oreo-subtle px-2 text-foreground"
        value={draft ?? value} onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== undefined && draft !== value) onChange(draft);
          setDraft(undefined);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") setDraft(undefined);
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function LayoutPanel({ layer, pick, inline, field, change, insert }: {
  layer: Layer;
  pick: Pick;
  inline: StyleChanges;
  field: (name: Property) => React.ReactNode;
  change: (values: StyleChanges) => void;
  insert: (kind: keyof typeof snippets) => void;
}) {
  const css = pick.computed;
  const flex = css.display.includes("flex");
  const grid = css.display.includes("grid");
  const positioned = ["fixed", "absolute"].includes(css.position);
  function select(name: Property, label: string, options: Record<string, string>) {
    const value = inline[name] ?? css[name];
    return <Select label={label} value={value} options={options} onChange={(next) => change({ [name]: next })} />;
  }
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2">
        {select("display", "容器布局", { block: "块级", flex: "Flex", grid: "Grid", inline: "行内", "inline-flex": "行内 Flex", "inline-grid": "行内 Grid" })}
        {select("position", "定位方式", { static: "文档流", relative: "相对", absolute: "绝对", fixed: "固定", sticky: "粘性" })}
        {flex && <>
          {select("flex-direction", "排列方向", directions)}
          {select("flex-wrap", "换行", { nowrap: "不换行", wrap: "换行", "wrap-reverse": "反向换行" })}
        </>}
        {grid && <>
          <div className="col-span-2">{field("grid-template-columns")}</div>
          <div className="col-span-2 flex items-center gap-1">
            <span className="mr-auto text-oreo-secondary">等宽列</span>
            {[1, 2, 3, 4].map((n) => (
              <button key={n} type="button" className="canvas-action bg-oreo-subtle" aria-label={`等宽 ${n} 列`}
                onClick={() => change({ "grid-template-columns": `repeat(${n}, minmax(0, 1fr))` })}>{n}</button>
            ))}
          </div>
          {select("grid-auto-flow", "自动排列", { row: "按行", column: "按列", "row dense": "紧密填充" })}
        </>}
        {(flex || grid) && <>
          {select("justify-content", flex ? "主轴分布" : "列分布", distribute)}
          {select("align-items", flex ? "交叉轴对齐" : "行内对齐", align)}
          {field("gap")}
        </>}
        {field("padding")}
      </div>
      {!positioned && (pick.parentDisplay.includes("flex") || pick.parentDisplay.includes("grid")) && (
        <div className="grid grid-cols-2 gap-2 border-t border-oreo-border-subtle pt-2">
          <strong className="col-span-2 font-medium">{pick.parentDisplay.includes("grid") ? "Grid 子项" : "Flex 子项"}</strong>
          {select("align-self", "自身对齐", { auto: "自动", ...align })}
          {pick.parentDisplay.includes("grid") ? <>{field("grid-column")}{field("grid-row")}</> : field("flex-grow")}
        </div>
      )}
      {positioned && (
        <div className="grid grid-cols-2 gap-2 border-t border-oreo-border-subtle pt-2">
          <strong className="col-span-2 font-medium">定位约束</strong>
          {(["horizontal", "vertical"] as const).map((axis) => (
            <Select key={axis} label={axis === "horizontal" ? "水平约束" : "垂直约束"}
              options={axis === "horizontal" ? { start: "左侧", end: "右侧", stretch: "左右拉伸" } :
                { start: "顶部", end: "底部", stretch: "上下拉伸" }}
              value={pinMode(axis, inline)}
              onChange={(mode) => change(pinChanges(axis, mode as Pin, pick))}
            />
          ))}
          {field("left")}{field("right")}{field("top")}{field("bottom")}
        </div>
      )}
      {canContain(layer) && (
        <div className="flex items-center border-t border-oreo-border-subtle pt-2">
          <span className="mr-auto">插入子元素</span>
          <button className="canvas-action" aria-label="插入文本" title="插入文本" onClick={() => insert("text")}><TypeIcon /></button>
          <button className="canvas-action" aria-label="插入按钮" title="插入按钮" onClick={() => insert("button")}><MousePointerClickIcon /></button>
          <button className="canvas-action" aria-label="插入容器" title="插入容器" onClick={() => insert("group")}><BoxIcon /></button>
        </div>
      )}
      <p className="text-[11px] leading-4 text-oreo-secondary">{positioned ? "拖动手柄移动元素，按住 Option 暂停吸附。约束按内联值识别，设置时使用当前像素距离。" : "拖动选框手柄或图层调整顺序。修改只写入当前元素。"}</p>
    </div>
  );
}
