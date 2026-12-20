import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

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

export interface BrowserCommandResult {
  element: BrowserElement | null;
  diagnostics: BrowserDiagnostics | null;
  notice: string | null;
  snapshot: string | null;
  errors: string[] | null;
  consoleLogs: Array<{ id: string; level: string; text: string; timestamp: number }> | null;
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

export type BrowserCommand =
  | { type: "toolStatus" }
  | { type: "exportPdf" }
  | { type: "snapshot"; interactive: boolean; references?: boolean }
  | { type: "highlight"; selector: string }
  | { type: "getErrors"; clear: boolean }
  | { type: "clearConsole" }
  | { type: "inspectElement"; point?: { x: number; y: number } }
  | { type: "diagnostics"; source: "console" | "network"; errorsOnly: boolean; filter?: string }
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
  scope: "current tab";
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
