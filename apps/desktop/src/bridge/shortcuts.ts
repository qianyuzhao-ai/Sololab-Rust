import { listen } from "@tauri-apps/api/event";
import { binding, formatKeys, getKeys, saveKeys, type Bindings } from "@sololab/ui";
import { screenshotAction, supportsScreenshot } from "./screenshot";
import { insertTranscript } from "./voiceInsertion";
import { getVoicePreferences, supportsVoice, syncVoicePreferences, voiceAction } from "./voice";

async function syncScreenshot(keys: Bindings) {
  const result = await screenshotAction("binding", binding("screenshot", keys));
  if (result < 0) throw new Error("截屏快捷键不可用，请检查系统快捷键或其他应用");
}

async function syncVoice(keys: Bindings) {
  const toggle = binding("dictate", keys);
  const cancel = binding("cancelVoice", keys);
  const result = await voiceAction("bindings", JSON.stringify({
    toggle, cancel, toggleHint: formatKeys(toggle), hint: formatKeys(cancel),
  }));
  if (result === -4) throw new Error("请先结束听写，再修改语音快捷键");
  if (result < 0) throw new Error("听写快捷键不可用，请检查系统快捷键或其他应用");
}

export function initializeShortcuts() {
  if (supportsScreenshot) {
    void syncScreenshot(getKeys()).catch(error => console.warn(error.message));
  }
  if (!supportsVoice) return;
  const ready = listen<{ id: string; phase: string; text: string }>("sololab://voice", async ({ payload }) => {
    if (payload.phase !== "insertTranscript") return;
    let inserted = false;
    try {
      // Ignore delayed events after native timeout or another recording.
      if (await voiceAction("deliveryPending", payload.id) === 1) {
        inserted = insertTranscript(payload.text);
      }
    } catch (error) {
      console.warn("听写文字写入失败", error);
    }
    // Native code also copies on timeout if this webview is unavailable.
    void voiceAction(inserted ? "inserted" : "copyFallback", payload.id).catch(() => {});
  });
  void ready.then(async () => {
    try {
      await syncVoicePreferences(getVoicePreferences());
    } catch {
      console.warn("无法加载听写设置");
    }
    await syncVoice(getKeys());
  }).catch(error => console.warn(error.message));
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
