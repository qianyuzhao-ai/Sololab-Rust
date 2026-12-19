import { listen } from "@tauri-apps/api/event";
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
  error: string | null;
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
  element: BrowserElement | null;
  diagnostics: BrowserDiagnostics | null;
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
      windowsVirtualKeyCode?: number;
      text?: string;
      modifiers?: number;
    }
  | { type: "ack"; seq: number }
  | { type: "config"; maxFps?: number; pacing?: "ack" | "push" };

export type BrowserPage = { tabId: string; url: string };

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
  | { type: "snapshot"; interactive: boolean; compact: boolean; page?: BrowserPage }
  | { type: "highlight"; selector: string }
  | { type: "getErrors"; clear: boolean }
  | { type: "clearConsole" }
  | { type: "inspectElement"; point?: { x: number; y: number }; page: BrowserPage }
  | { type: "diagnostics"; source: "console" | "network"; errorsOnly: boolean; filter?: string }
  | { type: "screenshot"; fullPage: boolean; page?: BrowserPage }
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

export async function hasWorkspaceBrowserPage(workspaceId: string | null, requested?: string) {
  const sessionName = await resolveWorkspaceBrowserSession(workspaceId);
  if (requested && requested !== sessionName) return false;
  return invoke<boolean>("browser_has_active_page", { sessionName });
}

export function attachBrowserStream(
  tabId: string,
  sessionName: string,
  initialUrl: string | null,
  viewport: ViewportSpec | null,
  onEvent: (event: BrowserStreamEvent) => void,
  existingOnly = false,
): Promise<BrowserAttachResult> {
  const channel = new Channel<BrowserStreamEvent>();
  channel.onmessage = onEvent;
  return invoke<BrowserAttachResult>("browser_attach", {
    tabId,
    sessionName,
    initialUrl,
    existingOnly,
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

export interface BrowserToolAction {
  id: string;
  sessionName: string;
  sessionId: string;
  workspaceId: string | null;
  tool: string;
  tabAction: "list" | "new" | "switch" | "close" | null;
  phase: "started" | "waiting" | "completed" | "failed";
  tabId: string | null;
  timestamp: number;
  durationMs: number | null;
  reveal: boolean;
}

export interface BrowserControlState {
  pause: { sessionId: string | null; reason: string | null } | null;
  owners: Record<string, string>;
  actions: BrowserToolAction[];
}

export interface BrowserElement {
  sensitive: boolean;
  viewport: { width: number; height: number };
  tag: string;
  selector: string;
  rect: { x: number; y: number; width: number; height: number };
  html: string;
  styles: Record<string, string>;
  role: string | null;
  label: string;
  url: string;
}

export interface BrowserDiagnostics {
  scope: string;
  entries: Array<{ level: string; text: string } | Omit<BrowserNetworkRequest, "id">>;
}

export function browserControl(sessionName: string, action: "status" | "pause" | "resume" | "clear") {
  return invoke<BrowserControlState>("browser_control", { sessionName, action });
}

export function onBrowserAction(receive: (event: BrowserToolAction) => void) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return () => {};
  let cancelled = false;
  const pending = listen<BrowserToolAction>("sololab://browser-action", ({ payload }) => {
    if (!cancelled) receive(payload);
  }).catch((error) => console.warn("无法监听浏览器操作", error));
  return () => {
    cancelled = true;
    void pending.then((off) => off?.());
  };
}
