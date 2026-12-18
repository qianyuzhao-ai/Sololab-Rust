import type { Frame } from "./model";

// Only source changes propagate. Geometry, links and starting
// route describe one state and must stay independent.
export function shareChanges(previous: Frame[], next: Frame[]) {
  const before = new Map(previous.map((f) => [f.id, f]));
  const byGroup = new Map<string, Frame>();
  const ids = new Set(next.map((f) => f.id));
  for (const item of next) {
    const old = before.get(item.id);
    if (old && item.shareId && old.shareId === item.shareId && item.html !== old.html) {
      byGroup.set(item.shareId, item);
    }
  }
  return next.map((frame) => {
    const linked = frame.shareId && byGroup.get(frame.shareId);
    let result = linked && linked !== frame ? { ...frame, html: linked.html } : frame;
    if (frame.links?.some((link) => !ids.has(link.target))) {
      result = { ...result, links: frame.links.filter((link) => ids.has(link.target)) };
    }
    return result;
  });
}

export function prototypeScript(frame: Frame) {
  // Navigation is limited to indices from the host's own connection list.
  const links = JSON.stringify((frame.links ?? []).map(({ trigger, selector }) => ({ trigger, selector }))).replaceAll("<", "\\u003c");
  const route = JSON.stringify(frame.route ?? "").replaceAll("<", "\\u003c");
  return `<script>(() => {
    const links = ${links};
    const route = ${route};
    let initializing = route && location.hash !== route;
    if (initializing) location.hash = route;
    function trigger(event) {
      const type = event.type === "hashchange" ? "hash" : event.type;
      if (type === "hash" && initializing) {
        initializing = false;
        if (new URL(event.newURL).hash === new URL(route, location.href).hash) return;
      }
      const index = links.findIndex(link => {
        if (link.trigger !== type) return false;
        if (type === "hash") return new URL(event.newURL).hash === new URL(link.selector, location.href).hash;
        try { return !!event.target.closest(link.selector); } catch { return false; }
      });
      if (index < 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      parent.postMessage({ type: "sololab-prototype", index }, "*");
    }
    for (const type of ["click", "submit", "hashchange"]) addEventListener(type, trigger, true);
  })()</script>`;
}
