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
    | "cancelled"
    | "permission"
    | "error";
  message: string;
};

export function screenshotAction(action: string, arg = "") {
  return invoke<number>("screenshot", { action, arg });
}

export function startScreenshot() {
  return screenshotAction("start");
}
