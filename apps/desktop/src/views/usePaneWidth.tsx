import { matchesKey, type Shortcut } from "@sololab/ui";
import { useState } from "react";

export function usePaneWidth(side: "left" | "right", available: number) {
  const left = side === "left";
  const direction = left ? 1 : -1;
  const key = left ? "sololab-sidebar-width" : "sololab-inspector-width";
  const defaultWidth = left ? 248 : 468;
  const min = left ? 200 : 320;
  const limit = left ? 420 : Infinity;
  const [preferred, setPreferred] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return Number.isFinite(saved) && saved >= min && saved <= limit ? saved : defaultWidth;
  });
  const [drag, setDrag] = useState<{ pointer: number; offset: number } | null>(
    null,
  );
  const max = Math.max(min, Math.min(limit, available));
  const width = Math.min(preferred, max);
  function resize(value: number, persist: boolean) {
    const next = Math.max(min, Math.min(max, Math.round(value)));
    setPreferred(next);
    if (persist) localStorage.setItem(key, String(next));
  }

  const handle = (
    <div
      role="separator"
      aria-label={left ? "调整左侧栏宽度" : "调整右侧栏宽度"}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} 像素`}
      tabIndex={0}
      title="拖动调整宽度，双击恢复默认宽度"
      className="sl-sidebar-resizer"
      data-side={side}
      data-dragging={!!drag}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ pointer: event.pointerId, offset: direction * event.clientX - width });
      }}
      onPointerMove={(event) => {
        if (drag?.pointer === event.pointerId)
          resize(direction * event.clientX - drag.offset, false);
      }}
      onPointerUp={(event) => {
        if (drag?.pointer === event.pointerId) {
          resize(direction * event.clientX - drag.offset, true);
          setDrag(null);
        }
      }}
      onPointerCancel={() => setDrag(null)}
      onLostPointerCapture={() => setDrag(null)}
      onDoubleClick={() => resize(defaultWidth, true)}
      onKeyDown={(event) => {
        const targets: [Shortcut, number][] = [
          ["left", width - direction * 8],
          ["right", width + direction * 8],
          ["fastLeft", width - direction * 32],
          ["fastRight", width + direction * 32],
          ["min", min],
          ["max", max],
          ["resetWidth", defaultWidth],
        ];
        const target = targets.find(([id]) => matchesKey(id, event));
        if (!target) return;
        event.preventDefault();
        resize(target[1], true);
      }}
    />
  );
  return { width, handle };
}
