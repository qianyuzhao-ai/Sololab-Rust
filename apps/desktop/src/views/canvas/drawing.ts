import type { Bounds, Camera, Corner, Frame, Point, Size } from "./model";

export const colors = ["ink", "blue", "purple", "pink", "orange", "mint"] as const;
export const sizes = ["s", "m", "l"] as const;
export const strokeWidths = { s: 1.5, m: 2.5, l: 5 };
export type Ink = typeof colors[number];
export type Scale = typeof sizes[number];
export type Shape = "rectangle" | "ellipse" | "diamond";
export type Stroke = "pen" | "arrow" | "line";
export type DrawingTool = Shape | Stroke | "text";
export type CanvasTool = DrawingTool | "select" | "hand" | "eraser";
export type Style = { color: Ink; size: Scale; filled: boolean };
export const defaultStyle: Style = { color: "ink", size: "m", filled: false };

type Base = Bounds & { id: string; color: Ink; size: Scale };
type Vertex = [number, number];
export type Label = Base & { kind: "text"; text: string };
export type Figure = Base & { kind: Shape; filled: boolean; text?: string };
export type TextTarget = Label | Figure;
export const sides = ["top", "bottom", "left", "right"] as const;
type Anchor = { target: string; side: typeof sides[number] };
type Arrow = Base & { kind: "arrow"; points: Vertex[]; from?: Anchor; to?: Anchor };
export type Drawing = TextTarget | Arrow | (Base & { kind: "pen" | "line"; points: Vertex[] });
export type Item = Drawing | Frame;
export type Scene = { frames: Frame[]; drawings: Drawing[] };
export type Handle = Corner | "start" | "end";

export function isShape(kind: CanvasTool): kind is Shape {
  return kind === "rectangle" || kind === "ellipse" || kind === "diamond";
}

// A stroke's vertices are local to its bounding box, including zero-width
// vertical lines and single-point pen taps. Moving it only changes x/y.
export function validateDrawings(value: unknown, frames: Frame[]): asserts value is Drawing[] {
  const ids = new Set(frames.map((f) => f.id));
  function validAnchor(anchor?: Anchor) {
    return anchor === undefined || (!!anchor && typeof anchor.target === "string" && sides.includes(anchor.side));
  }
  function valid(d: Drawing) {
    if (!d || typeof d !== "object" || "html" in d || typeof d.id !== "string" || !d.id ||
      ids.has(d.id) || !colors.includes(d.color) || !sizes.includes(d.size) ||
      ![d.x, d.y, d.width, d.height].every(Number.isFinite) || d.width < 0 || d.height < 0) return false;
    ids.add(d.id);
    switch (d.kind) {
      case "text":
        return typeof d.text === "string" && !!d.text.trim() && d.width > 0 && d.height > 0;
      case "rectangle": case "ellipse": case "diamond":
        return typeof d.filled === "boolean" && d.width > 0 && d.height > 0 &&
          (d.text === undefined || typeof d.text === "string");
      case "pen": case "line": case "arrow":
        return (d.kind !== "arrow" || (validAnchor(d.from) && validAnchor(d.to))) &&
          Array.isArray(d.points) && (d.kind === "pen" ? d.points.length > 0 : d.points.length === 2) &&
          d.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
            p[0] >= 0 && p[0] <= d.width && p[1] >= 0 && p[1] <= d.height);
      default: return false;
    }
  }
  if (!Array.isArray(value) || !value.every(valid)) throw Error("无法读取画布中的绘图数据");
}

export function worldPoint(point: Point, camera: Camera): Point {
  return { x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom };
}

export function boxBetween(a: Point, b: Point): Bounds {
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
  };
}

// Only fall back to hollow interiors on empty paper. Text, strokes and HTML
// underneath a transparent annotation keep their own hit targets.
export function figureAt(drawings: Drawing[], point: Point) {
  for (let i = drawings.length - 1; i >= 0; i--) {
    const item = drawings[i];
    if (!("filled" in item)) continue;
    const x = Math.abs(2 * (point.x - item.x) / item.width - 1);
    const y = Math.abs(2 * (point.y - item.y) / item.height - 1);
    if (x > 1 || y > 1) continue;
    if (item.kind === "diamond" && x + y > 1) continue;
    if (item.kind === "ellipse" && x * x + y * y > 1) continue;
    return item;
  }
}

export function constrain(start: Point, end: Point, square: boolean): Point {
  const dx = end.x - start.x, dy = end.y - start.y;
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: start.x + (dx < 0 ? -side : side), y: start.y + (dy < 0 ? -side : side) };
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
  const length = Math.hypot(dx, dy);
  return { x: start.x + Math.round(length * Math.cos(angle)), y: start.y + Math.round(length * Math.sin(angle)) };
}

