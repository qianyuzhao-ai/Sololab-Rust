import { listen } from "@tauri-apps/api/event";
import { binding, formatKeys, getKeys, saveKeys, type Bindings } from "@sololab/ui";
import { supportsVoice, voiceAction } from "./voice";

async function syncVoice(keys: Bindings) {
  const cancel = binding("cancelVoice", keys);
  const result = await voiceAction("bindings", JSON.stringify({
    toggle: binding("dictate", keys), cancel, hint: formatKeys(cancel),
  }));
  if (result === -4) throw new Error("请先结束听写，再修改语音快捷键");
  if (result < 0) throw new Error("听写快捷键不可用，请检查系统快捷键或其他应用");
}

export function initializeShortcuts() {
  if (!supportsVoice) return;
  const ready = listen<{ phase: string }>("sololab://voice", ({ payload }) => {
    if (payload.phase !== "composerShortcut" || !document.hasFocus()) return;
    const composer = document.activeElement?.closest("[data-prompt-composer]");
    const button = composer?.querySelector<HTMLButtonElement>("[data-dictation-toggle]");
    if (button && !document.querySelector('[role="dialog"]')) {
      button.click();
    } else {
      void voiceAction("focusComposer");
    }
  });
  void ready.then(() => syncVoice(getKeys())).catch(error => console.warn(error.message));
}

export async function applyShortcuts(keys: Bindings) {
  const previous = getKeys();
  const changed = supportsVoice && (binding("dictate", keys) !== binding("dictate") ||
    binding("cancelVoice", keys) !== binding("cancelVoice"));
  if (changed) await syncVoice(keys);
  try {
    saveKeys(keys);
  } catch {
    if (changed) await syncVoice(previous);
    throw new Error("无法保存快捷键，请检查本地存储");
  }
}
