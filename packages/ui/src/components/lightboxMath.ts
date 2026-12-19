export interface Size2D {
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const LIGHTBOX_MAX_ZOOM = 4;
export const LIGHTBOX_BASE_MIN_ZOOM = 0.25;
export const LIGHTBOX_ZOOM_STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

const STOP_EPSILON = 0.015;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Compute the scale factor that fits the image inside the stage without
 * upscaling small images past 1:1 on open.
 */
export function computeFitScale(
  dimensions: Size2D | null,
  stage: Size2D,
): number {
  if (
    !dimensions ||
    dimensions.width <= 0 ||
    dimensions.height <= 0 ||
    stage.width <= 0 ||
    stage.height <= 0
  ) {
    return 1;
  }
  return Math.min(1, stage.width / dimensions.width, stage.height / dimensions.height);
}

export function computeMinScale(fitScale: number): number {
  if (!Number.isFinite(fitScale) || fitScale <= 0) {
    return LIGHTBOX_BASE_MIN_ZOOM;
  }
  return Math.min(fitScale, LIGHTBOX_BASE_MIN_ZOOM);
}

/**
 * Step cleanly through natural zoom stops (including the current fitScale),
 * avoiding jarring jumps when stepping up from a scaled-down Retina image.
 */
export function stepLightboxZoom(
  currentScale: number,
  direction: 1 | -1,
  fitScale: number,
): number {
  const minScale = computeMinScale(fitScale);
  const candidates = [...LIGHTBOX_ZOOM_STOPS, fitScale]
    .filter((value) => value >= minScale - 1e-6 && value <= LIGHTBOX_MAX_ZOOM + 1e-6)
    .sort((a, b) => a - b);

  if (direction > 0) {
    const next = candidates.find((stop) => stop > currentScale + STOP_EPSILON);
    return next ?? LIGHTBOX_MAX_ZOOM;
  }
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    if (candidates[i] < currentScale - STOP_EPSILON) {
      return candidates[i];
    }
  }
  return minScale;
}

/**
 * Target scale for double-click zoom:
 * - For scaled-down large images (fit < 85%), jump cleanly to crisp 1:1 (100%).
 * - For images already near or at 1:1, zoom in to 200%.
 */
export function doubleClickZoomTarget(fitScale: number): number {
  return fitScale < 0.85 ? 1 : Math.min(LIGHTBOX_MAX_ZOOM, 2);
}

export function computePanBounds(
  dimensions: Size2D | null,
  scale: number,
  stage: Size2D,
): Point2D {
  if (!dimensions || stage.width <= 0 || stage.height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.max(0, (dimensions.width * scale - stage.width) / 2),
    y: Math.max(0, (dimensions.height * scale - stage.height) / 2),
  };
}

export function clampPan(
  pan: Point2D,
  dimensions: Size2D | null,
  scale: number,
  stage: Size2D,
): Point2D {
  const bounds = computePanBounds(dimensions, scale, stage);
  return {
    x: clamp(pan.x, -bounds.x, bounds.x) + 0,
    y: clamp(pan.y, -bounds.y, bounds.y) + 0,
  };
}

/**
 * Adjust pan so the image point under `pointerOffset` (relative to stage center)
 * remains anchored as the scale changes from `prevScale` to `nextScale`.
 */
export function zoomAroundPoint(
  pan: Point2D,
  prevScale: number,
  nextScale: number,
  pointerOffset: Point2D,
  dimensions: Size2D | null,
  stage: Size2D,
): Point2D {
  if (prevScale <= 0 || nextScale <= 0) {
    return clampPan(pan, dimensions, nextScale, stage);
  }
  const ratio = nextScale / prevScale;
  const nextPan = {
    x: pointerOffset.x - (pointerOffset.x - pan.x) * ratio,
    y: pointerOffset.y - (pointerOffset.y - pan.y) * ratio,
  };
  return clampPan(nextPan, dimensions, nextScale, stage);
}
