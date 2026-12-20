import { useLayoutEffect, useRef } from "react";
import { layoutNativeBrowser } from "../bridge/nativeBrowser";

// CEF is an AppKit sibling of WKWebView. CSS clipping and z-index alone
// cannot keep a native child behind workbench overlays.
function visibleBounds(element: HTMLElement) {
  if (document.hidden || element.closest('[inert], [hidden], [data-settings="true"]')) return;
  const rect = element.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2 || rect.left < -1 || rect.top < -1 ||
      rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1) return;
  if (!element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))) return;
  for (const overlay of document.querySelectorAll(
    '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]',
  )) {
    const box = overlay.getBoundingClientRect();
    if (box.width && box.height && box.left < rect.right && box.right > rect.left &&
        box.top < rect.bottom && box.bottom > rect.top) return;
  }
  return rect;
}

export function useNativeViewport(id?: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!id || !host) return;
    let frame = 0;
    let previous = "";
    let movingUntil = 0;
    const measure = () => {
      frame = 0;
      const rect = visibleBounds(host);
      const key = rect ? [rect.left, rect.top, rect.width, rect.height, innerHeight].join(",") : "hidden";
      if (previous !== key) {
        previous = key;
        void layoutNativeBrowser(id, rect).catch((error) => console.warn("更新网页位置失败", error));
      }
      if (performance.now() < movingUntil) schedule();
    };
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const transition = (event: Event) => {
      if (event.target instanceof Element && event.target.contains(host)) {
        movingUntil = performance.now() + 500;
        schedule();
      }
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    const mutation = new MutationObserver(schedule);
    mutation.observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["inert", "hidden", "data-settings", "data-state", "data-fullscreen", "data-open", "data-inspector-animating", "data-sidebar-animating"],
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", measure);
    document.addEventListener("transitionrun", transition, true);
    document.addEventListener("transitionend", schedule, true);
    measure();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", measure);
      document.removeEventListener("transitionrun", transition, true);
      document.removeEventListener("transitionend", schedule, true);
      void layoutNativeBrowser(id).catch((error) => console.warn("隐藏原生网页失败", error));
    };
  }, [id]);
  return ref;
}
