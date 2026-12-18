// Loaded as raw source, only in the opaque-origin design iframe.
(() => {
  const token = document.currentScript.nonce;
  const marker = document.currentScript.dataset.marker;
  const selector = "[" + marker + "]";
  const nodes = new Map();
  let port;
  let selected = null;
  let hover = null;
  let scheduled = false;
  let properties = [];

  function measure(id, styles) {
    const node = nodes.get(id);
    if (!node) return null;
    const { x, y, width, height } = node.getBoundingClientRect();
    const result = { id, x, y, width, height };
    if (styles) {
      const computed = getComputedStyle(node);
      if (node.parentElement && ["absolute", "fixed"].includes(computed.position)) {
        const xs = [], ys = [];
        // Measured in iframe CSS pixels, independent of the editor's zoom.
        for (const peer of [node.parentElement, ...node.parentElement.children]) {
          if (peer === node || xs.length >= 300) continue;
          const r = peer.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          xs.push(r.left, r.left + r.width / 2, r.right);
          ys.push(r.top, r.top + r.height / 2, r.bottom);
        }
        result.guides = { xs, ys };
      }
      result.parentDisplay = node.parentElement ? getComputedStyle(node.parentElement).display : "";
      result.values = properties.map((name) => computed.getPropertyValue(name).slice(0, 512));
    }
    return result;
  }

  function refresh() {
    if (scheduled || !port) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      port.postMessage({ type: "bounds", selection: measure(selected, true), hover: measure(hover, false) });
    });
  }

  const resize = new ResizeObserver(refresh);
  function select(id, reveal) {
    selected = id;
    resize.disconnect();
    const node = nodes.get(id);
    if (node) {
      resize.observe(node);
      if (reveal) node.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    refresh();
  }

  // Hit testing stays inside the preview. The host owns the drag and edits.
  function dropTarget({ x, y, source }) {
    const moving = nodes.get(source);
    let target = document.elementFromPoint(x, y)?.closest(selector);
    if (!moving || !target || moving.contains(target)) return null;
    if (moving.parentElement?.contains(target) && moving.parentElement !== target) {
      let sibling = target;
      while (sibling && sibling.parentElement !== moving.parentElement) sibling = sibling.parentElement;
      if (sibling?.hasAttribute(marker)) target = sibling;
    }
    const rect = measure(Number(target.getAttribute(marker)), false);
    if (!rect) return null;
    const parent = getComputedStyle(target.parentElement);
    const flex = parent.display.includes("flex");
    const horizontal = flex ? parent.flexDirection.startsWith("row") : parent.display.includes("grid");
    const reverse = (flex && parent.flexDirection.endsWith("reverse")) !== (horizontal && parent.direction === "rtl");
    const fraction = horizontal ? (x - rect.x) / rect.width : (y - rect.y) / rect.height;
    if (target === moving.parentElement || (target.parentElement !== moving.parentElement &&
      target.matches("div,section,article,main,aside,nav,header,footer,form") && fraction > 0.25 && fraction < 0.75)) {
      return { rect, side: "inside" };
    }
    const end = fraction >= 0.5;
    return { rect, side: end !== reverse ? "after" : "before",
      edge: horizontal ? (end ? "right" : "left") : (end ? "bottom" : "top") };
  }

  window.addEventListener("message", (event) => {
    if (port || event.source !== window.parent || event.data !== "design" || !event.ports[0]) return;
    port = event.ports[0];
    for (const node of document.querySelectorAll(selector)) {
      nodes.set(Number(node.getAttribute(marker)), node);
    }
    port.onmessage = ({ data }) => {
      if (data.type === "hit") {
        port.postMessage({ type: "target", request: data.request, target: dropTarget(data) });
      }
      if (data.type === "select") select(data.id, true);
      if (data.type === "styles") {
        properties = data.properties;
        for (const [id, style] of data.changes) {
          const node = nodes.get(id);
          if (!node) continue;
          if (style === null) node.removeAttribute("style");
          else node.setAttribute("style", style);
        }
        refresh();
      }
    };
    port.postMessage({ type: "ready", token });
  });

  function hit(event) {
    const node = event.target.closest?.(selector);
    return node ? Number(node.getAttribute(marker)) : null;
  }

  document.addEventListener("pointermove", (event) => {
    const next = hit(event);
    if (next === hover) return;
    hover = next;
    refresh();
  }, true);
  document.addEventListener("pointerleave", () => { hover = null; refresh(); });
  document.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (event.button === 0) select(hit(event), false);
  }, true);
  for (const name of ["click", "auxclick", "submit", "dragstart"]) {
    document.addEventListener(name, (event) => event.preventDefault(), true);
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") select(null, false);
    if (event.key === "Tab" || event.key === "Enter" || event.key === " ") event.preventDefault();
  }, true);
  document.addEventListener("scroll", refresh, true);
  document.addEventListener("transitionend", refresh, true);
  window.addEventListener("resize", refresh);
})();
