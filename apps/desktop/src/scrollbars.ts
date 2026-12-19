// Keep the thumbs outside the panes so they neither affect layout nor inherit
// the scroll shadows applied to the content.
let active: HTMLElement | null = null;
let pendingPane: HTMLElement | null = null;
let rafId = 0;
let timer: number;
let dragging = false;
let cachedPane: HTMLElement | null = null;
let cachedOverflowY = "";
let cachedOverflowX = "";

function hideThumbs() {
  clearTimeout(timer);
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  pendingPane = null;
  vertical.remove();
  horizontal.remove();
  active = null;
  cachedPane = null;
  dragging = false;
}

function scheduleHide() {
  clearTimeout(timer);
  if (!dragging) timer = window.setTimeout(hideThumbs, 750);
}

interface ThumbMeasurement {
  visible: boolean;
  length: number;
  x: number;
  y: number;
}

function createThumb(vertical: boolean) {
  const thumb = document.createElement("div");
  thumb.className = "sl-scroll-thumb";
  thumb.setAttribute("aria-hidden", "true");
  const offset = vertical ? "scrollTop" : "scrollLeft";
  const coordinate = vertical ? "clientY" : "clientX";
  let scale = 0;
  let lastLength = -1;
  let connected = false;

  thumb.onpointerdown = (event) => {
    if (!active || event.button !== 0 || dragging) return;
    event.preventDefault();
    clearTimeout(timer);
    dragging = true;
    const pane = active;
    const start = pane[offset];
    const origin = event[coordinate];
    thumb.setPointerCapture(event.pointerId);
    thumb.onpointermove = (move) => {
      pane[offset] = start + (move[coordinate] - origin) * scale;
    };
  };
  thumb.onlostpointercapture = () => {
    thumb.onpointermove = null;
    dragging = false;
    scheduleHide();
  };
  thumb.onwheel = (event) => {
    if (!active || event.ctrlKey) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? active.clientHeight : 1;
    active.scrollBy(event.deltaX * unit, event.deltaY * unit);
  };

  function measure(pane: HTMLElement, rect: DOMRect, overflow: string): ThumbMeasurement {
    const size = vertical ? pane.clientHeight : pane.clientWidth;
    const extent = vertical ? pane.scrollHeight : pane.scrollWidth;
    if (extent <= size || size <= 24 || overflow === "hidden" || overflow === "clip") {
      return { visible: false, length: 0, x: 0, y: 0 };
    }
    const length = Math.max(24, (size * size) / extent);
    scale = (extent - size) / (size - length);
    const position = Math.max(0, Math.min(size - length, pane[offset] / scale));
    const x = rect.left + pane.clientLeft + (vertical ? pane.clientWidth - 12 : position);
    const y = rect.top + pane.clientTop + (vertical ? position : pane.clientHeight - 12);
    return { visible: true, length, x, y };
  }

  function apply(m: ThumbMeasurement) {
    if (!m.visible) {
      if (connected) {
        thumb.remove();
        connected = false;
      }
      return;
    }
    const roundedLength = Math.round(m.length * 2) / 2;
    if (roundedLength !== lastLength) {
      thumb.style[vertical ? "height" : "width"] = roundedLength + "px";
      lastLength = roundedLength;
    }
    thumb.style.transform = `translate3d(${m.x}px, ${m.y}px, 0)`;
    if (!connected) {
      document.body.append(thumb);
      connected = true;
    }
  }

  function remove() {
    if (connected) {
      thumb.remove();
      connected = false;
    }
    lastLength = -1;
  }

  return { measure, apply, remove };
}

const vertical = createThumb(true);
const horizontal = createThumb(false);

function flushScroll() {
  rafId = 0;
  const pane = pendingPane;
  pendingPane = null;
  if (!pane || !pane.isConnected) return;
  if (dragging && pane !== active) return;

  if (pane !== cachedPane) {
    const style = getComputedStyle(pane);
    cachedOverflowY = style.overflowY;
    cachedOverflowX = style.overflowX;
    cachedPane = pane;
  }
  const rect = pane.getBoundingClientRect();
  active = pane;
  // Batch all DOM reads before any DOM writes to avoid forced synchronous layout.
  const v = vertical.measure(pane, rect, cachedOverflowY);
  const h = horizontal.measure(pane, rect, cachedOverflowX);
  vertical.apply(v);
  horizontal.apply(h);
  scheduleHide();
}

function onScroll(event: Event) {
  const pane = event.target;
  if (!(pane instanceof HTMLElement) || (dragging && pane !== active)) return;
  pendingPane = pane;
  if (!rafId) {
    rafId = requestAnimationFrame(flushScroll);
  }
}

export function installOverlayScrollbars() {
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
}
