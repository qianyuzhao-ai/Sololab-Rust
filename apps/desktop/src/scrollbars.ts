// Keep the thumbs outside the panes so they neither affect layout nor inherit
// the scroll shadows applied to the content.
let active: HTMLElement | null = null;
let timer: number;
let dragging = false;

function hideThumbs() {
  clearTimeout(timer);
  vertical.remove();
  horizontal.remove();
  active = null;
  dragging = false;
}

function scheduleHide() {
  clearTimeout(timer);
  if (!dragging) timer = window.setTimeout(hideThumbs, 750);
}

function createThumb(vertical: boolean) {
  const thumb = document.createElement("div");
  thumb.className = "sl-scroll-thumb";
  thumb.setAttribute("aria-hidden", "true");
  const offset = vertical ? "scrollTop" : "scrollLeft";
  const coordinate = vertical ? "clientY" : "clientX";
  let scale = 0;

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

  function update(pane: HTMLElement, rect: DOMRect, overflow: string) {
    const size = vertical ? pane.clientHeight : pane.clientWidth;
    const extent = vertical ? pane.scrollHeight : pane.scrollWidth;
    if (extent <= size || size <= 24 || overflow === "hidden" || overflow === "clip") {
      thumb.remove();
      return;
    }
    const length = Math.max(24, size * size / extent);
    scale = (extent - size) / (size - length);
    const position = Math.max(0, Math.min(size - length, pane[offset] / scale));
    const x = rect.left + pane.clientLeft + (vertical ? pane.clientWidth - 12 : position);
    const y = rect.top + pane.clientTop + (vertical ? position : pane.clientHeight - 12);
    thumb.style[vertical ? "height" : "width"] = length + "px";
    thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (!thumb.isConnected) document.body.append(thumb);
  }

  return { update, remove: () => thumb.remove() };
}

const vertical = createThumb(true);
const horizontal = createThumb(false);

function onScroll(event: Event) {
  const pane = event.target;
  if (!(pane instanceof HTMLElement) || (dragging && pane !== active)) return;
  const style = getComputedStyle(pane);
  const rect = pane.getBoundingClientRect();
  active = pane;
  vertical.update(pane, rect, style.overflowY);
  horizontal.update(pane, rect, style.overflowX);
  scheduleHide();
}

export function installOverlayScrollbars() {
  document.addEventListener("scroll", onScroll, true);
}
