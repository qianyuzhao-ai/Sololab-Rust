import { Channel, invoke } from "@tauri-apps/api/core";

export interface AgentBrowserEnvStatus {
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  installSource: "isolated" | "global" | null;
  chromeReady: boolean;
  ffmpegAvailable: boolean;
  diagnosticMessage: string | null;
}

export interface BrowserTabInfo {
  id: string;
  label: string | null;
  url: string;
  title: string;
  active: boolean;
}

export interface FrameMetadata {
  deviceWidth: number;
  deviceHeight: number;
  pageScaleFactor: number;
  offsetTop: number;
  scrollOffsetX: number;
  scrollOffsetY: number;
  timestamp: number;
}

export interface ViewportSpec {
  width: number;
  height: number;
  scale?: number;
}

export interface BrowserScreenshotPayload {
  data: string;
  mimeType: string;
  size: number;
  fileName: string;
}

export interface BrowserRecordingState {
  active: boolean;
  path: string | null;
}

export interface A11yViolationItem {
  id: string;
  impact: string;
  help: string;
  description: string;
  nodesCount: number;
  targets: string[];
}

export interface BrowserA11yReport {
  violations: A11yViolationItem[];
  incompleteCount: number;
  raw: string | null;
}

export interface BrowserVitalsReport {
  lcpMs: number | null;
  cls: number | null;
  ttfbMs: number | null;
  fcpMs: number | null;
  inpMs: number | null;
  raw: string | null;
}

export interface BrowserSecurityConfig {
  allowedDomains: string[];
  contentBoundaries: boolean;
  maxOutput: number | null;
  denyActions: string[];
}

export interface BrowserNetworkRequest {
  id: string;
  url: string;
  method: string;
  status: number | null;
  resourceType: string;
  durationMs: number | null;
}

export interface BrowserNetworkRoute {
  urlPattern: string;
  abort: boolean;
  body: string | null;
  resourceType: string | null;
  allowOrigin: string | null;
}

export interface BrowserDiffSnapshotResult {
  diff: string;
  changed: boolean;
  additions: number | null;
  removals: number | null;
}

export interface BrowserDiffScreenshotResult {
  diffImageBase64: string | null;
  mismatchPercent: number | null;
  diffPixels: number | null;
  totalPixels: number | null;
  changed: boolean;
  raw: string | null;
}

export interface BrowserAttachResult {
  sessionName: string;
  streamPort: number;
  url: string;
  title: string;
  tabs: BrowserTabInfo[];
  recording: BrowserRecordingState;
  routes: BrowserNetworkRoute[];
  harRecording: boolean;
  hasDiffBaseline: boolean;
}

export interface BrowserCommandResult {
  url: string | null;
  title: string | null;
  tabs: BrowserTabInfo[] | null;
  notice: string | null;
  snapshot: string | null;
  errors: string[] | null;
  screenshot: BrowserScreenshotPayload | null;
  recording: BrowserRecordingState | null;
  a11y: BrowserA11yReport | null;
  vitals: BrowserVitalsReport | null;
  networkRequests: BrowserNetworkRequest[] | null;
  networkRoutes: BrowserNetworkRoute[] | null;
  harRecording: boolean | null;
  diffBaselineReady: boolean | null;
  diffSnapshot: BrowserDiffSnapshotResult | null;
  diffScreenshot: BrowserDiffScreenshotResult | null;
}

export type BrowserStreamEvent =
  | { type: "frame"; seq: number; data: string; metadata: FrameMetadata }
  | { type: "tabs"; tabs: BrowserTabInfo[] }
  | { type: "url"; url: string; timestamp: number }
  | {
      type: "status";
      connected: boolean;
      screencasting: boolean;
      viewportWidth: number;
      viewportHeight: number;
    }
  | { type: "command"; id: string; action: string; params: unknown; timestamp: number }
  | {
      type: "result";
      id: string;
      action: string;
      success: boolean;
      durationMs: number;
      timestamp: number;
    }
  | { type: "console"; level: string; text: string; timestamp: number }
  | { type: "error"; message: string }
  | { type: "disconnected"; reason: string };

export type BrowserInput =
  | {
      type: "mouse";
      eventType: "mousePressed" | "mouseReleased" | "mouseMoved" | "mouseWheel";
      x: number;
      y: number;
      button?: "left" | "middle" | "right";
      clickCount?: number;
      deltaX?: number;
      deltaY?: number;
      modifiers?: number;
    }
  | {
      type: "keyboard";
      eventType: "keyDown" | "keyUp" | "char";
      key?: string;
      code?: string;
      text?: string;
      modifiers?: number;
    }
  | { type: "ack"; seq: number }
  | { type: "config"; maxFps?: number; pacing?: "ack" | "push" };

