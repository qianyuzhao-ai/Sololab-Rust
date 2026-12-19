import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent } from "react";
import { resizeFrame, type Bounds, type Camera, type Corner, type Frame, type Point, type Size } from "./model";
import { frameMove, type Guide } from "./canvasSnap";
import { edgeSpeed } from "./cameraMath";
import { useCanvasCamera } from "./useCanvasCamera";
import { inkClasses, labelSize } from "./DrawingLayer";
import {
  anchorTargets, boxBetween, defaultStyle, drawFigure, drawingPath, figureAt, followTargets, offsetSelection,
  penStroke, resizeDrawing, snapArrow,
  shortcuts, strokeWidths, worldPoint, type CanvasTool, type Drawing, type DrawingTool, type Handle,
  type Item, type Scene, type Style, type TextTarget,
} from "./drawing";

type Action =
  | { type: "pan" }
  | { type: "marquee"; hits?: string[] }
  | { type: "move"; item: Item; ids: string[]; toggle: boolean }
  | { type: "resize"; item: Drawing; handle: Handle; min?: Size }
  | { type: "resizeFrame"; item: Frame; handle: Corner }
  | { type: "erase"; hits: Map<string, Element> }
  | { type: "draw"; tool: DrawingTool; id: string; samples: Point[] };

type Drag = {
  pointer: number;
  action: Action;
  camera: Camera;
  original: string[];
  rect: DOMRect;
  anchor: Point;
  cursor: Point;
  shift: boolean;
  alt: boolean;
  moved: boolean;
  lastTick?: number;
};

export interface StageInput {
  viewKey: string;
  scene: Scene;
  selected?: Frame;
  visible: boolean;
  playing: boolean;
  focused: boolean;
  fitKey: number;
  onActivate: (frame: Frame) => void;
  selection: string[];
  onSelect: (ids: string[]) => void;
  onDelete?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onChange: (scene: Scene, ids: string[]) => void;
}

