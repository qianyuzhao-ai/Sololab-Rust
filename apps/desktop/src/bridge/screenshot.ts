import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./tauriBridge";

export const supportsScreenshot =
  isTauriRuntime() && navigator.platform.startsWith("Mac");

export type ScreenshotEvent = {
  phase:
    | "shortcut"
    | "copied"
    | "colorCopied"
    | "saved"
    | "pinned"
    | "translating"
    | "openSettings"
    | "cancelled"
    | "permission"
    | "error";
  message: string;
};

export type TranslateTargetLang = "auto" | "zh-CN" | "en" | "ja" | "ko";

export interface ScreenshotTranslateConfig {
  baseUrl: string;
  model: string;
  targetLang: TranslateTargetLang;
  hasApiKey: boolean;
  apiKeyHint: string;
}

export interface ScreenshotTranslateConfigUpdate {
  baseUrl?: string;
  model?: string;
  targetLang?: TranslateTargetLang;
  apiKey?: string;
  clearApiKey?: boolean;
}

export function screenshotAction(action: string, arg = "") {
  return invoke<number>("screenshot", { action, arg });
}

export function startScreenshot() {
  return screenshotAction("start");
}

export async function getScreenshotConfig(): Promise<ScreenshotTranslateConfig> {
  const raw = await invoke<string>("screenshot_config");
  return JSON.parse(raw) as ScreenshotTranslateConfig;
}

export async function saveScreenshotConfig(
  update: ScreenshotTranslateConfigUpdate,
): Promise<ScreenshotTranslateConfig> {
  const code = await screenshotAction("setConfig", JSON.stringify(update));
  if (code === -3) throw new Error("无法更新 macOS 钥匙串中的密钥");
  if (code < 0) throw new Error("配置格式无效，未能保存");
  return getScreenshotConfig();
}
