// Runs only inside the sandboxed React design document, before the component mounts.
(() => {
  window.__sololabInspect = true;
  const root = document.getElementById("root");
  const instances = new WeakMap();
  let serial = 0;
  let port, properties;
  let nodes = new Map();
  let selected = null, hover = null;
  let scheduled = false, dirty = true;
  const resize = new ResizeObserver(refresh);

  function scan() {
    const layers = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    nodes = new Map();
    let node;
    while ((node = walker.nextNode()) && layers.length < 1500) {
      if (node.matches("script,style,link,meta,title,noscript,template")) continue;
      const parent = nodes.get(node.parentElement);
      if (!instances.has(node)) instances.set(node, ++serial);
      const label = node.getAttribute("aria-label") || node.getAttribute("alt") ||
        node.getAttribute("placeholder") || node.firstChild?.nodeValue?.trim() || node.id || "";
      let source = null;
      const marker = node.getAttribute("data-sololab-jsx");
      if (marker && marker.length < 2048) {
        try { source = JSON.parse(marker); } catch { /* Unmapped DOM. */ }
      }
      nodes.set(node, layers.length);
      layers.push({
        tag: node.localName, label: label.slice(0, 80), instance: instances.get(node),
        depth: parent === undefined ? 0 : layers[parent].depth + 1, source,
      });
    }
    if (selected && !nodes.has(selected)) select(null);
    if (!nodes.has(hover)) hover = null;
    port.postMessage({ type: "layers", layers, truncated: !!node });
  }

  function measure(node, withStyles) {
    if (!nodes.has(node)) return null;
    const { x, y, width, height } = node.getBoundingClientRect();
    const result = { id: nodes.get(node), x, y, width, height };
    if (withStyles) {
      const styles = getComputedStyle(node);
      result.values = properties.map((name) => styles.getPropertyValue(name).slice(0, 512));
    }
    return result;
  }

  function refresh() {
    if (!port || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      if (dirty) { scan(); dirty = false; }
      port.postMessage({ type: "bounds", selection: measure(selected, true), hover: measure(hover, false) });
      scheduled = false;
    });
  }

  function select(node) {
    resize.disconnect();
    selected = node;
    if (node) resize.observe(node);
    refresh();
  }

  window.addEventListener("message", (event) => {
    if (port || event.source !== parent || event.data?.type !== "inspect" || !event.ports[0]) return;
    event.stopImmediatePropagation();
    properties = event.data.properties;
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (data.type === "draft" || data.type === "styles") {
        const id = data.type === "draft" ? "sololab-draft" : "sololab-bundle";
        document.getElementById(id).textContent = data.css;
        refresh();
        return;
      }
      if (data.type !== "select") return;
      for (const node of nodes.keys()) {
        if (instances.get(node) !== data.instance) continue;
        hover = null;
        node.scrollIntoView({ block: "nearest", inline: "nearest" });
        select(node);
        return;
      }
    };
    new MutationObserver((records) => {
      if (records.some((r) => r.type !== "attributes" ||
        !["style", "class"].includes(r.attributeName))) dirty = true;
      refresh();
    }).observe(root, { subtree: true, attributes: true, characterData: true, childList: true });
    refresh();
  }, true);

  window.addEventListener("pointermove", (event) => {
    if (event.target === hover) return;
    hover = nodes.has(event.target) ? event.target : null;
    refresh();
  }, true);
  document.addEventListener("pointerleave", () => { hover = null; refresh(); });
  for (const name of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "submit", "dragstart", "keydown"]) {
    window.addEventListener(name, (event) => {
      if (name === "pointerdown" && event.button === 0) select(nodes.has(event.target) ? event.target : null);
      if (name === "keydown" && event.key === "Escape") select(null);
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  for (const name of ["resize", "scroll", "transitionend", "animationend"]) {
    window.addEventListener(name, refresh, true);
  }
})();
