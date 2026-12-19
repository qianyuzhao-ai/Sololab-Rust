import { matchesKey, type Shortcut } from "@sololab/ui";
import { useEffect, useRef, useState } from "react";

export function usePaneWidth(side: "left" | "right", available: number) {
  const left = side === "left";
  const direction = left ? 1 : -1;
  const key = left ? "sololab-sidebar-width" : "sololab-inspector-width";
  const cssVar = left ? "--sidebar-width" : "--inspector-width";
  const defaultWidth = left ? 248 : 468;
  const min = left ? 200 : 320;
  const limit = left ? 420 : Infinity;
  const [preferred, setPreferred] = useState(() => {
    const saved = Number(localStorage.getItem(key));
    return Number.isFinite(saved) && saved >= min && saved <= limit ? saved : defaultWidth;
  });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointer: number;
    offset: number;
    width: number;
    pending: number | null;
    raf: number;
    pane: HTMLElement | null;
    handle: HTMLDivElement | null;
  } | null>(null);

  const max = Math.max(min, Math.min(limit, available));
  const width = Math.min(preferred, max);
  const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)));

  function commit(value: number, persist: boolean) {
    const next = clamp(value);
    setPreferred(next);
    if (persist) localStorage.setItem(key, String(next));
  }

  function endDrag(persist: boolean) {
    const active = dragRef.current;
    if (!active) return;
    if (active.raf) cancelAnimationFrame(active.raf);
    const finalWidth = active.pending ?? active.width;
    dragRef.current = null;
    delete document.documentElement.dataset.resizingPane;
    setDragging(false);
    commit(finalWidth, persist);
  }

  useEffect(() => {
    return () => {
      const active = dragRef.current;
      if (active?.raf) cancelAnimationFrame(active.raf);
      dragRef.current = null;
      delete document.documentElement.dataset.resizingPane;
    };
  }, []);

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
      data-dragging={dragging}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        document.documentElement.dataset.resizingPane = "true";
        dragRef.current = {
          pointer: event.pointerId,
          offset: direction * event.clientX - width,
          width,
          pending: null,
          raf: 0,
          pane: event.currentTarget.parentElement,
          handle: event.currentTarget,
        };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const active = dragRef.current;
        if (!active || active.pointer !== event.pointerId) return;
        const next = clamp(direction * event.clientX - active.offset);
        if (next === (active.pending ?? active.width)) return;
        active.pending = next;
        if (!active.raf) {
          active.raf = requestAnimationFrame(() => {
            const current = dragRef.current;
            if (!current || current.pending == null) return;
            const applied = current.pending;
            current.raf = 0;
            current.width = applied;
            current.pending = null;
            current.pane?.style.setProperty(cssVar, `${applied}px`);
            current.handle?.setAttribute("aria-valuenow", String(applied));
            current.handle?.setAttribute("aria-valuetext", `${applied} 像素`);
          });
        }
      }}
      onPointerUp={(event) => {
        if (dragRef.current?.pointer === event.pointerId) {
          endDrag(true);
        }
      }}
      onPointerCancel={() => endDrag(false)}
      onLostPointerCapture={() => endDrag(false)}
      onDoubleClick={() => commit(defaultWidth, true)}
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
        commit(target[1], true);
      }}
    />
  );
  return { width, handle };
}
