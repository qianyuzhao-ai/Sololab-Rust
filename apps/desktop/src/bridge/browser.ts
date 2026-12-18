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

export interface BrowserAttachResult {
  sessionName: string;
  streamPort: number;
  url: string;
  title: string;
  tabs: BrowserTabInfo[];
  recording: BrowserRecordingState;
}

export interface BrowserCommandResult {
  url: string | null;
  title: string | null;
  tabs: BrowserTabInfo[] | null;
  notice: string | null;
  matched: boolean | null;
  snapshot: string | null;
  errors: string[] | null;
  screenshot: BrowserScreenshotPayload | null;
  recording: BrowserRecordingState | null;
  a11y: BrowserA11yReport | null;
  vitals: BrowserVitalsReport | null;
}

export type BrowserStreamEvent =
  | { type: "frame"; seq: number; data: string; metadata: FrameMetadata }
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
  | { type: "find"; text: string; backwards: boolean }
  | { type: "zoom"; factor: number }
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
  | { type: "inspectVitals" };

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

export function attachBrowserStream(
  tabId: number,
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

export function detachBrowserStream(tabId: number): Promise<void> {
  return invoke<void>("browser_detach", { tabId });
}

export function sendBrowserInput(tabId: number, input: BrowserInput): Promise<void> {
  return invoke<void>("browser_input", { tabId, input });
}

export function runBrowserCommand(
  sessionName: string,
  command: BrowserCommand,
): Promise<BrowserCommandResult> {
  return invoke<BrowserCommandResult>("browser_command", { sessionName, command });
}

export function browserAddress(input: string): string {
  const value = input.trim();
  const local = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1\])(?=[:/?#]|$)/i.test(value);
  const host = /^[^\s/?#:]+\.[^\s/?#:]+(?=[:/?#]|$)/.test(value);
  const port = /^[\w-]+:\d+(?:[/?#]|$)/.test(value);
  const explicit = /^[a-z][\w+.-]*:/i.test(value);
  if (!value || /^[~/]/.test(value)) throw new Error("请输入网址或搜索关键词");
  if (!local && !host && !port && !explicit) {
    return "https://www.bing.com/search?q=" + encodeURIComponent(value);
  }
  const prefix = local || port ? "http://" : explicit ? "" : "https://";
  let url: URL;
  try {
    url = new URL(prefix + value);
  } catch {
    throw new Error("网址格式不正确");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }
  return url.href;
}
