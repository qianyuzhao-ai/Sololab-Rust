import type { Camera, Size } from "./model";

// Wheel events don't identify hardware. Preserve fine pinch deltas and
// compress larger wheel steps to at most 20% per event in either direction.
export function wheelScale(pixels: number) {
  const limit = Math.log(1.2);
  return Math.exp(-limit * Math.tanh(pixels * 0.009 / limit));
}

export function edgeSpeed(position: number, length: number) {
  const band = Math.min(48, length / 4);
  if (!band) return 0;
  const distance = Math.max(0, Math.min(position, length - position));
  if (distance >= band) return 0;
  const strength = 1 - distance / band;
  return (position < length / 2 ? 1 : -1) * 840 * strength ** 2;
}

export function recenter(camera: Camera, before: Size, after: Size): Camera {
  return {
    x: camera.x + (after.width - before.width) / 2,
    y: camera.y + (after.height - before.height) / 2,
    zoom: camera.zoom,
  };
}