export function drawFigure(kind: Shape | "line" | "arrow", start: Point, end: Point, shift: boolean,
  style: Style, id: string): Drawing {
  const to = shift ? constrain(start, end, isShape(kind)) : end;
  const box = boxBetween(start, to);
  const base = { ...box, id, color: style.color, size: style.size };
  if (isShape(kind)) return {
    ...base, kind, filled: style.filled, width: Math.max(1, box.width), height: Math.max(1, box.height),
  };
  return { ...base, kind, points: [[start.x - box.x, start.y - box.y], [to.x - box.x, to.y - box.y]] };
}

export function anchorPoint(item: Bounds, side: Anchor["side"]): Point {
  return {
    x: item.x + item.width * (side === "left" ? 0 : side === "right" ? 1 : 0.5),
    y: item.y + item.height * (side === "top" ? 0 : side === "bottom" ? 1 : 0.5),
  };
}

export function anchorTargets(items: Item[]) {
  return new Map(items.filter((item) => "html" in item || "filled" in item).map((item) => [item.id, item]));
}

export type AnchorTargets = ReturnType<typeof anchorTargets>;

function endpoint(arrow: Arrow, index: number) {
  return { x: arrow.x + arrow.points[index][0], y: arrow.y + arrow.points[index][1] };
}

function nearest(targets: AnchorTargets, point: Point, zoom: number) {
  let distance = 10 / zoom;
  let match: Anchor | undefined;
  for (const [target, item] of targets) {
    if (point.x < item.x - distance || point.x > item.x + item.width + distance ||
      point.y < item.y - distance || point.y > item.y + item.height + distance) continue;
    for (const side of sides) {
      const port = anchorPoint(item, side);
      const gap = Math.hypot(port.x - point.x, port.y - point.y);
      if (gap <= distance) {
        distance = gap;
        match = { target, side };
      }
    }
  }
  return match;
}

function attach(arrow: Arrow, targets: AnchorTargets, from?: Anchor, to?: Anchor): Arrow {
  const a = from && targets.get(from.target), b = to && targets.get(to.target);
  const start = a && from ? anchorPoint(a, from.side) : endpoint(arrow, 0);
  const end = b && to ? anchorPoint(b, to.side) : endpoint(arrow, 1);
  if ((a && from) === arrow.from && (b && to) === arrow.to &&
    start.x === arrow.x + arrow.points[0][0] && start.y === arrow.y + arrow.points[0][1] &&
    end.x === arrow.x + arrow.points[1][0] && end.y === arrow.y + arrow.points[1][1]) return arrow;
  const box = boxBetween(start, end);
  return {
    ...arrow, ...box, from: a && from, to: b && to,
    points: [[start.x - box.x, start.y - box.y], [end.x - box.x, end.y - box.y]],
  };
}

// The same operation handles drawing and dragging a single endpoint.
// Unrelated endpoints keep their original bindings.
export function snapArrow(item: Drawing, targets: AnchorTargets, zoom: number, bypass: boolean,
  previous?: Drawing, handle?: Handle): Drawing {
  if (item.kind !== "arrow") return item;
  const bind = (index: number) => bypass ? undefined : nearest(targets, endpoint(item, index), zoom);
  const from = handle === "end" && previous?.kind === "arrow" ? previous.from : bind(0);
  const to = handle === "start" && previous?.kind === "arrow" ? previous.to : bind(1);
  if (from && to && from.target === to.target && from.side === to.side) return item;
  return attach(item, targets, from, to);
}

// Deleting a target leaves the last endpoint in place. Moving a connector
// itself detaches only the ends whose targets were left behind.
export function followTargets(scene: Scene, moving: string[] = []): Scene {
  if (!scene.drawings.some((d) => d.kind === "arrow" && (d.from || d.to))) return scene;
  const targets = anchorTargets([...scene.frames, ...scene.drawings]);
  const moved = new Set(moving);
  const drawings = scene.drawings.map((item) => {
    if (item.kind !== "arrow" || (!item.from && !item.to)) return item;
    const keep = (anchor?: Anchor) => anchor && moved.has(item.id) && !moved.has(anchor.target) ? undefined : anchor;
    return attach(item, targets, keep(item.from), keep(item.to));
  });
  return { ...scene, drawings };
}

export function penStroke(samples: Point[], style: Style, id: string): Drawing {
  let { x, y } = samples[0];
  let right = x, bottom = y;
  for (const point of samples) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return {
    id, kind: "pen", color: style.color, size: style.size, x, y, width: right - x, height: bottom - y,
    points: samples.map((p) => [p.x - x, p.y - y]),
  };
}

