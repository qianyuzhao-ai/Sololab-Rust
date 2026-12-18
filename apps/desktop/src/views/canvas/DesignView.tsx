import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FocusIcon, MessageSquarePlusIcon, MinusIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { cn } from "@sololab/ui";
import { chatPrompt, type CanvasElement, type Frame } from "./model";
import {
  canContain, canMove, changeStyle, changeStyles, designSource, insertLayer, moveLayer, patchStyle,
  replaceText, styleDeclarations, type DropSide, type Layer, type SourceEdit, type StyleChanges, type snippets,
} from "./designSource";
import { LayoutPanel, TextField } from "./LayoutPanel";
import { MoveHandle } from "./MoveHandle";
import { basicProperties, properties, readBounds, type Property, type Bounds, type Box, type Pick } from "./designChannel";
import runtime from "./designRuntime.js?raw";

const empty: Bounds = { selection: null, hover: null };

function designDocument(template: string, token: string, marker: string) {
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; script-src 'nonce-${token}'`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    <script nonce="${token}" data-marker="${marker}">${runtime}</script>${template}`;
}

function Outline({ box, scale, selected }: { box: Box; scale: number; selected?: boolean }) {
  if (!box.width && !box.height) return null;
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute border border-blue-500", selected ? "ring-1 ring-blue-500" : "bg-blue-500/10")}
      style={{ left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale }}
    />
  );
}

const labels: Record<Property, string> = {
  width: "宽度", height: "高度", "border-radius": "圆角", "font-size": "字号",
  display: "布局", position: "定位", "flex-direction": "排列方向", "flex-wrap": "换行",
  "align-items": "对齐", "justify-content": "分布", "align-self": "自身对齐",
  "grid-template-columns": "网格列模板", "grid-auto-flow": "自动排列",
  "grid-column": "网格列", "grid-row": "网格行", "flex-grow": "增长比例",
  left: "左", top: "上", right: "右", bottom: "下",
  padding: "内边距", gap: "间距", color: "文字颜色", "background-color": "背景色",
};

function compactColor(value: string) {
  const match = value.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  return match ? "#" + match.slice(1).map((n) => Number(n).toString(16).padStart(2, "0")).join("") : value;
}

function PropertyField({ name, value, inline, onChange }: {
  name: Property;
  value: string;
  inline?: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const color = name.endsWith("color");
  const display = color ? compactColor(value) : value;
  const raw = draft?.trim() ?? "";
  const css = !color && !["grid-row", "grid-column", "flex-grow"].includes(name) && /^\d*\.?\d+$/.test(raw) ? raw + "px" : raw;
  const valid = (!css || CSS.supports(name, css)) && !/[;{}]/.test(css);
  const label = labels[name];
  return (
    <div className="grid min-w-0 gap-1">
      <span className="flex h-4 items-center gap-1 text-oreo-secondary">
        {color && <span className="size-3 rounded border border-oreo-border" style={{ backgroundColor: value }} />}
        {label}
        {inline !== undefined && (
          <button
            className="ml-auto cursor-pointer text-oreo-secondary" type="button" title={`清除内联${label}`}
            aria-label={`清除内联${label}`} onClick={() => onChange("")}
          ><Undo2Icon size={12} /></button>
        )}
      </span>
      <input
        aria-label={label} aria-invalid={!valid}
        className="h-7 w-full min-w-0 rounded-md border border-transparent bg-oreo-subtle px-1.5 text-xs tabular-nums focus:border-oreo-border-focus focus:outline-none aria-invalid:border-red-500"
        value={draft ?? inline ?? display}
        title={`计算值 ${value} · ${inline === undefined ? "输入以添加内联样式" : "内联样式 " + inline}`}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== undefined && valid && css !== inline && (css || inline)) onChange(css);
          setDraft(undefined);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && valid) event.currentTarget.blur();
          if (event.key === "Escape") {
            event.stopPropagation();
            setDraft(undefined);
          }
        }}
      />
    </div>
  );
}

