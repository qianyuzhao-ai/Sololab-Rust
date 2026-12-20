import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { BrowserCommand, BrowserCommandResult } from "./browser";

export interface NativePage {
  id: string;
  workspaceId: string | null;
  sessionId: string | null;
  inspectorId: number | null;
  isolated: boolean;
  url: string;
  title: string;
  loading: boolean;
  recording: boolean;
  back: boolean;
  forward: boolean;
  error: string | null;
  revision: number;
  documentId: number;
  zoom: number;
  matches: [number, number] | null;
}

export type NativeEvent =
  | { type: "opened" | "updated" | "closed" | "bound"; page: NativePage }
  | { type: "popup"; id: string; source: string };

function subscribe<T>(channel: string, receive: (event: T) => void) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return () => {};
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
  sessionId: string | null, url: string | null, isolated = false) {
  const pending = opening.get(inspectorId);
  if (pending) return pending;
  const result = invoke<NativePage>("native_browser", {
    workspaceId, operation: { type: "open", inspectorId, sessionId, url, isolated },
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
  | { type: "back" | "forward" | "stop" | "reload" | "focus"; id: string }
  | { type: "zoom"; id: string; direction: ZoomDirection }
  | { type: "find"; id: string; text: string; step?: "next" | "previous" }
) {
  return invoke<void>("native_browser", { workspaceId, operation });
}

export type ZoomDirection = "in" | "out" | "reset";
export interface BrowserLink { url: string; title: string; time: number }
export type LinkList = "bookmarks" | "history" | "closed" | "previous";
export type BrowserLibrary = Record<LinkList, BrowserLink[]> & { clearOnExit: boolean; error: string | null };

export type LibraryAction =
  | { type: "read" | "clearHistory" }
  | { type: "bookmark"; url: string }
  | { type: "forget"; list: LinkList; url: string }
  | { type: "scheduleClear"; enabled: boolean };

export interface BrowserDownload {
  key: string;
  name: string;
  received: number;
  total: number;
  status: "running" | "paused" | "cancelled" | "failed" | "complete";
}

export type DownloadAction =
  | { type: "read" | "clear" }
  | { type: "control"; key: string; command: "cancel" | "pause" | "resume" | "reveal" };

export const onLibraryChange = (receive: (workspace: string | null) => void) =>
  subscribe("sololab://browser-library", receive);
export const onDownloadsChange = (receive: (workspace: string | null) => void) =>
  subscribe("sololab://browser-downloads", receive);

export function nativeLibrary(workspaceId: string | null, id: string, action: LibraryAction) {
  return invoke<BrowserLibrary>("native_browser", { workspaceId, operation: { type: "library", id, action } });
}

export function nativeDownloads(workspaceId: string | null, id: string, action: DownloadAction) {
  return invoke<BrowserDownload[] | null>("native_browser", { workspaceId, operation: { type: "downloads", id, action } });
}

export function nativeReopen(workspaceId: string | null) {
  return invoke<string | null>("native_browser", { workspaceId, operation: { type: "reopen" } });
}

export function nativeReference(page: NativePage, command: BrowserCommand) {
  return invoke<BrowserCommandResult>("native_browser", {
    workspaceId: page.workspaceId,
    operation: { type: "reference", id: page.id, url: page.url, documentId: page.documentId, command },
  });
}

let sequence = Math.floor(performance.timeOrigin * 1000);
export function layoutNativeBrowser(id: string, rect?: DOMRect, dark = false) {
  return invoke<void>("native_browser_layout", {
    id, dark, sequence: ++sequence,
    bounds: rect ? {
      x: Math.max(0, Math.round(rect.left)),
      bottom: Math.max(0, Math.round(window.innerHeight - rect.bottom)),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    } : null,
  });
}
