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
  | { kind: "input"; element: HTMLInputElement | HTMLTextAreaElement };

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
  return null;
}

let activeShortcutSession: { id: string; target: ShortcutTarget } | null = null;

export function initializeShortcuts() {
  if (supportsScreenshot) {
    void syncScreenshot(getKeys()).catch(error => console.warn(error.message));
  }
  if (!supportsVoice) return;
  const ready = listen<{ id: string; phase: string; text: string }>("sololab://voice", ({ payload }) => {
    if (payload.phase === "composerShortcut") {
      if (!document.hasFocus()) return;
      const target = resolveShortcutTarget();
      if (!target) {
        void voiceAction("focusComposer");
        return;
      }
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

    const { target } = session;
    if (!document.hasFocus() || !target.element.isConnected) {
      void voiceAction("copyFallback", payload.text);
      return;
    }
    if (
      target.kind === "composer" &&
      !document.querySelector('[role="dialog"]') &&
      document.activeElement?.closest("[data-prompt-composer]") === target.element
    ) {
      target.element.dispatchEvent(new CustomEvent("sololab:dictate-insert", { detail: payload.text }));
    } else if (target.kind === "input" && document.activeElement === target.element) {
      insertIntoInput(target.element, payload.text);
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