function Properties({ layer, pick, onStyle, onQuote, onText, onInsert }: {
  onInsert: (kind: keyof typeof snippets) => void;
  onText: (value: string) => void;
  onQuote: () => void;
  layer: Layer;
  pick: Pick;
  onStyle: (style: string | null, preview: boolean) => void;
}) {
  const declarations = useMemo(() => {
    try { return styleDeclarations(layer.style).fields; } catch { return null; }
  }, [layer.style]);
  const [layout, setLayout] = useState(false);
  const inline = Object.fromEntries(Array.from(declarations ?? [], ([name, node]) => [name, node.value]));
  function field(name: Property) {
    return <PropertyField key={name} name={name} value={pick.computed[name]}
      inline={inline[name]} onChange={(value) => change(name, value, true)} />;
  }
  const [radius, setRadius] = useState<number>();
  const base = Number.parseFloat(pick.computed["border-radius"]) || 0;
  const limit = Math.max(64, Math.ceil(Number.parseFloat(declarations?.get("border-radius")?.value ?? "") || 0));
  function change(name: Property, value: string, commit: boolean) {
    onStyle(changeStyle(layer, name, value), !commit);
  }
  function finish() {
    if (radius === undefined) return;
    change("border-radius", radius + "px", true);
    setRadius(undefined);
  }
  return (
    <div className="min-h-0 overflow-auto p-3">
      <div className="mb-2 flex items-center justify-between gap-1">
        <strong className="truncate font-medium">{layer.tag} · L{layer.line}</strong>
        <span className="shrink-0 tabular-nums text-oreo-secondary">{Math.round(pick.width)} × {Math.round(pick.height)}</span>
        <button type="button" className="canvas-action" title="引用选中元素到对话" aria-label="引用选中元素到对话" onClick={onQuote}>
          <MessageSquarePlusIcon />
        </button>
      </div>
      <div className="mb-2 flex gap-0.5 rounded-lg bg-oreo-subtle p-0.5">
        {["样式", "布局"].map((name, index) => (
          <button type="button" key={name} aria-pressed={layout === !!index}
            className="h-6 flex-1 cursor-pointer rounded-md text-oreo-secondary aria-pressed:bg-oreo-elevated aria-pressed:text-foreground aria-pressed:shadow-sm"
            onClick={() => setLayout(!!index)}>{name}</button>
        ))}
      </div>
      {!declarations ? <p>无法安全解析内联样式，请在源码中编辑。</p> : layout ? (
        <LayoutPanel layer={layer} pick={pick} field={field} inline={inline} insert={onInsert}
          change={(values) => onStyle(changeStyles(layer, values), false)} />
      ) : (
        <>
          {layer.text !== null && <TextField value={layer.text} onChange={onText} />}
          <div className="grid grid-cols-2 gap-2.5">
            {basicProperties.map(field)}
          </div>
          <div className="mt-3 flex justify-between text-oreo-secondary">
            <span>圆角预览</span><span>{radius !== undefined ? radius + "px" : pick.computed["border-radius"]}</span>
          </div>
          <input
            type="range" aria-label="调整圆角" min="0" max={limit} value={radius ?? base}
            className="w-full cursor-pointer accent-blue-500"
            onChange={(event) => {
              setRadius(event.target.valueAsNumber);
              change("border-radius", event.target.value + "px", false);
            }}
            onPointerUp={finish} onBlur={finish} onKeyUp={finish}
            onPointerCancel={() => { setRadius(undefined); onStyle(layer.style, true); }}
          />
          <p className="mt-2 text-[11px] leading-4 text-oreo-secondary">
            数字默认使用 px。回车写入当前元素的内联样式，Esc 取消输入。
          </p>
        </>
      )}
    </div>
  );
}

