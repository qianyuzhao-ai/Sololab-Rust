import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PromptComposerProps } from "@sololab/ui";
import { isTauriRuntime } from "./tauriBridge";

export const supportsVoice = isTauriRuntime() && navigator.platform.startsWith("Mac");

export function voiceAction(action: string, id = "") {
  return invoke<number>("voice", { action, id });
}

type Update = {
  id: string;
  phase: "starting" | "recording" | "transcribing" | "level" | "cancel" | "error" | "final";
  text: string;
};

export const startVoice: NonNullable<PromptComposerProps["dictate"]> = (update) => {
  const id = crypto.randomUUID();
  let closed = false;
  let unsubscribe: (() => void) | undefined;

  function finish() {
    closed = true;
    unsubscribe?.();
  }

  function fail() {
    if (closed) return;
    finish();
    void voiceAction("cancel", id).catch(() => {});
    update("error", "无法连接听写服务");
  }

  const started = listen<Update>("sololab://voice", ({ payload }) => {
    if (closed || payload.id !== id) return;
    if (
      payload.phase !== "starting" &&
      payload.phase !== "recording" &&
      payload.phase !== "transcribing" &&
      payload.phase !== "level"
    ) {
      finish();
    }
    update(payload.phase, payload.text);
  }).then(async (off) => {
    if (closed) return off();
    unsubscribe = off;
    await voiceAction("start", id);
  }).catch(fail);

  return {
    stop() {
      void started.then(() => closed ? undefined : voiceAction("stop", id)).catch(fail);
    },
    cancel() {
      finish();
      void started.then(() => voiceAction("cancel", id)).catch(() => {});
    },
  };
};

const preferencesKey = "sololab.voice.preferences";
export type VoicePreferences = { smart: boolean; vocabulary: string[] };

export function getVoicePreferences(): VoicePreferences {
  try {
    const raw = localStorage.getItem(preferencesKey);
    const value = raw && JSON.parse(raw);
    if (typeof value?.smart === "boolean" && Array.isArray(value.vocabulary) &&
        value.vocabulary.every((term: unknown) => typeof term === "string")) return value;
  } catch {
    console.warn("无法读取听写设置");
  }
  return { smart: false, vocabulary: [] };
}

export async function syncVoicePreferences(preferences: VoicePreferences) {
  const result = await voiceAction("preferences", JSON.stringify(preferences));
  if (result < 0) throw new Error("无法应用听写设置");
}

export async function saveVoicePreferences(preferences: VoicePreferences) {
  const previous = getVoicePreferences();
  await syncVoicePreferences(preferences);
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(preferences));
  } catch (error) {
    await syncVoicePreferences(previous);
    throw error;
  }
}