export type BrowserCommand =
  | { type: "navigate"; url: string }
  | { type: "back" }
  | { type: "forward" }
  | { type: "reload" }
  | { type: "setViewport"; width: number; height: number; scale?: number }
  | { type: "listTabs" }
  | { type: "newTab"; url?: string }
  | { type: "switchTab"; target: string }
  | { type: "closeTab"; target?: string }
  | { type: "getInfo" }
  | { type: "exportPdf" }
  | { type: "closeSession" }
  | { type: "snapshot"; interactive: boolean; compact: boolean }
  | { type: "highlight"; selector: string }
  | { type: "getErrors"; clear: boolean }
  | { type: "clearConsole" }
  | { type: "screenshot"; fullPage: boolean }
  | { type: "recordStart" }
  | { type: "recordStop" }
  | { type: "auditA11y" }
  | { type: "inspectVitals" }
  | { type: "networkRequests"; filter?: string; resourceType?: string; clear: boolean }
  | {
      type: "networkRouteAdd";
      urlPattern: string;
      abort: boolean;
      body?: string;
      resourceType?: string;
      allowOrigin?: string;
    }
  | { type: "networkRouteRemove"; urlPattern?: string }
  | { type: "networkHarStart" }
  | { type: "networkHarStop" }
  | { type: "diffCaptureBaseline" }
  | { type: "diffSnapshot" }
  | { type: "diffScreenshot"; threshold?: number };

export function getBrowserEnvStatus(): Promise<AgentBrowserEnvStatus> {
  return invoke<AgentBrowserEnvStatus>("browser_env_status");
}

export function installAgentBrowser(installChrome: boolean): Promise<AgentBrowserEnvStatus> {
  return invoke<AgentBrowserEnvStatus>("browser_install", { installChrome });
}

export function resolveWorkspaceBrowserSession(
  workspaceId: string | null,
): Promise<string> {
  return invoke<string>("browser_resolve_session", { workspaceId });
}

export function getBrowserSecurityConfig(): Promise<BrowserSecurityConfig> {
  return invoke<BrowserSecurityConfig>("browser_get_security");
}

export function setBrowserSecurityConfig(
  config: BrowserSecurityConfig,
): Promise<BrowserSecurityConfig> {
  return invoke<BrowserSecurityConfig>("browser_set_security", { config });
}

export function attachBrowserStream(
  tabId: string,
  sessionName: string,
  initialUrl: string | null,
  viewport: ViewportSpec | null,
  onEvent: (event: BrowserStreamEvent) => void,
): Promise<BrowserAttachResult> {
  const channel = new Channel<BrowserStreamEvent>();
  channel.onmessage = onEvent;
  return invoke<BrowserAttachResult>("browser_attach", {
    tabId,
    sessionName,
    initialUrl,
    viewport,
    onEvent: channel,
  });
}

export function detachBrowserStream(tabId: string): Promise<void> {
  return invoke<void>("browser_detach", { tabId });
}

export function sendBrowserInput(tabId: string, input: BrowserInput): Promise<void> {
  return invoke<void>("browser_input", { tabId, input });
}

export function runBrowserCommand(
  sessionName: string,
  command: BrowserCommand,
): Promise<BrowserCommandResult> {
  return invoke<BrowserCommandResult>("browser_command", { sessionName, command });
}

const GOOGLE_SEARCH_BASE = "https://www.google.com/search";

function googleSearchUrl(query: string): string {
  const url = new URL(GOOGLE_SEARCH_BASE);
  url.searchParams.set("q", query);
  return url.href;
}

export function browserAddress(input: string): string {
  const value = input.trim();
  if (!value) {
    throw new Error("请输入网址或搜索内容");
  }

  // Explicit whitespace always goes straight to Google search (like Chrome's omnibox).
  if (/\s/.test(value)) {
    return googleSearchUrl(value);
  }

  // Block dangerous or non-web URI schemes explicitly instead of silently searching.
  if (/^(?:javascript|data|file|vbscript|blob|chrome|about|ftp|mailto|tauri):/i.test(value)) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }

  const explicitHttp = /^https?:\/\//i.test(value);
  const local = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1\])(?=[:/?#]|$)/i.test(value);
  const port = /^[\w-]+:\d+(?:[/?#]|$)/.test(value);
  const host = /^(?!\.)(?:[^\s/?#:@]+\.)+[a-z]{2,63}(?::\d+)?(?:[/?#]|$)/i.test(value);

  if (!explicitHttp && !local && !port && !host) {
    return googleSearchUrl(value);
  }

  const prefix = explicitHttp ? "" : local || port ? "http://" : "https://";
  let url: URL;
  try {
    url = new URL(prefix + value);
  } catch {
    if (explicitHttp) {
      throw new Error("网址格式不正确");
    }
    return googleSearchUrl(value);
  }

  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }
  return url.href;
}
