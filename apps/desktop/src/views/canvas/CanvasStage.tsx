import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { MaximizeIcon, MinusIcon, PlusIcon, WorkflowIcon } from "lucide-react";
import { cn } from "@sololab/ui";
import {
  fit, initialCamera, maxSize, minSize, zoomAt,
  type Camera, type Connection, type Frame, type Point,
} from "./model";

import { FrameContent } from "./FrameContent";

type Drag = {
  pointer: number;
  start: Point;
  camera: Camera;
  frame?: Frame;
  resize: boolean;
};

function draggedFrame(frame: Frame, dx: number, dy: number, resize: boolean) {
  const clamp = (n: number) => Math.max(minSize, Math.min(maxSize, n));
  if (resize) return { ...frame, width: clamp(frame.width + dx), height: clamp(frame.height + dy) };
  return { ...frame, x: frame.x + dx, y: frame.y + dy };
}

export function CanvasStage({
  themeCss, transition, navigate, showFlow, toggleFlow, frames, selected, visible, playing, fitKey, onSelect, onChange, onEdit, children,
}: {
  themeCss: string;
  transition: Connection["transition"];
  navigate: (link: Connection) => void;
  showFlow: boolean;
  toggleFlow: () => void;
  frames: Frame[];
  selected?: Frame;
  visible: boolean;
  playing: boolean;
  fitKey: number;
  onSelect: (id?: string) => void;
  onChange: (frame: Frame) => void;
  onEdit: () => void;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Frame>();
  const [camera, setCamera] = useState(initialCamera);
  const overview = useRef<Camera | null>(null);
  const [pan, setPan] = useState(false);
  const bounds = useRef(frames);
  useLayoutEffect(() => { bounds.current = frames; }, [frames]);

  function fitAll() {
    const rect = viewport.current!.getBoundingClientRect();
    if (playing && selected) {
      setCamera(fit([selected], rect));
    } else {
      setCamera(fit(bounds.current, rect));
    }
  }

  useLayoutEffect(() => {
    const el = viewport.current!;
    if (playing) {
      overview.current ??= camera;
      fitAll();
    } else if (overview.current) {
      setCamera(overview.current);
      overview.current = null;
    } else {
      fitAll();
    }
    let width = el.clientWidth;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width && el.clientHeight === height) return;
      width = el.clientWidth;
      height = el.clientHeight;
      if (width > 0 && !drag.current) fitAll();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitKey, playing, playing ? selected?.id : undefined]);

  useEffect(() => {
    const el = viewport.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (drag.current) return;
      const rect = el.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setCamera((prev) => event.ctrlKey || event.metaKey
        ? zoomAt(prev, point, prev.zoom * Math.exp(-event.deltaY * 0.008))
        : { ...prev, x: prev.x - event.deltaX, y: prev.y - event.deltaY });
    }
    // WKWebView reports trackpad pinch via gesture events.
    let scale = 1;
    function pinch(event: Event) {
      event.preventDefault();
      const gesture = event as MouseEvent & { scale: number };
      const rect = el.getBoundingClientRect();
      const point = { x: gesture.clientX - rect.left, y: gesture.clientY - rect.top };
      const ratio = gesture.scale / scale;
      scale = gesture.scale;
      if (event.type === "gesturestart") return;
      if (Number.isFinite(ratio) && ratio > 0) setCamera((prev) => zoomAt(prev, point, prev.zoom * ratio));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", pinch);
    el.addEventListener("gesturechange", pinch);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", pinch);
      el.removeEventListener("gesturechange", pinch);
    };
  }, []);

  function zoom(factor?: number) {
    const el = viewport.current!;
    const point = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    setCamera((prev) => zoomAt(prev, point, factor ? prev.zoom * factor : 1));
  }

  function start(event: PointerEvent, frame?: Frame, resize = false) {
    if (!event.isPrimary || event.button !== 0) return;
    event.stopPropagation();
    viewport.current!.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pan && (frame || !playing)) onSelect(frame?.id);
    drag.current = {
      pointer: event.pointerId, camera, frame: pan ? undefined : frame, resize,
      start: { x: event.clientX, y: event.clientY },
    };
  }

  function move(event: PointerEvent, finish = false) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const dx = event.clientX - d.start.x;
    const dy = event.clientY - d.start.y;
    if (d.frame) {
      const frame = draggedFrame(d.frame, Math.round(dx / d.camera.zoom), Math.round(dy / d.camera.zoom), d.resize);
      if (finish) {
        if (dx || dy) onChange(frame);
      } else setPreview(frame);
    } else {
      setCamera({ ...d.camera, x: d.camera.x + dx, y: d.camera.y + dy });
    }
    if (finish) cancel();
  }

  function cancel() {
    drag.current = null;
    setPreview(undefined);
  }

  const { zoom: z, x, y } = camera;
  const step = 20 * z * 2 ** Math.round(Math.log2(1 / z));
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-oreo-subtle">
      <div
        aria-label="设计画布" tabIndex={0} ref={viewport}
        className="absolute inset-0 cursor-grab touch-none overflow-clip outline-none select-none active:cursor-grabbing"
        style={{
          backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 15%, transparent) 0.85px, transparent 1px)",
          backgroundSize: `${step}px ${step}px`, backgroundPosition: `${x}px ${y}px`,
        }}
        onPointerDown={(e) => start(e)}
        onPointerMove={(e) => move(e)}
        onPointerUp={(e) => move(e, true)}
        onLostPointerCapture={cancel}
        onKeyUp={(e) => { if (e.code === "Space") setPan(false); }}
        onBlur={() => setPan(false)}
        onKeyDown={(e) => {
          if (e.code === "Space") {
            e.preventDefault();
            setPan(true);
          }
          if (e.key === "Escape") { cancel(); onSelect(); }
        }}
      >
        {showFlow && !playing && (
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible text-blue-500">
            <defs>
              <marker id="canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0 0L10 5L0 10Z" fill="currentColor" />
              </marker>
            </defs>
            {frames.map((from) => from.links?.map((link, i) => {
              const to = frames.find((item) => item.id === link.target);
              if (!to) return null;
              const start = preview?.id === from.id ? preview : from;
              const end = preview?.id === to.id ? preview : to;
              const forward = end.x >= start.x;
              const ax = x + (start.x + (forward ? start.width : 0)) * z;
              const bx = x + (end.x + (forward ? 0 : end.width)) * z;
              const ay = y + (start.y + start.height * (i + 1) / (from.links!.length + 1)) * z;
              const by = y + (end.y + end.height / 2) * z;
              const mid = (ax + bx) / 2;
              return <path key={from.id + i} d={`M${ax} ${ay} C${mid} ${ay} ${mid} ${by} ${bx} ${by}`} stroke="currentColor"
                strokeWidth={1.5} fill="none" markerEnd="url(#canvas-arrow)" />;
            }))}
          </svg>
        )}
        {frames.map((original) => {
          const frame = preview?.id === original.id ? preview : original;
          const active = frame.id === selected?.id;
          const play = active && playing;
          return (
            <div
              key={frame.id}
              className={cn("absolute", pan ? "cursor-grab" : "cursor-move", active && "z-10")}
              style={{
                left: x + frame.x * z, top: y + frame.y * z,
                width: frame.width * z, height: frame.height * z,
              }}
              onPointerDown={(e) => start(e, frame)}
              onDoubleClick={pan ? undefined : onEdit}
            >
              <div className={cn("absolute inset-x-0 bottom-full flex h-7 items-center gap-2 text-[11px]",
                active ? "font-medium text-foreground" : "text-oreo-secondary")}>
                <span className="truncate">{frame.name}</span>
                {frame.width * z > 145 && <span className="ml-auto shrink-0 tabular-nums">{frame.width} × {frame.height}</span>}
              </div>
              <div className={cn("h-full w-full overflow-hidden bg-white shadow-sm ring-1", active ? "ring-blue-500" : "ring-black/10")}>
                <FrameContent frame={frame} visible={visible} play={play} zoom={z} many={frames.length > 8}
                  themeCss={themeCss} transition={transition} navigate={navigate} />
              </div>
              {active && !play && (
                <div
                  title="拖动调整画板尺寸"
                  className="absolute -right-2.5 -bottom-2.5 grid size-5 cursor-nwse-resize place-items-center"
                  onPointerDown={(e) => start(e, frame, true)}
                >
                  <div className="size-2.5 rounded-[2px] border border-blue-500 bg-white" />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {children}
      {frames.length > 0 && (
        <div className="absolute inset-x-0 bottom-4 flex justify-center pointer-events-none">
          <div className="pointer-events-auto flex items-center rounded-xl border border-oreo-border-subtle bg-oreo-elevated p-1 shadow-md">
            {!playing && frames.some((frame) => frame.links?.length) && (
              <button className="canvas-action aria-pressed:bg-blue-500/15" aria-pressed={showFlow} title="显示原型连线"
                aria-label="显示原型连线" onClick={toggleFlow}><WorkflowIcon /></button>
            )}
            <button className="canvas-action" title="缩小" aria-label="缩小" onClick={() => zoom(0.8)}><MinusIcon /></button>
            <button className="canvas-action min-w-14 text-xs tabular-nums" title="恢复 100%" onClick={() => zoom()}>{Math.round(z * 100)}%</button>
            <button className="canvas-action" title="放大" aria-label="放大" onClick={() => zoom(1.25)}><PlusIcon /></button>
            <div className="mx-1 h-4 border-l border-oreo-border" />
            <button className="canvas-action" title={playing ? "适应当前画板" : "展示全部画板"}
              aria-label={playing ? "适应当前画板" : "展示全部画板"} onClick={fitAll}><MaximizeIcon /></button>
          </div>
        </div>
      )}
    </div>
  );
}