export default function DesignView({ element, frame, onChange, onInsertIntoChat }: {
  element: React.RefObject<CanvasElement | undefined>;
  frame: Frame;
  onChange: (frame: Frame) => void;
  onInsertIntoChat: (payload: { text: string }) => void;
}) {
  const [marker] = useState(() => "data-sl-" + crypto.randomUUID());
  const { layers, template } = useMemo(() => designSource(frame.html, marker), [frame.html, marker]);
  const token = useMemo(() => crypto.randomUUID(), [template]);
  const srcDoc = useMemo(() => designDocument(template, token, marker), [template, token, marker]);
  const area = useRef<HTMLDivElement>(null);
  const port = useRef<MessagePort | null>(null);
  const [ready, setReady] = useState<MessagePort>();
  const [bounds, setBounds] = useState<Bounds>(empty);
  const [auto, setAuto] = useState(1);
  const [zoom, setZoom] = useState<number>();
  const scale = zoom ?? auto;
  const { selection, hover } = bounds;
  const selected = selection && layers[selection.id];
  useLayoutEffect(() => {
    if (!selected || !selection) return;
    const { id, tag, label, line, column } = selected;
    element.current = {
      info: { id, tag, label, line, column, computed: selection.computed },
      edit(styles) {
        const changes: StyleChanges = {};
        for (const [key, value] of Object.entries(styles)) {
          if (!properties.includes(key as Property) || typeof value !== "string" ||
            value.length > 512 || /[;{}]/.test(value) || (value && !CSS.supports(key, value))) {
            throw new Error("Unsupported CSS property or invalid value: " + key);
          }
          changes[key as Property] = value;
        }
        return patchStyle(frame.html, selected, changeStyles(selected, changes));
      },
    };
    return () => { element.current = undefined; };
  }, [element, frame.html, selected, selection]);

  const focusAfterEdit = useRef<number | null>(null);
  const dragging = useRef<Layer | null>(null);
  const [drop, setDrop] = useState<{ id: number; side: DropSide }>();
  const [notice, setNotice] = useState("");
  const activeRow = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const el = area.current!;
    const observer = new ResizeObserver(() => {
      setAuto(Math.max(0.02, Math.min(1, (el.clientWidth - 32) / frame.width, (el.clientHeight - 32) / frame.height)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [frame.width, frame.height]);

  useLayoutEffect(() => {
    setBounds(empty);
    setReady(undefined);
    return () => { port.current?.close(); port.current = null; };
  }, [token]);

  function connect(target: Window | null) {
    if (!target) return;
    port.current?.close();
    setReady(undefined);
    setBounds(empty);
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    let verified = false;
    port1.onmessage = ({ data }) => {
      if (port.current !== port1) return;
      if (!verified) {
        if (data?.type !== "ready" || data.token !== token) return;
        verified = true;
        setReady(port1);
        return;
      }
      const next = readBounds(data, layers.length);
      if (next) setBounds(next);
    };
    // The sandbox has an opaque origin. Only transfer a fresh, empty channel
    // to this iframe. Source styles are sent after the per-document handshake.
    target.postMessage("design", "*", [port2]);
  }

  function sendStyles(changes: [number, string | null][]) {
    if (ready && ready === port.current) ready.postMessage({ type: "styles", changes, properties });
  }

  useEffect(() => {
    sendStyles(layers.map((item) => [item.id, item.style]));
    if (ready && ready === port.current && focusAfterEdit.current !== null) {
      ready.postMessage({ type: "select", id: focusAfterEdit.current });
      focusAfterEdit.current = null;
    }
  }, [ready, layers, token]);

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);

  function edit(next: SourceEdit | null) {
    if (!next) {
      setNotice("无法移动到这里，请检查容器和标签层级。");
      return;
    }
    setNotice("");
    focusAfterEdit.current = next.focus;
    onChange({ ...frame, html: next.html });
  }

  function move(source: Layer, target: Layer, side: DropSide) {
    if (source === target || layers[source.id] !== source) return;
    edit(moveLayer(frame.html, layers, source, target, side));
  }

  function quote() {
    if (!selected) return;
    const location = `第 ${selected.line} 行第 ${selected.column} 列的 <${selected.tag}>`;
    const label = selected.label ? `「${selected.label}」` : "";
    const instruction = "优先调用 canvas_list 核对选区，再用 element_update 修改选中的元素。若工具不可用，请返回完整的单文件 HTML 代码块。";
    onInsertIntoChat({ text: `我选中了 HTML ${location}${label}，请只调整这个元素。${instruction}\n${chatPrompt(frame, false)}` });
  }

  function setStyle(style: string | null, preview: boolean) {
    if (!selected) return;
    if (preview) return sendStyles([[selected.id, style]]);
    const html = patchStyle(frame.html, selected, style);
    if (html !== frame.html) onChange({ ...frame, html });
  }

  return (
    <div className="canvas-design min-h-0 flex-1">
      <div className="canvas-design-layout">
        <div className="flex min-h-0 min-w-0 flex-col bg-oreo-subtle">
          <div ref={area} className="flex min-h-0 flex-1 overflow-auto p-4">
            <div className="relative m-auto shrink-0 overflow-hidden bg-white shadow-sm" style={{ width: frame.width * scale, height: frame.height * scale }}>
              <iframe
                title={`设计 · ${frame.name}`} sandbox="allow-scripts" referrerPolicy="no-referrer"
                srcDoc={srcDoc} onLoad={(e) => connect(e.currentTarget.contentWindow)}
                className="block origin-top-left border-0"
                style={{ width: frame.width, height: frame.height, transform: `scale(${scale})` }}
              />
              {hover && hover.id !== selection?.id && <Outline box={hover} scale={scale} />}
              {selection && <Outline box={selection} scale={scale} selected />}
              {selected && selection && ready && (
                <MoveHandle key={selected.id} layer={selected} layers={layers} pick={selection} port={ready}
                  scale={scale} onMove={move} onStyle={setStyle} />
              )}
            </div>
          </div>
          {notice && <button role="alert" className="cursor-pointer p-2 text-xs text-destructive" onClick={() => setNotice("")}>{notice}</button>}
          <div className="flex shrink-0 items-center justify-center gap-1 border-t border-oreo-border-subtle bg-oreo-base py-1">
            <button className="canvas-action" aria-label="缩小" onClick={() => setZoom(Math.max(0.02, scale / 1.25))}><MinusIcon /></button>
            <button className="canvas-action tabular-nums" title="恢复 100%" onClick={() => setZoom(1)}>{Math.round(scale * 100)}%</button>
            <button className="canvas-action" aria-label="放大" onClick={() => setZoom(Math.min(4, scale * 1.25))}><PlusIcon /></button>
            <button className="canvas-action" aria-label="适应画板" onClick={() => setZoom(undefined)}><FocusIcon /></button>
          </div>
        </div>
        <div className="canvas-design-tools">
          <div className="flex min-h-0 min-w-0 flex-col">
            <h3 className="px-3 py-2 font-medium">图层 · {layers.length}</h3>
            <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
              {layers.map((layer) => (
                <button key={layer.id} ref={selected?.id === layer.id ? activeRow : null}
                  draggable={canMove(layer)}
                  onDragStart={(event) => {
                    dragging.current = layer;
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", layer.tag);
                  }}
                  onDragOver={(event) => {
                    if (!dragging.current || dragging.current === layer) return;
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    const y = (event.clientY - rect.top) / rect.height;
                    const inside = canContain(layer) && y > 0.25 && y < 0.75;
                    setDrop({ id: layer.id, side: inside ? "inside" : y < 0.5 ? "before" : "after" });
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragging.current && drop?.id === layer.id) move(dragging.current, layer, drop.side);
                    dragging.current = null;
                    setDrop(undefined);
                  }}
                  onDragEnd={() => { dragging.current = null; setDrop(undefined); }}
                  className={cn("flex h-7 w-full cursor-pointer items-center gap-2 rounded-md pr-2 text-left",
                    drop?.id === layer.id && (drop.side === "inside" ? "ring-1 ring-blue-500" :
                      drop.side === "before" ? "border-t-2 border-blue-500" : "border-b-2 border-blue-500"),
                    selected?.id === layer.id ? "bg-blue-500/15 text-blue-600 dark:text-blue-300" : "hover:bg-oreo-hover")}
                  style={{ paddingLeft: Math.min(layer.depth, 7) * 10 + 6 }}
                  aria-pressed={selected?.id === layer.id} disabled={!ready}
                  onClick={() => ready?.postMessage({ type: "select", id: layer.id })}
                >
                  <span className="shrink-0 font-mono text-[11px]">{layer.tag}</span>
                  <span className="truncate">{layer.label}</span>
                </button>
              ))}
            </div>
          </div>
          {selected && selection ? (
            <Properties key={selected.id} layer={selected} pick={selection} onStyle={setStyle} onQuote={quote}
              onText={(value) => edit(replaceText(frame.html, selected, value))}
              onInsert={(kind) => edit(insertLayer(frame.html, selected, kind))} />
          ) : (
            <div className="p-3 leading-5 text-oreo-secondary">
              {!frame.html.trim() ? (
                <button type="button" className="cursor-pointer rounded-md bg-oreo-subtle px-3 py-1 text-foreground"
                  onClick={() => edit({ html: '<main style="display: flex; flex-direction: column; gap: 12px; padding: 24px; min-height: 160px"></main>', focus: 0 })}>
                  添加初始容器
                </button>
              ) : layers.length ? "点击页面元素或选择图层，调整尺寸、间距和颜色。" : "没有可编辑的静态元素。请先在源码中添加 HTML。"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
