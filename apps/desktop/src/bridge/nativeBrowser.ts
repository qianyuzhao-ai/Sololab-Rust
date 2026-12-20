import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { BrowserCommand, BrowserCommandResult } from "./browser";

export interface ChromiumMode {
  active: boolean;
  enabled: boolean;
  reason: string | null;
}

export const chromiumMode = typeof window === "undefined" ? undefined :
  (window as Window & { __SOLOLAB_CHROMIUM__?: ChromiumMode }).__SOLOLAB_CHROMIUM__;

let preference = chromiumMode?.enabled ?? false;
export const nextChromiumMode = () => preference;
export async function setChromiumMode(enabled: boolean) {
  await invoke("native_browser_preference", { enabled });
  preference = enabled;
}

export interface NativePage {
  id: string;
  workspaceId: string | null;
  sessionId: string | null;
  inspectorId: number | null;
  url: string;
  title: string;
  loading: boolean;
  back: boolean;
  forward: boolean;
  error: string | null;
  revision: number;
  documentId: number;
}

export type NativeEvent =
  | { type: "opened" | "updated" | "closed" | "bound"; page: NativePage }
  | { type: "popup"; id: string; source: string };

function subscribe<T>(channel: string, receive: (event: T) => void) {
  let cancelled = false;
  const pending = listen<T>(channel, ({ payload }) => {
    if (!cancelled) receive(payload);
  }).catch((error) => console.warn("无法监听原生浏览器", error));
  return () => {
    cancelled = true;
    void pending.then((off) => off?.());
  };
}

export const onNativeShortcut = (receive: (event: { id: string; key: string }) => void) =>
  subscribe("sololab://native-browser-shortcut", receive);

const listeners = new Set<(event: NativeEvent) => void>();
export function onNativeBrowser(receive: (event: NativeEvent) => void) {
  const off = subscribe("sololab://native-browser", receive);
  listeners.add(receive);
  return () => { listeners.delete(receive); off(); };
}

// Inspector IDs are unique within a renderer. Share an in-flight create
// across remounts, and close its actual target even if the UI went away first.
const opening = new Map<number, Promise<NativePage>>();

export function openNativeBrowser(workspaceId: string | null, inspectorId: number,
  sessionId: string | null, url: string | null) {
  const pending = opening.get(inspectorId);
  if (pending) return pending;
  const result = invoke<NativePage>("native_browser", {
    workspaceId, operation: { type: "open", inspectorId, sessionId, url },
  }).then((page) => {
    // Cover the first mount while the native listener is being registered.
    for (const receive of listeners) receive({ type: "updated", page });
    return page;
  }).finally(() => opening.delete(inspectorId));
  opening.set(inspectorId, result);
  return result;
}

export async function closeNativeBrowser(workspaceId: string | null, inspectorId: number, id?: string) {
  const target = id ?? (await opening.get(inspectorId))?.id;
  if (target) await nativeCommand(workspaceId, { type: "close", id: target });
}

export async function bindNativeBrowser(workspaceId: string | null, inspectorId: number,
  id: string | undefined, sessionId: string) {
  const target = id ?? (await opening.get(inspectorId))?.id;
  if (target) await nativeCommand(workspaceId, { type: "bind", id: target, sessionId });
}

export function nativeCommand(workspaceId: string | null, operation:
  | { type: "close"; id: string }
  | { type: "bind"; id: string; sessionId: string }
  | { type: "navigate"; id: string; url: string }
  | { type: "back" | "forward" | "stop" | "reload"; id: string }
) {
  return invoke<void>("native_browser", { workspaceId, operation });
}

export function nativeReference(page: NativePage, command: BrowserCommand) {
  return invoke<BrowserCommandResult>("native_browser", {
    workspaceId: page.workspaceId,
    operation: { type: "reference", id: page.id, url: page.url, documentId: page.documentId, command },
  });
}

let sequence = Math.floor(performance.timeOrigin * 1000);
export function layoutNativeBrowser(id: string, rect?: DOMRect) {
  return invoke<void>("native_browser_layout", {
    id, sequence: ++sequence,
    x: rect ? Math.max(0, Math.round(rect.left)) : 0,
    bottom: rect ? Math.max(0, Math.round(window.innerHeight - rect.bottom)) : 0,
    width: rect ? Math.round(rect.width) : 0,
    height: rect ? Math.round(rect.height) : 0,
  });
}
