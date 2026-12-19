import { memo, useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import { cn } from "@sololab/ui";
import type { Frame } from "./model";
import {
  anchorPoint, drawingPath, sides, strokeWidths, type AnchorTargets, type Drawing, type Handle, type Ink, type Item,
  type Scale, type TextTarget,
} from "./drawing";

export const inkClasses: Record<Ink, string> = {
  ink: "text-content-primary", blue: "text-tag-blue", purple: "text-tag-purple",
  pink: "text-tag-pink", orange: "text-tag-orange", mint: "text-tag-mint",
};

const textClasses: Record<Scale, string> = { s: "text-body", m: "text-lead", l: "text-display" };

export function labelSize(label: TextTarget) {
  const span = document.createElement("span");
  span.className = cn("invisible absolute whitespace-pre", textClasses[label.kind === "text" ? label.size : "m"]);
  span.textContent = label.text ?? "";
  document.body.append(span);
  const width = span.offsetWidth, height = span.offsetHeight;
  span.remove();
  if (label.kind === "text") return { width: Math.max(1, width), height: Math.max(1, height) };
  const factor = label.kind === "diamond" ? 2 : label.kind === "ellipse" ? Math.SQRT2 : 1;
  return { width: Math.ceil(width * factor) + 20, height: Math.ceil(height * factor) + 16 };
}

function TextEntry({ label, onFinish }: { label: TextTarget; onFinish: (text?: string) => void }) {
  const editor = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = editor.current!;
    el.textContent = label.text ?? "";
    el.focus({ preventScroll: true });
    window.getSelection()?.selectAllChildren(el);
  }, [label.id]);

  function finish(cancel = false) {
    if (done.current) return;
    done.current = true;
    onFinish(cancel ? undefined : editor.current!.innerText.trimEnd());
  }

  const centered = label.kind !== "text";
  return (
    <div ref={editor} role="textbox" aria-label="画布文字" aria-multiline="true" data-canvas-editing
      contentEditable="plaintext-only" spellCheck={false}
      className={cn("canvas-text-entry absolute whitespace-pre select-text", inkClasses[label.color],
        centered ? "-translate-x-1/2 -translate-y-1/2 text-center text-lead" : textClasses[label.size])}
      style={{ left: centered ? label.x + label.width / 2 : label.x, top: centered ? label.y + label.height / 2 : label.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={() => finish()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          finish(event.key === "Escape");
        }
      }}
    />
  );
}

const Mark = memo(function Mark({ item, selected, annotation }: { item: Drawing; selected: boolean; annotation: boolean }) {
  const path = item.kind === "text" ? "" : drawingPath(item);
  const filled = "filled" in item && item.filled;
  return (
    <div data-drawing={item.id} data-kind={item.kind} data-selected={selected || undefined} data-annotation={annotation || undefined}
      className={cn("canvas-drawing absolute", inkClasses[item.color])}
      style={{ left: item.x, top: item.y, width: item.width, height: item.height }}>
      {item.kind === "text" ? (
        <div className={cn("canvas-label whitespace-pre", textClasses[item.size])}>{item.text}</div>
      ) : (
        <svg aria-hidden="true" width="1" height="1" className="block overflow-visible"
          strokeLinejoin="round" strokeLinecap="round">
          {annotation && <path d={path} stroke="var(--color-surface-base)" strokeOpacity="0.85"
            strokeWidth={strokeWidths[item.size] + 2} fill="none" />}
          <path d={path} stroke="currentColor" strokeWidth={strokeWidths[item.size]}
            fill={filled ? "currentColor" : "none"} fillOpacity="0.14" />
          <path className="canvas-ink-target" d={path} fill="none" stroke="transparent"
            data-solid={filled || undefined} />
        </svg>
      )}
      {"filled" in item && item.text && (
        <div className="canvas-label absolute top-1/2 left-1/2 w-max -translate-x-1/2 -translate-y-1/2 text-center text-lead whitespace-pre">{item.text}</div>
      )}
      {selected && <div aria-hidden="true" className="canvas-drawing-outline" />}
    </div>
  );
});

export function Handles({ item, onStart }: {
  item: Item;
  onStart: (event: PointerEvent, item: Item, handle: Handle) => void;
}) {
  const frame = "html" in item;
  if (!frame && item.kind === "text") return null;
  const line = !frame && (item.kind === "line" || item.kind === "arrow");
  if (!line && (!item.width || !item.height)) return null;
  const handles: [Handle, number, number][] = line
    ? [["start", ...item.points[0]], ["end", ...item.points[1]]]
    : [["nw", 0, 0], ["ne", item.width, 0], ["sw", 0, item.height], ["se", item.width, item.height]];
  return (
    <div data-handles={frame ? "frame" : "drawing"} aria-hidden="true" className="absolute z-20" style={{ left: item.x, top: item.y }}>
      {handles.map(([handle, left, top]) => (
        <span key={handle} data-handle={handle} className="canvas-handle" style={{ left, top }}
          onPointerDown={(event) => onStart(event, item, handle)} />
      ))}
    </div>
  );
}

export function DrawingLayer({ frames, drawings, selection, mode, editing, draft, targets, onStart, onEdit, onFinish }: {
  targets?: AnchorTargets;
  frames: Frame[];
  drawings: Drawing[];
  selection: string[];
  mode: "select" | "eraser" | "inactive";
  editing?: TextTarget;
  draft: RefObject<SVGPathElement | null>;
  onStart: (event: PointerEvent, item: Drawing) => void;
  onEdit: (item: TextTarget) => void;
  onFinish: (text?: string) => void;
}) {
  const selected = new Set(selection);
  function target(element: EventTarget) {
    const id = (element as Element).closest("[data-drawing]")?.getAttribute("data-drawing");
    return drawings.find((d) => d.id === id);
  }
  return (
    <div className="canvas-drawings pointer-events-none absolute inset-0" data-mode={mode}
      onPointerDown={(event) => {
        const item = target(event.target);
        if (item) onStart(event, item);
      }}
      onDoubleClick={(event) => {
        const item = target(event.target);
        if (mode === "select" && item && (item.kind === "text" || "filled" in item)) onEdit(item);
      }}>
      {drawings.map((item) => {
        const changing = item.id === editing?.id;
        if (changing && item.kind === "text") return null;
        // HTML can use the opposite color scheme. Give only annotations a
        // contrasting edge, leaving the rest of the paper unaltered.
        const annotation = frames.some((f) => item.x < f.x + f.width && item.x + item.width > f.x &&
          item.y < f.y + f.height && item.y + item.height > f.y);
        return <Mark key={item.id} item={changing && "filled" in item ? { ...item, text: undefined } : item}
          selected={!changing && selected.has(item.id)} annotation={annotation} />;
      })}
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        {targets && Array.from(targets.values(), (item) => (
          <g key={item.id} fill="var(--color-surface-raised)" stroke="var(--color-canvas-selection)"
            strokeWidth="calc(1.5px / var(--canvas-scale))">
            {sides.map((side) => {
              const { x, y } = anchorPoint(item, side);
              return <circle key={side} cx={x} cy={y} r={3.5} className="canvas-anchor" />;
            })}
          </g>
        ))}
        <path ref={draft} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" fillOpacity="0.14" />
      </svg>
      {editing && <TextEntry label={editing} onFinish={onFinish} />}
    </div>
  );
}
