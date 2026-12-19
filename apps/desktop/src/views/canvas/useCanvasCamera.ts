import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { fit, initialCamera, zoomAt, type Bounds, type Camera, type Frame, type Size } from "./model";
import { recenter, wheelScale } from "./cameraMath";

// Remember each board's viewport for this app session, separate from undo history.
const views = new Map<string, { camera: Camera; size: Size }>();

export function useCanvasCamera(
  viewport: RefObject<HTMLDivElement | null>, drag: RefObject<unknown>,
  viewKey: string, items: Bounds[], focus: Frame | undefined, fitKey: number, visible: boolean,
) {
  const world = useRef<HTMLDivElement>(null);
  const percentage = useRef<HTMLButtonElement>(null);
  const painted = useRef<Camera | null>(null);
  const pending = useRef<number | null>(null);
  const dragStep = useRef<((now: number) => void) | null>(null);
  const current = useRef(initialCamera);
  const overview = useRef<Camera | null>(null);
  const animation = useRef<{ from: Camera; target: Camera; time: number; duration: number } | null>(null);
  const size = useRef<Size | undefined>(undefined);
  const bounds = useRef(items);
  useLayoutEffect(() => { bounds.current = items; }, [items]);

  // Keep the latest input synchronously available for hit testing. Only the
  // world, grid and zoom readout need DOM writes when the camera moves.
  function paint() {
    const el = viewport.current;
    const layer = world.current;
    const next = current.current;
    if (!el || !layer || painted.current === next) return;
    const { x, y, zoom } = next;
    layer.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    el.style.backgroundPosition = `${x}px ${y}px`;
    if (painted.current?.zoom !== zoom) {
      const step = 20 * zoom * 2 ** Math.round(Math.log2(1 / zoom));
      el.style.backgroundSize = `${step}px ${step}px`;
      layer.style.setProperty("--canvas-scale", String(zoom));
      const label = Math.round(zoom * 100) + "%";
      if (percentage.current && percentage.current.textContent !== label) {
        percentage.current.textContent = label;
        percentage.current.setAttribute("aria-label", `当前缩放 ${label}，恢复 100%`);
      }
    }
    painted.current = next;
  }

  function stop() {
    animation.current = null;
    dragStep.current = null;
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = null;
    paint();
  }

  function schedule(step?: (now: number) => void) {
    if (step) dragStep.current = step;
    if (pending.current !== null) return;
    pending.current = requestAnimationFrame(now => {
      const tween = animation.current;
      if (tween) {
        const { from, target, time, duration } = tween;
        const t = Math.max(0, (now - time) / duration);
        if (t >= 1) {
          animation.current = null;
          current.current = target;
        } else {
          const mix = (a: number, b: number) => b + (a - b) * (1 - t) ** 3;
          current.current = { x: mix(from.x, target.x), y: mix(from.y, target.y), zoom: mix(from.zoom, target.zoom) };
        }
      }
      const update = dragStep.current;
      dragStep.current = null;
      update?.(now);
      paint();
      pending.current = null;
      if (animation.current || dragStep.current) schedule();
    });
  }

  function setCamera(target: Camera, duration = 0) {
    if (duration && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      animation.current = { from: current.current, target, time: performance.now(), duration };
    } else {
      animation.current = null;
      current.current = target;
    }
    schedule();
  }

  function fitAll(targets = focus ? [focus] : bounds.current, duration = 210) {
    const { width, height } = viewport.current!.getBoundingClientRect();
    if (!width || !height) return;
    // Reserve the drawing rail and the contextual row, including the frame
    // heading. Focused playback has neither and can use the full width.
    const top = Math.min(focus ? 44 : 92, height * 0.25);
    const view = fit(targets, { width: width - (focus ? 0 : 44), height: height - top });
    setCamera({ ...view, y: view.y + top }, duration);
  }

  function zoom(factor?: number) {
    const el = viewport.current!;
    const point = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    const base = animation.current?.target ?? current.current;
    setCamera(zoomAt(base, point, factor ? base.zoom * factor : 1), 130);
  }

  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!visible) return;
    function resize() {
      const next = { width: el.clientWidth, height: el.clientHeight };
      if (!next.width || !next.height) return;
      const before = size.current;
      if (before?.width === next.width && before.height === next.height) return;
      size.current = next;
      if (!before) {
        const saved = views.get(viewKey);
        if (saved) setCamera(recenter(saved.camera, saved.size, next));
        else fitAll(undefined, 0);
      } else if (overview.current) {
        overview.current = recenter(overview.current, before, next);
        fitAll(undefined, 0);
      } else if (!drag.current) setCamera(recenter(current.current, before, next));
    }
    resize();
    paint();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => {
      observer.disconnect();
      stop();
      if (!size.current) return;
      views.delete(viewKey);
      views.set(viewKey, { camera: overview.current ?? current.current, size: size.current });
      if (views.size > 100) views.delete(views.keys().next().value!);
    };
  }, [viewKey, visible, focus?.id]);

  const lastFit = useRef(fitKey);
  useLayoutEffect(() => {
    if (focus) {
      overview.current ??= current.current;
      fitAll();
    } else if (overview.current) {
      setCamera(overview.current, visible ? 200 : 0);
      overview.current = null;
    } else if (lastFit.current !== fitKey) fitAll();
    lastFit.current = fitKey;
  }, [fitKey, focus?.id]);

  useEffect(() => {
    const el = viewport.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (drag.current) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1;
      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        const coarse = event.deltaMode !== 0 || Math.abs(event.deltaY) >= 40;
        const base = coarse && animation.current ? animation.current.target : current.current;
        setCamera(zoomAt(base, point, base.zoom * wheelScale(event.deltaY * unit)), coarse ? 95 : 0);
      } else {
        const horizontal = event.shiftKey && !event.deltaX;
        const dx = (horizontal ? event.deltaY : event.deltaX) * unit;
        const dy = horizontal ? 0 : event.deltaY * unit;
        const prev = current.current;
        setCamera({ ...prev, x: prev.x - dx, y: prev.y - dy });
      }
    }
    // WKWebView sends gesture events instead of synthetic Ctrl+wheel.
    let scale = 1;
    function pinch(event: Event) {
      event.preventDefault();
      const gesture = event as MouseEvent & { scale: number };
      const rect = el.getBoundingClientRect();
      const point = { x: gesture.clientX - rect.left, y: gesture.clientY - rect.top };
      const ratio = gesture.scale / scale;
      scale = gesture.scale;
      if (drag.current || event.type === "gesturestart") return;
      const prev = current.current;
      if (Number.isFinite(ratio) && ratio > 0) setCamera(zoomAt(prev, point, prev.zoom * ratio));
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

  return { world, percentage, current, stop, setCamera, schedule, zoom, fitAll };
}
