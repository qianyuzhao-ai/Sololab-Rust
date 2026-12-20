// Fixed function passed to CDP with a resolved DOM node as its receiver.
// Only return geometry or a status. Text input stays in Input.insertText.
function (operation) {
  if (!this.isConnected || this.ownerDocument.defaultView !== window.top) return null;
  if (!this.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  if (operation !== "visible") this.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  const rect = this.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  if (operation === "visible") return true;
  if (this.matches(":disabled, [aria-disabled=true]")) return "readonly";
  if (operation === "fill") {
    if (this.readOnly) return "readonly";
    if (this.matches("textarea, input:is(:not([type]), [type=text], [type=email], [type=search], [type=tel], [type=url])")) {
      this.focus();
      this.select();
    } else if (this.isContentEditable) {
      this.focus();
      window.getSelection().selectAllChildren(this);
    } else return "readonly";
    return this.getRootNode().activeElement === this ? true : "readonly";
  }
  const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
  const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
  const hit = this.getRootNode().elementFromPoint(x, y);
  if (!hit || !this.contains(hit)) return "obscured";
  return { x, y };
}
