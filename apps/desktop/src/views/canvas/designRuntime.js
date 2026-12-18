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
      result.values = properties.map((name) => computed.getPropertyValue(name));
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

  window.addEventListener("message", (event) => {
    if (port || event.source !== window.parent || event.data !== "design" || !event.ports[0]) return;
    port = event.ports[0];
    for (const node of document.querySelectorAll(selector)) {
      nodes.set(Number(node.getAttribute(marker)), node);
    }
    port.onmessage = ({ data }) => {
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
