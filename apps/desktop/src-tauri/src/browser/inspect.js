// Evaluated only for a user selection in the desktop preview. No caller-supplied script.
(point => {
  const el = point ? document.elementFromPoint(point.x * innerWidth, point.y * innerHeight)
    : document.activeElement;
  if (!el || (!point && el === document.body)) return null;

  const path = [];
  for (let node = el; node && path.length < 12; node = node.parentElement) {
    if (node.id) {
      const id = "#" + CSS.escape(node.id);
      if (document.querySelectorAll(id).length === 1) {
        path.unshift(id);
        break;
      }
    }
    let index = 1;
    for (let other = node.previousElementSibling; other; other = other.previousElementSibling) {
      if (other.localName === node.localName) index++;
    }
    path.unshift(CSS.escape(node.localName) + ":nth-of-type(" + index + ")");
  }
  const box = el.getBoundingClientRect();
  const rect = Object.fromEntries(["x", "y", "width", "height"].map(k => [k, Math.round(box[k] * 10) / 10]));
  const style = getComputedStyle(el);
  const styles = Object.fromEntries(["display", "position", "color", "background-color", "font-family",
    "font-size", "font-weight", "line-height", "padding", "margin", "gap", "border", "border-radius",
    "box-shadow", "opacity"].map(k => [k, style.getPropertyValue(k).slice(0, 256)]));

  // Build a shallow excerpt. Never copy event handlers, form values or descendants.
  const fields = "input,textarea,select,option,[contenteditable],[role=textbox],iframe";
  const sensitive = el.closest(fields) || el.querySelector(fields);
  const text = sensitive ? "" : (el.innerText || "").trim().slice(0, 180);
  const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
  const attrs = ["id", "class", "type", "role", "aria-label", "data-testid"]
    .filter(name => el.hasAttribute(name))
    .map(name => ' ' + name + '="' + escape(el.getAttribute(name).slice(0, 256)) + '"').join("");
  const tag = el.localName;
  const html = "<" + tag + attrs + ">" + (text ? escape(text) + "</" + tag + ">" : "");
  return { tag, viewport: { width: innerWidth, height: innerHeight }, sensitive: !!sensitive, selector: path.join(" > "), html, rect, styles, role: el.getAttribute("role"),
    label: (el.getAttribute("aria-label") || text).slice(0, 180) };
})
