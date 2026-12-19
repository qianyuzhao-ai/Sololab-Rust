import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  GripVerticalIcon, HandIcon, MousePointer2Icon, MaximizeIcon, MessageSquarePlusIcon,
  MinusIcon, PlayIcon, PlusIcon, Redo2Icon, SquareIcon, Trash2Icon, Undo2Icon, WorkflowIcon,
} from "lucide-react";
import { Button, cn } from "@sololab/ui";
import {
  type Camera, type Connection, type Frame, type Point,
} from "./model";

import { useCanvasCamera } from "./useCanvasCamera";
import { edgeSpeed } from "./cameraMath";
import { frameMove } from "./canvasSnap";
import { FrameContent, frameObserver } from "./FrameContent";

type Drag = {
  pointer: number;
  start: Point;
  pointerAt: Point;
  shift: boolean;
  alt: boolean;
  original: string[];
  lastTick?: number;
  hits?: string[];
  camera: Camera;
  mode: "pan" | "move" | "marquee";
  frame?: Frame;
  ids: string[];
  moved: boolean;
  toggle: boolean;
};

type Marquee = { left: number; top: number; width: number; height: number };

export function CanvasStage({
  themeCss, transition, navigate, showFlow, toggleFlow, frames, selected, visible, playing, fitKey, focused, onActivate, selection, onSelect, onChange,
  onDelete, onUndo, onRedo, viewKey, onAsk, onPlay,
}: {
  viewKey: string;
  onAsk: () => void;
  onPlay: () => void;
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
  focused: boolean;
  onActivate: (frame: Frame) => void;
  selection: string[];
  onSelect: (ids: string[]) => void;
  onDelete?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onChange: (frames: Frame[], ids: string[]) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const observe = useMemo(() => frameObserver(viewport), []);
  const [preview, setPreview] = useState<ReturnType<typeof frameMove>>();
  const [box, setBox] = useState<Marquee>();
  const [panning, setPanning] = useState(false);
  const { world, percentage, current, stop, setCamera, schedule, zoom, fitAll } = useCanvasCamera(
    viewport, drag, viewKey, frames, focused ? selected : undefined, fitKey, visible,
  );
  const [space, setSpace] = useState(false);
  const [hand, setHand] = useState(false);
  const [pageSpace, setPageSpace] = useState(false);
  useLayoutEffect(() => { setPageSpace(false); }, [playing, selected?.id, visible]);
  const pan = panning || space || pageSpace || (hand && !focused);

  function runEdit(action?: () => void) {
    if (!action || drag.current || playing) return;
    // A toolbar button may become disabled as a result of the edit.
    viewport.current?.focus({ preventScroll: true });
    action();
  }

  function tool(useHand: boolean) {
    setHand(useHand);
    if (playing) onSelect(selection);
    viewport.current?.focus({ preventScroll: true });
  }

  function start(event: PointerEvent, frame?: Frame) {
    if (!event.isPrimary || drag.current || (event.button !== 0 && event.button !== 1)) return;
    event.stopPropagation();
    event.preventDefault();
    viewport.current!.focus({ preventScroll: true });
    stop();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (focused && !pan && event.button === 0) {
      onSelect([]);
      return;
    }
    const mode = pan || event.button === 1 ? "pan" : frame ? "move" : "marquee";
    let ids = selection;
    if (mode === "pan") setPanning(true);
    else {
      if (!frame) ids = event.shiftKey ? selection : [];
      else if (!selection.includes(frame.id)) ids = event.shiftKey ? [...selection, frame.id] : [frame.id];
      onSelect(ids);
    }
    drag.current = {
      pointer: event.pointerId, camera: current.current, frame, mode, ids, moved: false,
      original: selection, shift: event.shiftKey, alt: event.altKey,
      pointerAt: { x: event.clientX, y: event.clientY },
      toggle: event.shiftKey && !!frame && selection.includes(frame.id),
      start: { x: event.clientX, y: event.clientY },
    };
  }

  function move(event: PointerEvent, finish = false) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const dx = event.clientX - d.start.x;
    const dy = event.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) {
      if (finish) {
        if (d.mode === "move" && d.frame) {
          if (d.toggle) onSelect(d.ids.filter(id => id !== d.frame!.id));
          else if (!event.shiftKey) onSelect([d.frame.id]);
        }
        cancel();
      }
      return;
    }
    d.moved = true;
    d.pointerAt = { x: event.clientX, y: event.clientY };
    d.shift = event.shiftKey;
    d.alt = event.altKey;
    if (d.mode === "pan") {
      setCamera({ ...d.camera, x: d.camera.x + dx, y: d.camera.y + dy });
    } else {
      if (finish) previewDrag(d, true);
      else scheduleDrag(d);
    }
    if (finish) cancel();
  }

  function scheduleDrag(d: Drag) {
    d.lastTick ??= performance.now();
    schedule(function tick(now) {
      if (drag.current !== d || !viewport.current) return;
      const rect = viewport.current.getBoundingClientRect();
      const vx = edgeSpeed(d.pointerAt.x - rect.left, rect.width);
      const vy = edgeSpeed(d.pointerAt.y - rect.top, rect.height);
      if (vx || vy) {
        const dt = Math.max(0, Math.min(32, now - (d.lastTick ?? now))) / 1000;
        d.lastTick = now;
        const { x, y, zoom } = current.current;
        setCamera({ x: x + vx * dt, y: y + vy * dt, zoom });
        schedule(tick);
      } else d.lastTick = undefined;
      previewDrag(d, false);
    });
  }

  function previewDrag(d: Drag, finish: boolean) {
    // The original grab point moves on screen as the viewport scrolls.
    const { x, y, zoom } = current.current;
    const startX = d.start.x + x - d.camera.x;
    const startY = d.start.y + y - d.camera.y;
    const delta = { x: d.pointerAt.x - startX, y: d.pointerAt.y - startY };
    if (d.mode === "marquee") {
      const rect = viewport.current!.getBoundingClientRect();
      const left = Math.min(startX, d.pointerAt.x) - rect.left;
      const top = Math.min(startY, d.pointerAt.y) - rect.top;
      const width = Math.abs(delta.x);
      const height = Math.abs(delta.y);
      setBox({ left, top, width, height });
      const hits = frames.filter(f =>
        x + f.x * zoom >= left && x + (f.x + f.width) * zoom <= left + width &&
        y + f.y * zoom >= top && y + (f.y + f.height) * zoom <= top + height);
      const ids = [...new Set([...d.ids, ...hits.map(f => f.id)])];
      const previous = d.hits ?? d.ids;
      if (ids.length !== previous.length || ids.some((id, i) => id !== previous[i])) onSelect(ids);
      d.hits = ids;
    } else if (d.frame && d.ids.includes(d.frame.id)) {
      const next = frameMove(frames, d.ids, delta, zoom, d.shift, d.alt);
      if (!finish) setPreview(next);
      else if (next.changed) onChange(next.frames, d.ids);
    }
  }

  function cancel(restore = false) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (restore) {
      setCamera(d.camera);
      if (d.mode !== "pan") onSelect(d.original);
    }
    setPanning(false);
    setPreview(undefined);
    setBox(undefined);
  }

  useEffect(() => {
    if (!visible) { setSpace(false); cancel(true); return; }
    const el = viewport.current!;
    function returnFocus(e: MouseEvent) {
      if (e.detail && e.target instanceof Element && e.target.closest(".canvas-zoom, .canvas-toolbar")) {
        el.focus({ preventScroll: true });
      }
    }
    const workspace = el.closest<HTMLElement>(".canvas-workspace");
    workspace?.addEventListener("click", returnFocus);
    function updateModifiers(e: KeyboardEvent) {
      const d = drag.current;
      if (d?.moved && d.mode === "move" && (e.key === "Alt" || e.key === "Shift")) {
        d.shift = e.shiftKey;
        d.alt = e.altKey;
        scheduleDrag(d);
      }
    }
    function keyDown(e: KeyboardEvent) {
      if (!e.repeat) updateModifiers(e);
      if (e.defaultPrevented || e.isComposing || (e.altKey && e.key !== "Escape")) return;
      if (!(e.target instanceof HTMLElement) || e.target.isContentEditable ||
        e.target.closest("input, textarea, select, [role=dialog], .canvas-switcher")) return;
      if (!el.closest(".canvas-workspace")?.contains(e.target) &&
        !(e.target === document.body && el.matches(":hover"))) return;
      const command = e.ctrlKey || e.metaKey;
      const undo = command && e.code === "KeyZ";
      const redo = (undo && e.shiftKey) || (e.ctrlKey && e.code === "KeyY");
      const remove = !command && (e.key === "Delete" || e.key === "Backspace");
      if (undo || redo || remove) {
        if (playing || (remove && e.target === document.body)) return;
        e.preventDefault();
        if (!remove || !e.repeat) runEdit(remove ? onDelete : redo ? onRedo : onUndo);
        return;
      }
      if (command) return;
      if (e.code === "Escape") {
        if (drag.current) cancel(true);
        else onSelect(playing ? selection : []);
      } else if (drag.current) return;
      else if (e.code === "Space" && !e.target.closest("button:focus-visible")) {
        el.focus({ preventScroll: true });
        setSpace(true);
      }
      else if (e.code === "KeyH" && !focused) tool(true);
      else if (e.code === "KeyV" && !focused) tool(false);
      else if (e.shiftKey && e.code === "Digit1") fitAll(frames);
      else if (e.shiftKey && e.code === "Digit2" && selection.length) fitAll(frames.filter(f => selection.includes(f.id)));
      else if (e.shiftKey && e.code === "Digit0") zoom();
      else if (e.code === "Equal" || e.code === "NumpadAdd") zoom(1.25);
      else if (e.code === "Minus" || e.code === "NumpadSubtract") zoom(0.8);
      else if (e.code === "Enter" && selected && !playing && !e.target.closest("button")) onActivate(selected);
      else return;
      e.preventDefault();
    }
    function keyUp(e: KeyboardEvent) {
      updateModifiers(e);
      if (e.code === "Space") { setSpace(false); setPageSpace(false); }
    }
    function blur() { setSpace(false); setPageSpace(false); cancel(true); }
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    return () => {
      workspace?.removeEventListener("click", returnFocus);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  }, [visible, focused, playing, frames, selection, onSelect, onActivate, onDelete, onUndo, onRedo]);

  const askLabel = selected ? "将画板源码插入对话草稿" : "将设计需求模板插入对话草稿";
  const displayed = preview?.frames ?? frames;
  const byId = showFlow && !playing ? new Map(displayed.map(f => [f.id, f])) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-muted">
      <div className="canvas-viewport relative min-h-0 flex-1 overflow-hidden">
        <div
          aria-label="设计画布" tabIndex={0} ref={viewport}
          className={cn("absolute inset-0 touch-none overflow-clip outline-none select-none", panning ? "cursor-grabbing" : pan ? "cursor-grab" : "cursor-default")}
          style={{
            backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 15%, transparent) 0.85px, transparent 1px)",
          }}
          onPointerDown={(e) => start(e)}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onLostPointerCapture={() => cancel(true)}
          onPointerCancel={() => cancel(true)}
        >
          <div ref={world} className="canvas-world absolute inset-0 origin-top-left">
            {byId && (
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible text-focus">
                <defs>
                  <marker id="canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0 0L10 5L0 10Z" fill="currentColor" />
                  </marker>
                </defs>
                {displayed.map((from) => from.links?.map((link, i) => {
                  const to = byId.get(link.target);
                  if (!to) return null;
                  const forward = to.x >= from.x;
                  const ax = from.x + (forward ? from.width : 0);
                  const bx = to.x + (forward ? 0 : to.width);
                  const ay = from.y + from.height * (i + 1) / (from.links!.length + 1);
                  const by = to.y + to.height / 2;
                  const mid = (ax + bx) / 2;
                  return <path key={from.id + i} d={`M${ax} ${ay} C${mid} ${ay} ${mid} ${by} ${bx} ${by}`} stroke="currentColor"
                    strokeWidth="calc(1.5px / var(--canvas-scale))" fill="none" markerEnd="url(#canvas-arrow)" />;
                }))}
              </svg>
            )}
            {!!preview?.guides.length && (
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible" stroke="var(--color-canvas-guide)" strokeWidth="calc(1px / var(--canvas-scale))">
                {preview.guides.map((line, i) => (
                  <line key={i} {...line} shapeRendering="crispEdges" />
                ))}
              </svg>
            )}
            {displayed.map((frame) => {
              const active = selection.includes(frame.id);
              const play = active && playing;
              return (
                <div
                  key={frame.id}
                  className={cn("canvas-frame absolute", pan ? "cursor-inherit" : "cursor-default", active && "z-10")}
                  onDoubleClick={() => { if (!pan && !playing) onActivate(frame); }}
                  data-selectable={!pan && !playing && !box && !preview || undefined}
                  data-selected={active || undefined}
                  style={{
                    left: frame.x, top: frame.y, width: frame.width, height: frame.height,
                  }}
                  onPointerDown={(e) => start(e, frame)}
                >
                  <div className="canvas-frame-heading">
                    <span className="canvas-frame-name" title={frame.previewScripts && !play ? frame.name + " · 双击或按 Enter 进入交互" : frame.name}>
                      {active && <GripVerticalIcon size={14} className="shrink-0" />}
                      <span className="truncate">{frame.name}</span>
                    </span>
                    <span className="canvas-dimensions ml-auto shrink-0 tabular-nums">{frame.width} × {frame.height}</span>
                  </div>
                  <div className={cn("size-full overflow-hidden bg-surface-frame shadow-control ring-1 ring-overlay/40", pan && "pointer-events-none")}>
                    <FrameContent frame={frame} visible={visible} play={play} observe={frames.length > 8 ? observe : undefined}
                      themeCss={themeCss} transition={transition} navigate={play ? navigate : undefined} onHand={setPageSpace} onExit={play ? () => {
                        onSelect(selection);
                        viewport.current?.focus({ preventScroll: true });
                      } : undefined} />
                  </div>
                  {active && (
                    <div aria-hidden="true" className="canvas-frame-outline">
                      <i /><i /><i /><i />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {box && <div aria-hidden className="pointer-events-none absolute z-20 border border-focus bg-highlight/10" style={box} />}
        </div>
      </div>
      <div className="canvas-toolbar" role="toolbar" aria-label="画布工具" aria-orientation="vertical">
        {!focused && <>
          <Button
            variant="tool"
            size="icon" title="选择 (V) · 双击画板进入交互" aria-label="选择" aria-pressed={!pan}
            onClick={() => tool(false)}><MousePointer2Icon /></Button>
          <Button
            variant="tool"
            size="icon" title="平移画布 (H) · 按住空格临时平移" aria-label="平移画布" aria-pressed={pan}
            onClick={() => tool(true)}><HandIcon /></Button>
        </>}
        {!playing && frames.some((frame) => frame.links?.length) && (
          <Button
            variant="tool"
            size="icon" aria-pressed={showFlow} title="显示原型连线"
            aria-label="显示原型连线" onClick={toggleFlow}><WorkflowIcon /></Button>
        )}
        {!playing && <>
          <span className="my-0.5 w-5 border-t border-line" />
          <Button
            variant="ghost"
            size="icon" title="删除选中画板 (Delete / Backspace)" aria-label="删除选中画板"
            disabled={!onDelete} onClick={() => runEdit(onDelete)}><Trash2Icon /></Button>
        </>}
        <Button
          variant="tool"
          size="icon" disabled={!selected} onClick={onPlay}
          aria-label={playing ? "停止" : "播放"} aria-pressed={playing}
          title={playing ? "停止并重置页面" : "聚焦画板并启用交互，仅播放可信内容"}>
          {playing ? <SquareIcon /> : <PlayIcon />}
        </Button>
        <span className="my-0.5 w-5 border-t border-line" />
        <Button variant="ghost" size="icon" title={askLabel} aria-label={askLabel} onClick={onAsk}>
          <MessageSquarePlusIcon />
        </Button>
      </div>
      <div className="canvas-bottom">
        {!playing && <div role="group" aria-label="撤销和重做">
          <Button
            variant="ghost"
            size="icon" title="撤销 (⌘/Ctrl Z)" aria-label="撤销"
            disabled={!onUndo} onClick={() => runEdit(onUndo)}><Undo2Icon /></Button>
          <Button
            variant="ghost"
            size="icon" title="重做 (⌘/Ctrl Shift Z)" aria-label="重做"
            disabled={!onRedo} onClick={() => runEdit(onRedo)}><Redo2Icon /></Button>
        </div>}
        <div className="canvas-zoom" role="group" aria-label="画布缩放">
          <Button variant="ghost" size="icon" title="缩小" aria-label="缩小" onClick={() => zoom(0.8)}><MinusIcon /></Button>
          <Button variant="ghost" aria-label="恢复 100%" className="min-w-12" title="恢复 100%" ref={percentage} onClick={() => zoom()} />
          <Button variant="ghost" size="icon" title="放大" aria-label="放大" onClick={() => zoom(1.25)}><PlusIcon /></Button>
          <div className="mx-1 h-4 border-l border-line" />
          <Button
            variant="ghost"
            size="icon" title={focused ? "适应当前画板" : "展示全部画板"}
            aria-label={focused ? "适应当前画板" : "展示全部画板"} onClick={() => fitAll()}><MaximizeIcon /></Button>
        </div>
      </div>
    </div>
  );
}
