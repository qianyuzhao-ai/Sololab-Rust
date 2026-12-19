import { listen } from "@tauri-apps/api/event";
import { binding, formatKeys, getKeys, saveKeys, type Bindings } from "@sololab/ui";
import { screenshotAction, supportsScreenshot } from "./screenshot";
import { supportsVoice, voiceAction } from "./voice";

async function syncScreenshot(keys: Bindings) {
  const result = await screenshotAction("binding", binding("screenshot", keys));
  if (result < 0) throw new Error("截屏快捷键不可用，请检查系统快捷键或其他应用");
}

async function syncVoice(keys: Bindings) {
  const cancel = binding("cancelVoice", keys);
  const result = await voiceAction("bindings", JSON.stringify({
    toggle: binding("dictate", keys), cancel, hint: formatKeys(cancel),
  }));
  if (result === -4) throw new Error("请先结束听写，再修改语音快捷键");
  if (result < 0) throw new Error("听写快捷键不可用，请检查系统快捷键或其他应用");
}

function insertIntoInput(target: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? start;
  const next = target.value.slice(0, start) + text + target.value.slice(end);
  const proto = target instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(target, next);
  else target.value = next;
  target.setSelectionRange(start + text.length, start + text.length);
  target.dispatchEvent(new Event("input", { bubbles: true }));
}

function isEditableInput(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  if (el instanceof HTMLInputElement) {
    const blocked = new Set(["password", "checkbox", "radio", "button", "submit", "reset", "file", "range", "color"]);
    return !el.disabled && !el.readOnly && !blocked.has(el.type);
  }
  return false;
}

type ShortcutTarget =
  | { kind: "composer"; element: Element }
  | { kind: "input"; element: HTMLInputElement | HTMLTextAreaElement }
  | { kind: "contenteditable"; element: HTMLElement };

function resolveShortcutTarget(): ShortcutTarget | null {
  const active = document.activeElement;
  if (!active) return null;
  const composer = active.closest("[data-prompt-composer]");
  if (composer && !document.querySelector('[role="dialog"]')) {
    return { kind: "composer", element: composer };
  }
  if (isEditableInput(active)) {
    return { kind: "input", element: active };
  }
  if (active instanceof HTMLElement && active.isContentEditable) {
    return { kind: "contenteditable", element: active };
  }
  return null;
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

let activeShortcutSession: { id: string; target: ShortcutTarget | null } | null = null;

export function initializeShortcuts() {
  if (supportsScreenshot) {
    void syncScreenshot(getKeys()).catch(error => console.warn(error.message));
  }
  if (!supportsVoice) return;
  const ready = listen<{ id: string; phase: string; text: string }>("sololab://voice", ({ payload }) => {
    if (payload.phase === "composerShortcut") {
      // Never block dictation when no input box is focused; record immediately
      // and fall back to automatic clipboard + top notch readout if needed.
      const target = document.hasFocus() ? resolveShortcutTarget() : null;
      const id = crypto.randomUUID();
      activeShortcutSession = { id, target };
      void voiceAction("startHud", id).catch(() => {
        if (activeShortcutSession?.id === id) activeShortcutSession = null;
      });
      return;
    }

    const session = activeShortcutSession;
    if (!session || payload.id !== session.id) return;
    if (payload.phase === "final" || payload.phase === "cancel" || payload.phase === "error") {
      activeShortcutSession = null;
    }
    if (payload.phase !== "final") return;

    const currentTarget = document.hasFocus() ? (resolveShortcutTarget() ?? session.target) : null;
    if (!document.hasFocus() || !currentTarget || !currentTarget.element.isConnected) {
      void voiceAction("copyFallback", payload.text);
      return;
    }
    if (
      currentTarget.kind === "composer" &&
      !document.querySelector('[role="dialog"]') &&
      document.activeElement?.closest("[data-prompt-composer]") === currentTarget.element
    ) {
      currentTarget.element.dispatchEvent(new CustomEvent("sololab:dictate-insert", { detail: payload.text }));
    } else if (currentTarget.kind === "input" && document.activeElement === currentTarget.element) {
      insertIntoInput(currentTarget.element, payload.text);
    } else if (
      currentTarget.kind === "contenteditable" &&
      insertIntoContentEditable(currentTarget.element, payload.text)
    ) {
      // Inserted directly into active contenteditable surface (e.g. Notes).
    } else {
      void voiceAction("copyFallback", payload.text);
    }
  });
  void ready.then(() => syncVoice(getKeys())).catch(error => console.warn(error.message));
}

export async function applyShortcuts(keys: Bindings) {
  const previous = getKeys();
  const voiceChanged = supportsVoice && (binding("dictate", keys) !== binding("dictate") ||
    binding("cancelVoice", keys) !== binding("cancelVoice"));
  const screenshotChanged = supportsScreenshot &&
    binding("screenshot", keys) !== binding("screenshot");
  if (voiceChanged) await syncVoice(keys);
  if (screenshotChanged) {
    try {
      await syncScreenshot(keys);
    } catch (error) {
      if (voiceChanged) await syncVoice(previous).catch(() => {});
      throw error;
    }
  }
  try {
    saveKeys(keys);
  } catch {
    if (voiceChanged) await syncVoice(previous).catch(() => {});
    if (screenshotChanged) await syncScreenshot(previous).catch(() => {});
    throw new Error("无法保存快捷键，请检查本地存储");
  }
}