export function resizeDrawing(item: Drawing, handle: Handle, delta: Point, shift: boolean, min?: Size): Drawing {
  if (item.kind === "text" || (item.kind === "pen" && (!item.width || !item.height))) return item;
  const { x, y, width, height } = item;
  if (item.kind === "line" || item.kind === "arrow") {
    const [a, b] = item.points;
    const start = { x: x + a[0], y: y + a[1] };
    const end = { x: x + b[0], y: y + b[1] };
    const fixed = handle === "start" ? end : start;
    const moving = handle === "start" ? start : end;
    const target = { x: moving.x + delta.x, y: moving.y + delta.y };
    const next = shift ? constrain(fixed, target, false) : target;
    if (Math.hypot(next.x - fixed.x, next.y - fixed.y) < 1) return item;
    return drawFigure(item.kind, handle === "start" ? next : start, handle === "end" ? next : end,
      false, { ...item, filled: false }, item.id);
  }
  const left = handle.endsWith("w"), top = handle.startsWith("n");
  let w = Math.max(min?.width ?? 1, width + delta.x * (left ? -1 : 1));
  let h = Math.max(min?.height ?? 1, height + delta.y * (top ? -1 : 1));
  if (shift && width && height) {
    const scale = Math.max(w / width, h / height);
    w = width * scale;
    h = height * scale;
  }
  const box = { x: left ? x + width - w : x, y: top ? y + height - h : y, width: w, height: h };
  if (item.kind !== "pen") return { ...item, ...box };
  return {
    ...item, ...box,
    points: item.points.map(([px, py]) => [px / width * w, py / height * h]),
  };
}

export function drawingPath(item: Exclude<Drawing, Label>): string {
  const { width: w, height: h } = item;
  switch (item.kind) {
    case "rectangle": return `M0 0H${w}V${h}H0Z`;
    case "diamond": return `M${w / 2} 0L${w} ${h / 2} ${w / 2} ${h} 0 ${h / 2}Z`;
    case "ellipse": return `M0 ${h / 2}a${w / 2} ${h / 2} 0 1 0 ${w} 0a${w / 2} ${h / 2} 0 1 0 ${-w} 0Z`;
    case "arrow": case "line": {
      const [[x, y], [u, v]] = item.points;
      const shaft = `M${x} ${y}L${u} ${v}`;
      if (item.kind === "line") return shaft;
      const angle = Math.atan2(v - y, u - x);
      const len = Math.min(Math.hypot(v - y, u - x) * 0.45, 9 + strokeWidths[item.size] * 2);
      const wing = (a: number) => `${u - len * Math.cos(a)} ${v - len * Math.sin(a)}`;
      return shaft + `M${wing(angle - 0.5)}L${u} ${v} ${wing(angle + 0.5)}`;
    }
    case "pen": {
      const points = item.points;
      let path = "M" + points[0];
      for (let i = 1; i < points.length - 1; i++) {
        const [x, y] = points[i], [u, v] = points[i + 1];
        path += `Q${x} ${y} ${(x + u) / 2} ${(y + v) / 2}`;
      }
      return path + "L" + points.at(-1);
    }
  }
}

export function offsetSelection(scene: Scene, ids: string[], delta: Point, duplicate = false) {
  const selected = new Map(ids.map((id) => [id, duplicate ? crypto.randomUUID() : id]));
  const offset = (item: Item) => ({ id: selected.get(item.id)!, x: item.x + delta.x, y: item.y + delta.y });
  const copy = (frame: Frame): Frame => ({
    ...frame, ...offset(frame), shareId: undefined,
    links: frame.links?.map((link) => ({ ...link, target: selected.get(link.target) ?? link.target })),
  });
  const copyDrawing = (d: Drawing): Drawing => {
    const next = { ...d, ...offset(d) };
    if (next.kind !== "arrow") return next;
    const remap = (anchor?: Anchor) => {
      if (!anchor) return;
      const target = selected.get(anchor.target);
      return target ? { ...anchor, target } : undefined;
    };
    return { ...next, from: remap(next.from), to: remap(next.to) };
  };
  const { frames, drawings } = scene;
  return {
    scene: {
      frames: duplicate ? [...frames, ...frames.filter((f) => selected.has(f.id)).map(copy)]
        : frames.map((f) => selected.has(f.id) ? { ...f, ...offset(f) } : f),
      drawings: duplicate ? [...drawings, ...drawings.filter((d) => selected.has(d.id)).map(copyDrawing)]
        : drawings.map((d) => selected.has(d.id) ? copyDrawing(d) : d),
    },
    selection: [...selected.values()],
  };
}

export const shortcuts: Record<CanvasTool, string> = {
  select: "V", hand: "H", pen: "P", rectangle: "R", diamond: "D", ellipse: "O",
  arrow: "A", line: "L", text: "T", eraser: "E",
};