function relative(event: { clientX: number; clientY: number }, rect: DOMRect) {
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

export function useCanvasGestures({
  viewKey, scene, selected, visible, playing, focused, fitKey, onActivate, selection,
  onSelect, onDelete, onUndo, onRedo, onChange,
}: StageInput) {
  const viewport = useRef<HTMLDivElement>(null);
  const draft = useRef<SVGPathElement>(null);
  const drag = useRef<Drag | null>(null);
  const { frames, drawings } = scene;
  const items = useMemo(() => [...frames, ...drawings], [frames, drawings]);
  const targets = useMemo(() => anchorTargets(items), [items]);
  const camera = useCanvasCamera(viewport, drag, viewKey, items, focused ? selected : undefined, fitKey, visible);
  const { current, stop, setCamera, schedule, zoom, fitAll } = camera;
  const [preview, setPreview] = useState<{ scene: Scene; guides: Guide[] }>();
  const [box, setBox] = useState<Bounds>();
  const [tool, setTool] = useState<CanvasTool>("select");
  const [style, setStyle] = useState(defaultStyle);
  const [editing, setEditing] = useState<TextTarget>();
  const [panning, setPanning] = useState(false);
  const [space, setSpace] = useState(false);
  const [pageSpace, setPageSpace] = useState(false);
  useLayoutEffect(() => { setPageSpace(false); }, [playing, selected?.id, visible]);
  const pan = panning || space || pageSpace || (tool === "hand" && !focused);
  const selectedDrawings = useMemo(() => {
    const ids = new Set(selection);
    return drawings.filter((d) => ids.has(d.id));
  }, [drawings, selection]);

  function focus() {
    viewport.current?.focus({ preventScroll: true });
  }

  function runEdit(action?: () => void) {
    if (!action || drag.current || playing || editing) return;
    focus();
    action();
  }

  function choose(next: CanvasTool, focusCanvas = true) {
    if (drag.current || focused) return;
    setTool(next);
    if (next !== "select" && next !== "hand") onSelect([]);
    else if (playing) onSelect(selection);
    if (focusCanvas) focus();
  }

  function restyle(change: Partial<Style>) {
    setStyle({ ...style, ...change });
    if (!selectedDrawings.length || tool !== "select") return;
    const ids = new Set(selection);
    const updated = drawings.map((item) => {
      if (!ids.has(item.id)) return item;
      const next = { ...item, color: change.color ?? item.color, size: change.size ?? item.size };
      if ("filled" in next && change.filled !== undefined) next.filled = change.filled;
      return next.kind === "text" && change.size ? { ...next, ...labelSize(next) } : next;
    });
    onChange({ frames, drawings: updated }, selection);
  }

  function offset(delta: Point, duplicate = false) {
    if (!selection.length) return;
    const next = offsetSelection(scene, selection, delta, duplicate);
    onChange(next.scene, next.selection);
  }

  function duplicate() {
    const shift = Math.round(20 / current.current.zoom);
    offset({ x: shift, y: shift }, true);
  }

  function finishText(text?: string) {
    if (!editing) return;
    setEditing(undefined);
    setTool("select");
    if (text !== undefined && text !== editing.text) {
      const exists = drawings.some((d) => d.id === editing.id);
      if (editing.kind !== "text") {
        const min = text.trim() ? labelSize({ ...editing, text }) : editing;
        const width = Math.max(editing.width, min.width), height = Math.max(editing.height, min.height);
        const figure = {
          ...editing, text: text.trim() || undefined, width, height,
          x: editing.x + (editing.width - width) / 2, y: editing.y + (editing.height - height) / 2,
        };
        onChange({ frames, drawings: drawings.map((d) => d.id === figure.id ? figure : d) }, [figure.id]);
      } else if (text.trim()) {
        const label = { ...editing, text, ...labelSize({ ...editing, text }) };
        const next = exists ? drawings.map((d) => d.id === label.id ? label : d) : [...drawings, label];
        onChange({ frames, drawings: next }, [label.id]);
      } else if (exists) {
        onChange({ frames, drawings: drawings.filter((d) => d.id !== editing.id) }, []);
      }
    }
    if (document.activeElement?.hasAttribute("data-canvas-editing")) focus();
  }

  function editAt(event: ReactMouseEvent) {
    if (tool !== "select" || pan || playing || editing ||
      (event.target !== viewport.current && event.target !== camera.world.current)) return;
    const point = worldPoint(relative(event, viewport.current!.getBoundingClientRect()), current.current);
    setEditing(figureAt(drawings, point) ?? {
      ...point, kind: "text", text: "", id: crypto.randomUUID(), color: style.color, size: style.size, width: 0, height: 0,
    });
  }

  function start(event: PointerEvent, item?: Item, handle?: Handle) {
    if (!event.isPrimary || drag.current || (event.button !== 0 && event.button !== 1)) return;
    event.stopPropagation();
    event.preventDefault();
    focus();
    if (editing) return; // Blur commits the label before the next gesture.
    stop();
    const el = viewport.current!;
    const rect = el.getBoundingClientRect();
    const cursor = relative(event, rect);
    const anchor = worldPoint(cursor, current.current);
    if (!item && tool === "select" && !pan && !playing) item = figureAt(drawings, anchor);
    let action: Action;
    if (pan || event.button === 1) {
      action = { type: "pan" };
      setPanning(true);
    } else if (focused) {
      onSelect([]);
      return;
    } else if (tool === "eraser") {
      action = { type: "erase", hits: new Map() };
    } else if (tool !== "select" && tool !== "hand") {
      action = { type: "draw", id: crypto.randomUUID(), tool, samples: [anchor] };
    } else if (item && handle) {
      if ("html" in item) {
        if (handle === "start" || handle === "end") return;
        action = { type: "resizeFrame", item, handle };
      } else {
        action = { type: "resize", item, handle, min: "filled" in item && item.text ? labelSize(item) : undefined };
      }
    } else if (item) {
      const included = selection.includes(item.id);
      const ids = included ? selection : event.shiftKey ? [...selection, item.id] : [item.id];
      action = { type: "move", item, ids, toggle: included && event.shiftKey };
      onSelect(ids);
    } else {
      action = { type: "marquee" };
      if (!event.shiftKey || playing) onSelect([]);
    }
    // Capture on the stable item wrapper so double-click still targets it.
    const target = action.type === "move"
      ? (event.target as Element).closest("[data-drawing], .canvas-frame") : null;
    (target ?? el).setPointerCapture(event.pointerId);
    el.setAttribute("data-canvas-editing", "");
    const d = drag.current = {
      pointer: event.pointerId, action, camera: current.current, original: selection, rect, anchor, cursor,
      shift: event.shiftKey, alt: event.altKey, moved: false,
    };
    if (action.type === "erase") erase(d, cursor);
    if (action.type === "draw" && action.tool === "pen") previewDrag(d, false);
  }

  function erase(d: Drag, to: Point) {
    if (d.action.type !== "erase") return;
    // Sweep between events so a fast drag still hits a thin line. The SVG
    // stroke hit areas also let the eraser pass through hollow shapes.
    const dx = to.x - d.cursor.x, dy = to.y - d.cursor.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
    for (let i = 1; i <= steps; i++) {
      const hit = document.elementFromPoint(
        d.rect.left + d.cursor.x + dx * i / steps, d.rect.top + d.cursor.y + dy * i / steps,
      )?.closest<HTMLElement>(".canvas-drawing");
      const id = hit?.dataset.drawing;
      if (!hit || !id || d.action.hits.has(id) || !viewport.current?.contains(hit)) continue;
      d.action.hits.set(id, hit);
      hit.setAttribute("data-erasing", "");
    }
  }

  function move(event: PointerEvent, finish = false) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    const { action, anchor } = d;
    const cursor = relative(event, d.rect);
    const dx = cursor.x - (anchor.x * d.camera.zoom + d.camera.x);
    const dy = cursor.y - (anchor.y * d.camera.zoom + d.camera.y);
    d.moved ||= Math.hypot(dx, dy) >= (event.pointerType === "touch" ? 8 : 3);
    d.shift = event.shiftKey;
    d.alt = event.altKey;
    if (action.type === "erase") erase(d, cursor);
    if (action.type === "draw" && action.tool === "pen") {
      const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const sample of [...samples, event.nativeEvent]) {
        const p = worldPoint(relative(sample, d.rect), current.current);
        const prev = action.samples.at(-1)!;
        if (Math.hypot(p.x - prev.x, p.y - prev.y) * current.current.zoom >= 0.8) action.samples.push(p);
      }
      d.moved = true;
    }
    d.cursor = cursor;
    if (action.type === "pan" && d.moved) setCamera({ ...d.camera, x: d.camera.x + dx, y: d.camera.y + dy });
    else if (finish) {
      if (!d.moved && action.type === "move") {
        if (action.toggle) onSelect(action.ids.filter((id) => id !== action.item.id));
        else if (!event.shiftKey) onSelect([action.item.id]);
      } else if (action.type === "erase") {
        if (action.hits.size) onChange({ frames, drawings: drawings.filter((d) => !action.hits.has(d.id)) }, []);
      } else if (action.type === "draw" && action.tool === "text") {
        setEditing({ ...anchor, id: action.id, kind: "text", text: "", color: style.color, size: style.size, width: 0, height: 0 });
      } else if (d.moved) previewDrag(d, true);
    } else if (d.moved && action.type !== "erase") scheduleDrag(d);
    if (finish) cancel();
  }

  function scheduleDrag(d: Drag) {
    d.lastTick ??= performance.now();
    schedule(function tick(now) {
      if (drag.current !== d || !viewport.current) return;
      const { action } = d;
      if (action.type !== "draw" || (action.tool !== "pen" && action.tool !== "text")) {
        const vx = edgeSpeed(d.cursor.x, d.rect.width);
        const vy = edgeSpeed(d.cursor.y, d.rect.height);
        if (vx || vy) {
          const dt = Math.max(0, Math.min(32, now - (d.lastTick ?? now))) / 1000;
          d.lastTick = now;
          const { x, y, zoom } = current.current;
          setCamera({ x: x + vx * dt, y: y + vy * dt, zoom });
          schedule(tick);
        } else d.lastTick = undefined;
      }
      previewDrag(d, false);
    });
  }

  function previewDrag(d: Drag, finish: boolean) {
    const { action, anchor } = d;
    const { x, y, zoom } = current.current;
    const end = worldPoint(d.cursor, current.current);
    const delta = { x: end.x - anchor.x, y: end.y - anchor.y };
    if (action.type === "draw") {
      if (action.tool === "text") return;
      const next = action.tool === "pen" ? penStroke(action.samples, style, action.id)
        : snapArrow(drawFigure(action.tool, anchor, end, d.shift, style, action.id), targets, zoom, d.alt);
      if (finish) {
        const pen = action.tool === "pen";
        onChange({ frames, drawings: [...drawings, next] }, pen ? [] : [next.id]);
        if (!pen) setTool("select");
      } else if (draft.current && next.kind !== "text") {
        const path = draft.current;
        path.setAttribute("class", inkClasses[next.color]);
        path.setAttribute("transform", `translate(${next.x} ${next.y})`);
        path.style.strokeWidth = String(strokeWidths[next.size]);
        path.setAttribute("fill", "filled" in next && next.filled ? "currentColor" : "none");
        path.setAttribute("d", drawingPath(next));
      }
    } else if (action.type === "marquee") {
      const rect = boxBetween(anchor, end);
      setBox({ x: x + rect.x * zoom, y: y + rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom });
      const hits = items.filter((item) => item.x >= rect.x && item.x + item.width <= rect.x + rect.width &&
        item.y >= rect.y && item.y + item.height <= rect.y + rect.height);
      const ids = [...new Set([...(d.shift ? d.original : []), ...hits.map((f) => f.id)])];
      const previous = action.hits ?? selection;
      if (ids.length !== previous.length || ids.some((id, i) => id !== previous[i])) onSelect(ids);
      action.hits = ids;
    } else if (action.type === "move" || action.type === "resize" || action.type === "resizeFrame") {
      let next: Scene;
      let guides: Guide[] = [];
      if (action.type === "move") {
        const result = frameMove(items, action.ids, { x: delta.x * zoom, y: delta.y * zoom }, zoom, d.shift, d.alt);
        if (!result.changed && finish) return;
        guides = result.guides;
        next = result.changed ? followTargets({
          frames: result.frames.filter((f) => "html" in f),
          drawings: result.frames.filter((f): f is Drawing => !("html" in f)),
        }, action.ids) : scene;
      } else if (action.type === "resizeFrame") {
        const resized = resizeFrame(action.item, action.handle, delta, d.shift);
        if (finish && action.item === resized) return;
        next = followTargets({ frames: frames.map((f) => f === action.item ? resized : f), drawings });
      } else {
        const resized = resizeDrawing(action.item, action.handle, delta, d.shift, action.min);
        const item = snapArrow(resized, targets, zoom, d.alt, action.item, action.handle);
        next = followTargets({ frames, drawings: drawings.map((d) => d === action.item ? item : d) });
      }
      if (!finish) setPreview({ scene: next, guides });
      else onChange(next, action.type === "move" ? action.ids : [action.item.id]);
    }
  }

  function cancel(restore = false, pointer?: number) {
    const d = drag.current;
    if (!d || (pointer !== undefined && pointer !== d.pointer)) return;
    drag.current = null;
    viewport.current?.removeAttribute("data-canvas-editing");
    draft.current?.removeAttribute("d");
    if (d.action.type === "erase") d.action.hits.forEach((el) => el.removeAttribute("data-erasing"));
    if (restore) {
      setCamera(d.camera);
      if (d.action.type !== "pan") onSelect(d.original);
    }
    setPanning(false);
    setPreview(undefined);
    setBox(undefined);
  }

  useEffect(() => {
    if (!visible) {
      setSpace(false);
      cancel(true);
      return;
    }
    const el = viewport.current!;
    const workspace = el.closest<HTMLElement>(".canvas-workspace");
    function returnFocus(event: MouseEvent) {
      if (event.detail && event.target instanceof Element && event.target.closest(".canvas-zoom, .canvas-style")) focus();
    }
    function updateModifiers(e: KeyboardEvent) {
      const d = drag.current;
      if (d?.moved && d.action.type !== "pan" && (e.key === "Alt" || e.key === "Shift")) {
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
      if (!workspace?.contains(e.target) && !(e.target === document.body && el.matches(":hover"))) return;
      const command = e.ctrlKey || e.metaKey;
      const undo = command && e.code === "KeyZ";
      const redo = (undo && e.shiftKey) || (e.ctrlKey && e.code === "KeyY");
      const remove = !command && (e.key === "Delete" || e.key === "Backspace");
      const shortcut = (Object.keys(shortcuts) as CanvasTool[]).find((key) => "Key" + shortcuts[key] === e.code);
      if (undo || redo || remove) {
        if (playing || (remove && e.target === document.body)) return;
        if (!remove || !e.repeat) runEdit(remove ? onDelete : redo ? onRedo : onUndo);
      } else if (e.code === "Escape") {
        if (drag.current) cancel(true);
        else {
          setTool("select");
          onSelect(playing ? selection : []);
          focus();
        }
      } else if (drag.current) return;
      else if (command && !playing && e.code === "KeyA" && e.target === el) {
        setTool("select");
        onSelect(items.map((item) => item.id));
      } else if (command && !playing && e.code === "KeyD" && selection.length) {
        if (!e.repeat) runEdit(duplicate);
      } else if (command) return;
      else if (e.code === "Space" && !e.target.closest("button:focus-visible")) {
        focus();
        setSpace(true);
      } else if (shortcut && !focused && !e.shiftKey) {
        if (!e.repeat) choose(shortcut);
      } else if (e.shiftKey && e.code === "Digit1") fitAll(focused ? undefined : items);
      else if (e.shiftKey && e.code === "Digit2" && selection.length) fitAll(items.filter((f) => selection.includes(f.id)));
      else if (e.shiftKey && e.code === "Digit0") zoom();
      else if (e.code === "Equal" || e.code === "NumpadAdd") zoom(1.25);
      else if (e.code === "Minus" || e.code === "NumpadSubtract") zoom(0.8);
      else if (!playing && selection.length && e.code.startsWith("Arrow") && e.target === el) {
        const step = e.shiftKey ? 10 : 1;
        offset({
          x: e.code === "ArrowLeft" ? -step : e.code === "ArrowRight" ? step : 0,
          y: e.code === "ArrowUp" ? -step : e.code === "ArrowDown" ? step : 0,
        });
      } else if (e.code === "Enter" && !playing && !e.target.closest("button")) {
        if (selected) onActivate(selected);
        else {
          const item = selectedDrawings[0];
          if (selection.length !== 1 || !item || !(item.kind === "text" || "filled" in item)) return;
          setEditing(item);
        }
      } else return;
      e.preventDefault();
    }
    function keyUp(e: KeyboardEvent) {
      updateModifiers(e);
      if (e.code === "Space") { setSpace(false); setPageSpace(false); }
    }
    function blur() { setSpace(false); setPageSpace(false); cancel(true); }
    workspace?.addEventListener("click", returnFocus);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    return () => {
      workspace?.removeEventListener("click", returnFocus);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  }, [visible, focused, playing, scene, selection, tool, style, editing, onSelect, onActivate, onDelete, onUndo, onRedo]);

  const displayed = preview?.scene ?? scene;
  return {
    ...camera, viewport, draft, editAt, tool, choose, style, restyle, editing, setEditing, finishText, focus,
    pan, panning, setPageSpace, box, start, move, cancel, runEdit, duplicate, selectedDrawings,
    guides: preview?.guides,
    frames: displayed.frames, drawings: displayed.drawings,
    targets: !pan && !playing && (tool === "arrow" || drag.current?.action.type === "resize" &&
      drag.current.action.item.kind === "arrow") ? targets : undefined,
  };
}
