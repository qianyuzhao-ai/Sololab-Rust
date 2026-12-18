import type { Frame, Point } from "./model";

type Axis = "x" | "y";
type Rect = Pick<Frame, "x" | "y" | "width" | "height">;
type Guide = { x1: number; y1: number; x2: number; y2: number };
const threshold = 5; // Screen pixels, independent of canvas zoom.

function snapAxis(axis: Axis, group: Rect, targets: Frame[], delta: number, zoom: number) {
  const size = axis === "x" ? "width" : "height";
  const cross = axis === "x" ? "y" : "x";
  const extent = axis === "x" ? "height" : "width";
  let best: { shift: number; line: number; target: Frame; gap: number } | undefined;
  for (const target of targets) {
    const gap = Math.max(0, target[cross] - group[cross] - group[extent], group[cross] - target[cross] - target[extent]);
    // Match edges to either edge, and centers only to centers.
    for (const [from, to] of [[0, 0], [1, 1], [0, 1], [1, 0], [0.5, 0.5]]) {
      const line = target[axis] + target[size] * to;
      const shift = line - (group[axis] + group[size] * from);
      const distance = Math.abs(shift - delta);
      if (distance * zoom > threshold || (delta === 0 && shift !== 0)) continue;
      if (best) {
        const previous = Math.abs(best.shift - delta);
        if (distance > previous || (distance === previous && gap >= best.gap)) continue;
      }
      best = { shift, line, target, gap };
    }
  }
  return best;
}

export function frameMove(frames: Frame[], ids: string[], delta: Point, zoom: number, shiftKey: boolean, altKey: boolean) {
  const selected = new Set(ids);
  const moving = frames.filter(f => selected.has(f.id));
  const guides: Guide[] = [];
  if (!moving.length) return { frames, guides, changed: false };
  const targets = frames.filter(f => !selected.has(f.id));
  const x = Math.min(...moving.map(f => f.x));
  const y = Math.min(...moving.map(f => f.y));
  const width = Math.max(...moving.map(f => f.x + f.width)) - x;
  const height = Math.max(...moving.map(f => f.y + f.height)) - y;
  const horizontal = Math.abs(delta.x) > Math.abs(delta.y);
  const dx = shiftKey && !horizontal ? 0 : delta.x / zoom;
  const dy = shiftKey && horizontal ? 0 : delta.y / zoom;
  const sx = !altKey ? snapAxis("x", { x, y: y + dy, width, height }, targets, dx, zoom) : undefined;
  const sy = !altKey ? snapAxis("y", { x: x + dx, y, width, height }, targets, dy, zoom) : undefined;
  const tx = sx?.shift ?? Math.round(dx);
  const ty = sy?.shift ?? Math.round(dy);
  if (sx) guides.push({
    x1: sx.line, x2: sx.line, y1: Math.min(y + ty, sx.target.y),
    y2: Math.max(y + ty + height, sx.target.y + sx.target.height),
  });
  if (sy) guides.push({
    y1: sy.line, y2: sy.line, x1: Math.min(x + tx, sy.target.x),
    x2: Math.max(x + tx + width, sy.target.x + sy.target.width),
  });
  const changed = tx !== 0 || ty !== 0;
  const next = changed ? frames.map(f => selected.has(f.id) ? { ...f, x: f.x + tx, y: f.y + ty } : f) : frames;
  return { frames: next, guides, changed };
}
