import type { Pick, Property } from "./designChannel";
import type { StyleChanges } from "./designSource";

export type Axis = "horizontal" | "vertical";
export type Pin = "start" | "end" | "stretch";

const axes = {
  horizontal: ["left", "right", "width"],
  vertical: ["top", "bottom", "height"],
} as const;

export function pinMode(axis: Axis, inline: StyleChanges): Pin {
  const [start, end] = axes[axis];
  if (!inline[end] || inline[end] === "auto") return "start";
  return inline[start] && inline[start] !== "auto" ? "stretch" : "end";
}

export function pinChanges(axis: Axis, mode: Pin, pick: Pick): StyleChanges {
  const [start, end, size] = axes[axis];
  const offset = (name: Property) => pick.computed[name] === "auto" ? "0px" : pick.computed[name];
  return {
    [start]: mode === "end" ? "auto" : offset(start),
    [end]: mode === "start" ? "auto" : offset(end),
    [size]: mode === "stretch" ? "auto" : pick.computed[size],
  };
}

export function dragOffsets(pick: Pick, inline: StyleChanges, dx: number, dy: number) {
  const changes: StyleChanges = {};
  function shift(axis: Axis, delta: number) {
    if (!delta) return;
    const [start, end] = axes[axis];
    const mode = pinMode(axis, inline);
    const px = (name: Property, n: number) => (Math.round(parseFloat(pick.computed[name]) || 0) + n) + "px";
    changes[start] = mode === "end" ? "auto" : px(start, delta);
    changes[end] = mode === "start" ? "auto" : px(end, -delta);
  }
  shift("horizontal", dx);
  shift("vertical", dy);
  return changes;
}

// Keep the snapping tolerance fixed in screen pixels, even when zoomed out.
export function snapAxis(start: number, size: number, delta: number, guides: number[], scale: number) {
  let closest = 5 / scale;
  let line: number | undefined;
  let result = delta;
  if (delta) {
    for (const anchor of [start, start + size / 2, start + size]) {
      for (const guide of guides) {
        const distance = Math.abs(guide - anchor - delta);
        if (distance >= closest) continue;
        closest = distance;
        line = guide;
        result = Math.round(guide - anchor);
      }
    }
  }
  return { delta: result, line };
}
