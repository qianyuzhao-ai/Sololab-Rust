function insertIntoInput(target: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? start;
  const next = target.value.slice(0, start) + text + target.value.slice(end);
  const proto = target instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (!setter || (target.maxLength >= 0 && next.length > target.maxLength)) return false;
  setter.call(target, next);
  target.setSelectionRange(start + text.length, start + text.length);
  target.dispatchEvent(new Event("input", { bubbles: true }));
  return target.value === next;
}

function insertIntoContentEditable(target: HTMLElement, text: string): boolean {
  if (document.activeElement !== target) return false;
  if (typeof document.execCommand === "function" && document.execCommand("insertText", false, text)) {
    return true;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!target.contains(range.commonAncestorContainer)) return false;
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  return true;
}

export function insertTranscript(text: string): boolean {
  const active = document.activeElement;
  if (!text || !document.hasFocus() || !(active instanceof HTMLElement)) return false;
  if (active.closest('[inert], [aria-disabled="true"], [aria-readonly="true"]')) return false;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (active.matches(":disabled") || active.readOnly) return false;
    if (active instanceof HTMLInputElement && !["text", "search", "url", "tel"].includes(active.type)) {
      return false;
    }
    return insertIntoInput(active, text);
  }
  if (!active.isContentEditable) return false;
  const composer = active.closest("[data-prompt-composer]");
  if (composer) {
    // Only the mounted editor can confirm that its transaction succeeded.
    return !composer.dispatchEvent(new CustomEvent("sololab:dictate-insert", {
      detail: text, cancelable: true,
    }));
  }
  return insertIntoContentEditable(active, text);
}
