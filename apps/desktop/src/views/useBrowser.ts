import { useCallback, useEffect, useRef, useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import type { InspectorTab, RemoteBrowserTab } from "../stores/workbenchStore";
import {
  attachBrowserStream,
  browserAddress,
  detachBrowserStream,
  getBrowserEnvStatus,
  getBrowserSecurityConfig,
  installAgentBrowser,
  resolveWorkspaceBrowserSession,
  runBrowserCommand,
  sendBrowserInput,
  setBrowserSecurityConfig,
  type AgentBrowserEnvStatus,
  type BrowserA11yReport,
  type BrowserCommand,
  type BrowserDiffScreenshotResult,
  type BrowserDiffSnapshotResult,
  type BrowserNetworkRequest,
  type BrowserNetworkRoute,
  type BrowserRecordingState,
  type BrowserSecurityConfig,
  type BrowserStreamEvent,
  type BrowserTabInfo,
  type BrowserVitalsReport,
  type FrameMetadata,
} from "../bridge/browser";
import { isTauriRuntime } from "../bridge/tauriBridge";

export interface BrowserProps {
  active: boolean;
  activeTab: InspectorTab | null;
  browserTabCount: number;
  workspaceId: string | null;
  workspaceName: string | null;
  onTitle: (id: number, title: string) => void;
  onSyncTabs: (
    tabs: RemoteBrowserTab[],
    options?: { resetBindings?: boolean; focusActive?: boolean },
  ) => void;
  onNewBrowserTab: () => void;
  onInsertIntoChat: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
  registerCloseTab: (fn: ((browserTabId: string) => void) | null) => void;
}

const STREAM_SLOT_ID = 0;

export interface BrowserActivityEntry {
  id: string;
  action: string;
  params: unknown;
  status: "running" | "ok" | "error";
  durationMs?: number;
  timestamp: number;
}

export interface BrowserConsoleEntry {
  id: string;
  level: string;
  text: string;
  timestamp: number;
}

function decodeBase64ToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: "image/jpeg" });
}

function modifierBitmask(event: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): number {
  return (
    (event.altKey ? 1 : 0) |
    (event.ctrlKey ? 2 : 0) |
    (event.metaKey ? 4 : 0) |
    (event.shiftKey ? 8 : 0)
  );
}

function mouseButtonName(button: number): "left" | "middle" | "right" {
  if (button === 1) return "middle";
  if (button === 2) return "right";
  return "left";
}

export function useBrowser(
  {
    active,
    activeTab,
    browserTabCount,
    workspaceId,
    onTitle,
    onSyncTabs,
    onInsertIntoChat,
    registerCloseTab,
  }: BrowserProps,
  covered: boolean,
) {
  const id = STREAM_SLOT_ID;
  const initialUrlRef = useRef(activeTab?.browserUrl ?? "");
  const viewportHost = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const imeInput = useRef<HTMLTextAreaElement>(null);
  const frameMetaRef = useRef<FrameMetadata | null>(null);
  const activeRef = useRef(active && !covered);
  const pendingAckRef = useRef<number | null>(null);
  const drawingRef = useRef(false);
  const queuedFrameRef = useRef<{ seq: number; data: string; metadata: FrameMetadata } | null>(
    null,
  );
  const lastMoveRafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<{ x: number; y: number; modifiers: number } | null>(null);
  const consumedInitialUrlRef = useRef(false);
  const consoleSeqRef = useRef(0);
  const prevSessionRef = useRef("");
  const switchingTargetRef = useRef<string | null>(null);
  const creatingForInspectorIdRef = useRef<number | null>(null);

  const [env, setEnv] = useState<AgentBrowserEnvStatus | null>(null);
  const [envLoading, setEnvLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [bypassChromeCheck, setBypassChromeCheck] = useState(false);

  const [isolated, setIsolated] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [attachGeneration, setAttachGeneration] = useState(0);

  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [screencasting, setScreencasting] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [activeAgentAction, setActiveAgentAction] = useState<string | null>(null);

  // Phase 2 observable & tooling states
  const [activities, setActivities] = useState<BrowserActivityEntry[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<BrowserConsoleEntry[]>([]);
  const [pageErrors, setPageErrors] = useState<string[]>([]);
  const [snapshotText, setSnapshotText] = useState("");
  const [snapshotInteractive, setSnapshotInteractive] = useState(true);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [recording, setRecording] = useState<BrowserRecordingState>({
    active: false,
    path: null,
  });
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [capturingScreenshot, setCapturingScreenshot] = useState(false);
  const [a11yReport, setA11yReport] = useState<BrowserA11yReport | null>(null);
  const [vitalsReport, setVitalsReport] = useState<BrowserVitalsReport | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  // Phase 3 network, diff & security states
  const [networkRequests, setNetworkRequests] = useState<BrowserNetworkRequest[]>([]);
  const [networkRoutes, setNetworkRoutes] = useState<BrowserNetworkRoute[]>([]);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [harRecording, setHarRecording] = useState(false);
  const [diffBaselineReady, setDiffBaselineReady] = useState(false);
  const [diffSnapshot, setDiffSnapshot] = useState<BrowserDiffSnapshotResult | null>(null);
  const [diffScreenshot, setDiffScreenshot] = useState<BrowserDiffScreenshotResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [security, setSecurity] = useState<BrowserSecurityConfig>({
    allowedDomains: [],
    contentBoundaries: false,
    maxOutput: null,
    denyActions: [],
  });
  const [securitySaving, setSecuritySaving] = useState(false);

  const isVisible = active && !covered;
  activeRef.current = isVisible;

  const refreshEnv = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setEnvLoading(true);
    try {
      const status = await getBrowserEnvStatus();
      setEnv(status);
      if (status.chromeReady) setBypassChromeCheck(false);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setEnvLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshEnv();
    if (!isTauriRuntime()) return;
    getBrowserSecurityConfig()
      .then(setSecurity)
      .catch(() => {});
  }, [refreshEnv]);

  // Resolve workspace-shared session name (or isolated session).
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (isolated) {
      setSessionName("sololab-isolated");
      return;
    }
    let cancelled = false;
    resolveWorkspaceBrowserSession(workspaceId)
      .then((resolved) => {
        if (!cancelled) setSessionName(resolved);
      })
      .catch(() => {
        if (!cancelled) setSessionName("sololab-default");
      });
    return () => {
      cancelled = true;
    };
  }, [isolated, workspaceId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const drawFrame = useCallback(
    async (frame: { seq: number; data: string; metadata: FrameMetadata }) => {
      if (drawingRef.current) {
        queuedFrameRef.current = frame;
        return;
      }
      drawingRef.current = true;
      let current: typeof frame | null = frame;
      try {
        while (current) {
          const item = current;
          queuedFrameRef.current = null;
          frameMetaRef.current = item.metadata;
          const el = canvas.current;
          if (el) {
            try {
              const blob = decodeBase64ToBlob(item.data);
              const bitmap = await createImageBitmap(blob);
              const ctx = el.getContext("2d");
              if (ctx) {
                if (el.width !== bitmap.width || el.height !== bitmap.height) {
                  el.width = bitmap.width;
                  el.height = bitmap.height;
                }
                const cssBaseW = item.metadata.deviceWidth || bitmap.width;
                const cssBaseH = item.metadata.deviceHeight || bitmap.height;
                const hostRect = viewportHost.current?.getBoundingClientRect();
                const fit =
                  hostRect && hostRect.width > 0 && hostRect.height > 0
                    ? Math.min(1, hostRect.width / cssBaseW, hostRect.height / cssBaseH)
                    : 1;
                el.style.width = `${Math.round(cssBaseW * fit * 100) / 100}px`;
                el.style.height = `${Math.round(cssBaseH * fit * 100) / 100}px`;
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(bitmap, 0, 0);
              }
              bitmap.close();
              setHasFrame(true);
            } catch {
              // Ignore transient decode errors on torn frames
            }
          }
          if (activeRef.current) {
            pendingAckRef.current = null;
            void sendBrowserInput(id, { type: "ack", seq: item.seq }).catch(() => {});
          } else {
            pendingAckRef.current = item.seq;
          }
          current = queuedFrameRef.current;
        }
      } finally {
        drawingRef.current = false;
      }
    },
    [id],
  );

  // Resume ack pacing & maxFps when tab visibility changes.
  useEffect(() => {
    if (!connected) return;
    if (isVisible) {
      void sendBrowserInput(id, { type: "config", maxFps: 30, pacing: "ack" }).catch(() => {});
      if (pendingAckRef.current !== null) {
        const seq = pendingAckRef.current;
        pendingAckRef.current = null;
        void sendBrowserInput(id, { type: "ack", seq }).catch(() => {});
      }
    } else {
      void sendBrowserInput(id, { type: "config", maxFps: 1, pacing: "ack" }).catch(() => {});
    }
  }, [connected, id, isVisible]);

  const envReady = Boolean(env?.installed && (env.chromeReady || bypassChromeCheck));

  // Attach to agent-browser session stream once environment and sessionName are ready.
  useEffect(() => {
    if (!isTauriRuntime() || !envReady || !sessionName) return;
    let cancelled = false;
    setConnecting(true);
    setError("");
    setHasFrame(false);

    const rect = viewportHost.current?.getBoundingClientRect();
    const initialViewport =
      rect && rect.width >= 240 && rect.height >= 200
        ? {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            scale: Math.min(window.devicePixelRatio || 1, 2),
          }
        : null;

    let normalizedInitial: string | null = null;
    if (!consumedInitialUrlRef.current && initialUrlRef.current.trim()) {
      consumedInitialUrlRef.current = true;
      try {
        normalizedInitial = browserAddress(initialUrlRef.current);
      } catch {
        normalizedInitial = null;
      }
    }

    const handleEvent = (event: BrowserStreamEvent) => {
      if (cancelled) return;
      switch (event.type) {
        case "frame":
          void drawFrame(event);
          break;
        case "url":
          setUrl(event.url);
          setLoading(false);
          void runBrowserCommand(sessionName, { type: "getInfo" })
            .then((info) => {
              if (cancelled) return;
              if (info.title !== null) setTitle(info.title);
              if (info.tabs) {
                setTabs(info.tabs);
                onSyncTabs(info.tabs);
              }
            })
            .catch(() => {});
          break;
        case "status":
          setConnected(event.connected);
          setScreencasting(event.screencasting);
          break;
        case "command":
          setActiveAgentAction(event.action);
          setActivities((prev) =>
            [
              {
                id: event.id || `cmd-${event.timestamp}-${prev.length}`,
                action: event.action,
                params: event.params,
                status: "running" as const,
                timestamp: event.timestamp || Date.now(),
              },
              ...prev,
            ].slice(0, 120),
          );
          break;
        case "result":
          setActiveAgentAction(null);
          setActivities((prev) => {
            const idx = prev.findIndex((item) => item.id === event.id && item.status === "running");
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = {
                ...next[idx],
                status: event.success ? "ok" : "error",
                durationMs: event.durationMs,
              };
              return next;
            }
            return [
              {
                id: event.id || `res-${event.timestamp}-${prev.length}`,
                action: event.action,
                params: null,
                status: event.success ? ("ok" as const) : ("error" as const),
                durationMs: event.durationMs,
                timestamp: event.timestamp || Date.now(),
              },
              ...prev,
            ].slice(0, 120);
          });
          if (
            ["open", "navigate", "goto", "back", "forward", "reload", "tab", "click"].includes(
              event.action,
            )
          ) {
            void runBrowserCommand(sessionName, { type: "getInfo" })
              .then((info) => {
                if (cancelled) return;
                if (info.url !== null) setUrl(info.url);
                if (info.title !== null) setTitle(info.title);
                if (info.tabs) {
                  setTabs(info.tabs);
                  onSyncTabs(info.tabs, { focusActive: event.action === "tab" });
                }
              })
              .catch(() => {});
          }
          break;
        case "console":
          setConsoleLogs((prev) =>
            [
              ...prev,
              {
                id: `log-${++consoleSeqRef.current}`,
                level: event.level,
                text: event.text,
                timestamp: event.timestamp || Date.now(),
              },
            ].slice(-200),
          );
          break;
        case "error":
          setNotice(event.message);
          break;
        case "disconnected":
          setConnected(false);
          setScreencasting(false);
          setActiveAgentAction(null);
          break;
      }
    };

    const sessionChanged =
      prevSessionRef.current !== "" && prevSessionRef.current !== sessionName;
    prevSessionRef.current = sessionName;

    attachBrowserStream(id, sessionName, normalizedInitial, initialViewport, handleEvent)
      .then((res) => {
        if (cancelled) return;
        setConnected(true);
        setConnecting(false);
        if (res.url) setUrl(res.url);
        if (res.title) setTitle(res.title);
        setTabs(res.tabs);
        onSyncTabs(res.tabs, { resetBindings: sessionChanged, focusActive: true });
        setRecording(res.recording);
        setNetworkRoutes(res.routes);
        setHarRecording(res.harRecording);
        setDiffBaselineReady(res.hasDiffBaseline);
      })
      .catch((reason) => {
        if (cancelled) return;
        setConnecting(false);
        setConnected(false);
        setError(String(reason));
      });

    return () => {
      cancelled = true;
      if (lastMoveRafRef.current !== null) {
        cancelAnimationFrame(lastMoveRafRef.current);
        lastMoveRafRef.current = null;
      }
      void detachBrowserStream(id).catch(() => {});
    };
  }, [attachGeneration, drawFrame, envReady, id, onSyncTabs, sessionName]);

  // Keep viewport synced with container size.
  useEffect(() => {
    const el = viewportHost.current;
    if (!connected || !isVisible || !el || !sessionName) return;
    let timer: number | null = null;
    let lastWidth = 0;
    let lastHeight = 0;

    const schedule = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width < 240 || height < 160) return;
      if (Math.abs(width - lastWidth) < 4 && Math.abs(height - lastHeight) < 4) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        lastWidth = width;
        lastHeight = height;
        void runBrowserCommand(sessionName, {
          type: "setViewport",
          width,
          height,
          scale: Math.min(window.devicePixelRatio || 1, 2),
        }).catch(() => {});
      }, 180);
    };

    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [connected, isVisible, sessionName]);

  // Sync tab title when URL/title changes.
  useEffect(() => {
    if (!/^https?:\/\//i.test(url)) return;
    let label = title;
    if (!label) {
      try {
        label = new URL(url).hostname;
      } catch {
        label = url;
      }
    }
    if (activeTab) onTitle(activeTab.id, label);
  }, [activeTab, onTitle, title, url]);

  const exec = useCallback(
    async (command: BrowserCommand) => {
      if (!sessionName) return null;
      try {
        const res = await runBrowserCommand(sessionName, command);
        if (res.url !== null) setUrl(res.url);
        if (res.title !== null) setTitle(res.title);
        if (res.tabs !== null) {
          setTabs(res.tabs);
          onSyncTabs(res.tabs);
        }
        if (res.recording !== null) setRecording(res.recording);
        if (res.networkRoutes !== null) setNetworkRoutes(res.networkRoutes);
        if (res.harRecording !== null) setHarRecording(res.harRecording);
        if (res.diffBaselineReady !== null) setDiffBaselineReady(res.diffBaselineReady);
        if (res.notice) setNotice(res.notice);
        return res;
      } catch (reason) {
        setNotice(String(reason));
        return null;
      }
    },
    [onSyncTabs, sessionName],
  );

  // Register remote Chrome tab close handler for Inspector top bar `×` buttons.
  useEffect(() => {
    if (!connected || !sessionName) {
      registerCloseTab(null);
      return;
    }
    registerCloseTab((browserTabId: string) => {
      void exec({ type: "closeTab", target: browserTabId });
    });
    return () => registerCloseTab(null);
  }, [connected, exec, registerCloseTab, sessionName]);

  // Keep Inspector top-bar browser tabs 1:1 synced with agent-browser Chrome tabs.
  useEffect(() => {
    if (!connected || !activeTab || !sessionName) return;

    // Case 1: User selected a top-bar browser tab bound to a different Chrome tab -> switch.
    if (activeTab.browserTabId) {
      const activeRemote = tabs.find((t) => t.active)?.id;
      if (
        activeRemote &&
        activeTab.browserTabId !== activeRemote &&
        switchingTargetRef.current !== activeTab.browserTabId
      ) {
        const target = activeTab.browserTabId;
        switchingTargetRef.current = target;
        void exec({ type: "switchTab", target }).finally(() => {
          if (switchingTargetRef.current === target) {
            switchingTargetRef.current = null;
          }
        });
      }
      return;
    }

    // Case 2: Newly created additional browser tab (not yet bound) -> open new Chrome tab.
    if (
      browserTabCount > 1 &&
      tabs.length > 0 &&
      creatingForInspectorIdRef.current !== activeTab.id
    ) {
      const targetInspectorId = activeTab.id;
      creatingForInspectorIdRef.current = targetInspectorId;
      let targetUrl: string | undefined;
      if (activeTab.browserUrl?.trim()) {
        try {
          targetUrl = browserAddress(activeTab.browserUrl);
        } catch {
          targetUrl = undefined;
        }
      }
      if (targetUrl) {
        setDraft(null);
        setUrl(targetUrl);
        setLoading(true);
      }
      void exec({ type: "newTab", url: targetUrl }).finally(() => {
        setLoading(false);
        if (creatingForInspectorIdRef.current === targetInspectorId) {
          creatingForInspectorIdRef.current = null;
        }
      });
    }
  }, [activeTab, browserTabCount, connected, exec, sessionName, tabs]);

  const navigate = useCallback(
    async (input: string) => {
      if (!input.trim() || !isTauriRuntime()) return;
      let target: string;
      try {
        target = browserAddress(input);
      } catch (reason) {
        setNotice((reason as Error).message);
        return;
      }
      setDraft(null);
      setError("");
      setLoading(true);
      setUrl(target);
      try {
        const res = await runBrowserCommand(sessionName, { type: "navigate", url: target });
        if (res.url) setUrl(res.url);
        if (res.title !== null) setTitle(res.title);
        if (res.tabs) {
          setTabs(res.tabs);
          onSyncTabs(res.tabs);
        }
        if (!connected) setAttachGeneration((n) => n + 1);
      } catch (reason) {
        setError(String(reason));
      } finally {
        setLoading(false);
      }
    },
    [connected, onSyncTabs, sessionName],
  );

  const install = useCallback(async (installChrome: boolean) => {
    setInstalling(true);
    setError("");
    try {
      const updated = await installAgentBrowser(installChrome);
      setEnv(updated);
      if (updated.installed && updated.chromeReady) {
        setNotice("agent-browser 已安装就绪");
      } else if (updated.diagnosticMessage) {
        setNotice(updated.diagnosticMessage);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setInstalling(false);
    }
  }, []);

  const reconnect = useCallback(() => {
    setError("");
    setAttachGeneration((n) => n + 1);
  }, []);

  // Phase 2 actions
  const captureSnapshot = useCallback(
    async (interactive = snapshotInteractive) => {
      if (!sessionName || !connected) return "";
      setSnapshotLoading(true);
      try {
        const res = await runBrowserCommand(sessionName, {
          type: "snapshot",
          interactive,
          compact: true,
        });
        const text = res.snapshot ?? "";
        setSnapshotText(text);
        return text;
      } catch (reason) {
        setNotice(String(reason));
        return "";
      } finally {
        setSnapshotLoading(false);
      }
    },
    [connected, sessionName, snapshotInteractive],
  );

  const highlightRef = useCallback(
    async (selector: string) => {
      await exec({ type: "highlight", selector });
    },
    [exec],
  );

  const refreshPageErrors = useCallback(async () => {
    if (!sessionName || !connected) return;
    try {
      const res = await runBrowserCommand(sessionName, { type: "getErrors", clear: false });
      if (res.errors) setPageErrors(res.errors);
    } catch {
      // Ignore transient error fetch failures
    }
  }, [connected, sessionName]);

  const clearLogs = useCallback(async () => {
    setConsoleLogs([]);
    setPageErrors([]);
    if (!sessionName || !connected) return;
    await Promise.allSettled([
      runBrowserCommand(sessionName, { type: "clearConsole" }),
      runBrowserCommand(sessionName, { type: "getErrors", clear: true }),
    ]);
  }, [connected, sessionName]);

  const clearActivities = useCallback(() => {
    setActivities([]);
  }, []);

  const captureScreenshotToChat = useCallback(
    async (fullPage = false) => {
      if (!sessionName || !connected || capturingScreenshot) return;
      setCapturingScreenshot(true);
      try {
        const res = await runBrowserCommand(sessionName, {
          type: "screenshot",
          fullPage,
        });
        if (!res.screenshot) {
          setNotice("未能获取网页截图");
          return;
        }
        onInsertIntoChat({
          attachments: [
            {
              name: res.screenshot.fileName,
              size: res.screenshot.size,
              content: {
                type: "image",
                data: res.screenshot.data,
                mimeType: res.screenshot.mimeType,
              },
            },
          ],
        });
        setNotice("已将网页截图插入对话输入框");
      } catch (reason) {
        setNotice(String(reason));
      } finally {
        setCapturingScreenshot(false);
      }
    },
    [capturingScreenshot, connected, onInsertIntoChat, sessionName],
  );

  const sendSnapshotToChat = useCallback(async () => {
    if (!sessionName || !connected) return;
    const text = snapshotText.trim() || (await captureSnapshot(snapshotInteractive)).trim();
    if (!text) {
      setNotice("当前页面暂无可发送的快照内容");
      return;
    }
    const header = url && url !== "about:blank" ? `# Page Snapshot (${url})\n\n` : "# Page Snapshot\n\n";
    const body = header + text;
    onInsertIntoChat({
      attachments: [
        {
          name: "browser-snapshot.txt",
          size: new Blob([body]).size,
          content: { type: "text", text: body },
        },
      ],
    });
    setNotice("已将页面快照插入对话输入框");
  }, [captureSnapshot, connected, onInsertIntoChat, sessionName, snapshotInteractive, snapshotText, url]);

  const sendErrorsToChat = useCallback(() => {
    const errorLogs = consoleLogs
      .filter((entry) => entry.level === "error" || entry.level === "warning")
      .slice(-30)
      .map((entry) => `[console.${entry.level}] ${entry.text}`);
    const uncaught = pageErrors.map((err) => `[uncaught] ${err}`);
    const combined = [...uncaught, ...errorLogs];
    if (!combined.length) {
      setNotice("当前没有可发送的错误或警告日志");
      return;
    }
    const pageLabel = url && url !== "about:blank" ? `（${url}）` : "";
    const report = combined.join("\n");
    onInsertIntoChat({
      text: `请帮我排查当前页面${pageLabel}的以下运行时与控制台错误：`,
      attachments: [
        {
          name: "browser-errors.log",
          size: new Blob([report]).size,
          content: { type: "text", text: report },
        },
      ],
    });
    setNotice("已将错误日志插入对话输入框");
  }, [consoleLogs, onInsertIntoChat, pageErrors, url]);

  const toggleRecording = useCallback(async () => {
    if (!sessionName || !connected || recordingBusy) return;
    if (!recording.active && env && !env.ffmpegAvailable) {
      setNotice("录屏需要系统安装 ffmpeg（例如运行 brew install ffmpeg）");
      return;
    }
    setRecordingBusy(true);
    try {
      await exec({ type: recording.active ? "recordStop" : "recordStart" });
    } finally {
      setRecordingBusy(false);
    }
  }, [connected, env, exec, recording.active, recordingBusy, sessionName]);

  const runA11yAudit = useCallback(async () => {
    if (!sessionName || !connected || auditLoading) return;
    setAuditLoading(true);
    try {
      const res = await runBrowserCommand(sessionName, { type: "auditA11y" });
      if (res.a11y) setA11yReport(res.a11y);
    } catch (reason) {
      setNotice(String(reason));
    } finally {
      setAuditLoading(false);
    }
  }, [auditLoading, connected, sessionName]);

  const runVitalsCheck = useCallback(async () => {
    if (!sessionName || !connected || auditLoading) return;
    setAuditLoading(true);
    try {
      const res = await runBrowserCommand(sessionName, { type: "inspectVitals" });
      if (res.vitals) setVitalsReport(res.vitals);
    } catch (reason) {
      setNotice(String(reason));
    } finally {
      setAuditLoading(false);
    }
  }, [auditLoading, connected, sessionName]);

  const sendDiagnosticsToChat = useCallback(() => {
    const sections: string[] = [];
    if (url && url !== "about:blank") sections.push(`URL: ${url}`);
    if (vitalsReport) {
      if (vitalsReport.raw) {
        sections.push("## Web Vitals\n" + vitalsReport.raw);
      } else {
        const lines = [
          vitalsReport.lcpMs !== null ? `LCP: ${Math.round(vitalsReport.lcpMs)}ms` : null,
          vitalsReport.fcpMs !== null ? `FCP: ${Math.round(vitalsReport.fcpMs)}ms` : null,
          vitalsReport.ttfbMs !== null ? `TTFB: ${Math.round(vitalsReport.ttfbMs)}ms` : null,
          vitalsReport.inpMs !== null ? `INP: ${Math.round(vitalsReport.inpMs)}ms` : null,
          vitalsReport.cls !== null ? `CLS: ${vitalsReport.cls.toFixed(3)}` : null,
        ].filter(Boolean);
        if (lines.length) sections.push("## Web Vitals\n" + lines.join("\n"));
      }
    }
    if (a11yReport) {
      if (a11yReport.raw) {
        sections.push("## Accessibility Audit\n" + a11yReport.raw);
      } else {
        const lines = a11yReport.violations.map(
          (v) =>
            `- [${v.impact}] ${v.id}: ${v.help} (${v.nodesCount} nodes${v.targets.length ? ` · ${v.targets.join(", ")}` : ""})`,
        );
        sections.push(
          `## Accessibility Audit (${a11yReport.violations.length} violations, ${a11yReport.incompleteCount} incomplete)\n` +
            (lines.length ? lines.join("\n") : "No violations."),
        );
      }
    }
    if (sections.length <= 1 && !vitalsReport && !a11yReport) {
      setNotice("请先运行无障碍审计或性能检测");
      return;
    }
    const content = sections.join("\n\n");
    onInsertIntoChat({
      text: "请根据这份页面诊断报告帮我优化页面无障碍或性能问题：",
      attachments: [
        {
          name: "browser-diagnostics.md",
          size: new Blob([content]).size,
          content: { type: "text", text: content },
        },
      ],
    });
    setNotice("已将诊断报告插入对话输入框");
  }, [a11yReport, onInsertIntoChat, url, vitalsReport]);

  // Phase 3 actions: Network, Diff, Security
  const refreshNetworkRequests = useCallback(
    async (filter?: string, resourceType?: string) => {
      if (!sessionName || !connected) return;
      setNetworkLoading(true);
      try {
        const res = await runBrowserCommand(sessionName, {
          type: "networkRequests",
          filter,
          resourceType,
          clear: false,
        });
        if (res.networkRequests) setNetworkRequests(res.networkRequests);
      } catch (reason) {
        setNotice(String(reason));
      } finally {
        setNetworkLoading(false);
      }
    },
    [connected, sessionName],
  );

  const clearNetworkRequests = useCallback(async () => {
    setNetworkRequests([]);
    if (!sessionName || !connected) return;
    await exec({ type: "networkRequests", clear: true });
  }, [connected, exec, sessionName]);

  const addNetworkRoute = useCallback(
    async (params: {
      urlPattern: string;
      abort: boolean;
      body?: string;
      resourceType?: string;
      allowOrigin?: string;
    }) => {
      if (!sessionName || !connected) return false;
      const res = await exec({
        type: "networkRouteAdd",
        urlPattern: params.urlPattern,
        abort: params.abort,
        body: params.body,
        resourceType: params.resourceType,
        allowOrigin: params.allowOrigin,
      });
      return res !== null;
    },
    [connected, exec, sessionName],
  );

  const removeNetworkRoute = useCallback(
    async (urlPattern?: string) => {
      if (!sessionName || !connected) return;
      await exec({ type: "networkRouteRemove", urlPattern });
    },
    [connected, exec, sessionName],
  );

  const toggleHarRecording = useCallback(async () => {
    if (!sessionName || !connected) return;
    await exec({ type: harRecording ? "networkHarStop" : "networkHarStart" });
  }, [connected, exec, harRecording, sessionName]);

  const sendNetworkToChat = useCallback(() => {
    if (!networkRequests.length) {
      setNotice("暂无网络请求记录可发送");
      return;
    }
    const failed = networkRequests.filter((r) => r.status !== null && r.status >= 400);
    const list = (failed.length ? failed : networkRequests.slice(-40))
      .map(
        (r) =>
          `${r.method} ${r.status ?? "pending"} [${r.resourceType}] ${r.url}${r.durationMs ? ` (${r.durationMs}ms)` : ""}`,
      )
      .join("\n");
    onInsertIntoChat({
      text: failed.length
        ? "请帮我排查当前页面的以下失败网络请求："
        : "这是当前页面的网络请求日志，请结合上下文分析：",
      attachments: [
        {
          name: "browser-network.log",
          size: new Blob([list]).size,
          content: { type: "text", text: list },
        },
      ],
    });
    setNotice("已将网络请求日志插入对话输入框");
  }, [networkRequests, onInsertIntoChat]);

  const captureDiffBaseline = useCallback(async () => {
    if (!sessionName || !connected || diffLoading) return;
    setDiffLoading(true);
    try {
      const res = await runBrowserCommand(sessionName, { type: "diffCaptureBaseline" });
      if (res.snapshot !== null) setSnapshotText(res.snapshot);
      if (res.diffBaselineReady !== null) setDiffBaselineReady(res.diffBaselineReady);
      if (res.notice) setNotice(res.notice);
      setDiffSnapshot(null);
      setDiffScreenshot(null);
    } catch (reason) {
      setNotice(String(reason));
    } finally {
      setDiffLoading(false);
    }
  }, [connected, diffLoading, sessionName]);

  const runDiffSnapshot = useCallback(async () => {
    if (!sessionName || !connected || diffLoading) return;
    setDiffLoading(true);
    try {
      const res = await runBrowserCommand(sessionName, { type: "diffSnapshot" });
      if (res.diffSnapshot) setDiffSnapshot(res.diffSnapshot);
    } catch (reason) {
      setNotice(String(reason));
    } finally {
      setDiffLoading(false);
    }
  }, [connected, diffLoading, sessionName]);

  const runDiffScreenshot = useCallback(
    async (threshold = 0.1) => {
      if (!sessionName || !connected || diffLoading) return;
      setDiffLoading(true);
      try {
        const res = await runBrowserCommand(sessionName, {
          type: "diffScreenshot",
          threshold,
        });
        if (res.diffScreenshot) setDiffScreenshot(res.diffScreenshot);
      } catch (reason) {
        setNotice(String(reason));
      } finally {
        setDiffLoading(false);
      }
    },
    [connected, diffLoading, sessionName],
  );

  const sendDiffToChat = useCallback(() => {
    const attachments: PromptAttachment[] = [];
    if (diffSnapshot?.diff) {
      attachments.push({
        name: "browser-snapshot-diff.diff",
        size: new Blob([diffSnapshot.diff]).size,
        content: { type: "text", text: diffSnapshot.diff },
      });
    }
    if (diffScreenshot?.diffImageBase64) {
      attachments.push({
        name: "browser-visual-diff.png",
        size: Math.floor((diffScreenshot.diffImageBase64.length * 3) / 4),
        content: {
          type: "image",
          data: diffScreenshot.diffImageBase64,
          mimeType: "image/png",
        },
      });
    }
    if (!attachments.length) {
      setNotice("请先运行结构 Diff 或视觉像素 Diff");
      return;
    }
    const pct =
      diffScreenshot?.mismatchPercent !== null && diffScreenshot?.mismatchPercent !== undefined
        ? `（视觉像素差异 ${diffScreenshot.mismatchPercent.toFixed(2)}%）`
        : "";
    onInsertIntoChat({
      text: `这是当前页面与基准状态的对比结果${pct}，请帮我核对变更是否符合预期：`,
      attachments,
    });
    setNotice("已将对比结果插入对话输入框");
  }, [diffScreenshot, diffSnapshot, onInsertIntoChat]);

  const saveSecurity = useCallback(
    async (next: BrowserSecurityConfig, restartSession = false) => {
      setSecuritySaving(true);
      try {
        const saved = await setBrowserSecurityConfig(next);
        setSecurity(saved);
        if (restartSession && sessionName) {
          await exec({ type: "closeSession" });
          setConnected(false);
          setHasFrame(false);
          setAttachGeneration((n) => n + 1);
          setNotice("安全策略已保存，正在重启浏览器会话使其生效…");
        } else {
          setNotice("安全策略已保存（新启动的会话与 Agent 将自动生效）");
        }
      } catch (reason) {
        setNotice(String(reason));
      } finally {
        setSecuritySaving(false);
      }
    },
    [exec, sessionName],
  );

  const mapPoint = useCallback((clientX: number, clientY: number) => {
    const el = canvas.current;
    const meta = frameMetaRef.current;
    if (!el || !meta || meta.deviceWidth <= 0 || meta.deviceHeight <= 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(
      0,
      Math.min(meta.deviceWidth, ((clientX - rect.left) / rect.width) * meta.deviceWidth),
    );
    const y = Math.max(
      0,
      Math.min(meta.deviceHeight, ((clientY - rect.top) / rect.height) * meta.deviceHeight),
    );
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }, []);

  const focusViewport = useCallback(() => {
    imeInput.current?.focus({ preventScroll: true });
  }, []);

  const onMouseDown = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      event.preventDefault();
      focusViewport();
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      void sendBrowserInput(id, {
        type: "mouse",
        eventType: "mousePressed",
        x: pt.x,
        y: pt.y,
        button: mouseButtonName(event.button),
        clickCount: event.detail || 1,
        modifiers: modifierBitmask(event),
      });
    },
    [focusViewport, id, mapPoint],
  );

  const onMouseUp = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      void sendBrowserInput(id, {
        type: "mouse",
        eventType: "mouseReleased",
        x: pt.x,
        y: pt.y,
        button: mouseButtonName(event.button),
        clickCount: event.detail || 1,
        modifiers: modifierBitmask(event),
      });
    },
    [id, mapPoint],
  );

  const onMouseMove = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      pendingMoveRef.current = { x: pt.x, y: pt.y, modifiers: modifierBitmask(event) };
      if (lastMoveRafRef.current === null) {
        lastMoveRafRef.current = requestAnimationFrame(() => {
          lastMoveRafRef.current = null;
          const next = pendingMoveRef.current;
          pendingMoveRef.current = null;
          if (!next) return;
          void sendBrowserInput(id, {
            type: "mouse",
            eventType: "mouseMoved",
            x: next.x,
            y: next.y,
            modifiers: next.modifiers,
          });
        });
      }
    },
    [id, mapPoint],
  );

  const onWheel = useCallback(
    (event: React.WheelEvent<HTMLCanvasElement>) => {
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      void sendBrowserInput(id, {
        type: "mouse",
        eventType: "mouseWheel",
        x: pt.x,
        y: pt.y,
        deltaX: Math.round(event.deltaX),
        deltaY: Math.round(event.deltaY),
        modifiers: modifierBitmask(event),
      });
    },
    [id, mapPoint],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || event.key === "Process") return;
      const modifiers = modifierBitmask(event);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") {
        return;
      }
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        return;
      }
      event.preventDefault();
      void sendBrowserInput(id, {
        type: "keyboard",
        eventType: "keyDown",
        key: event.key,
        code: event.code,
        modifiers,
      });
    },
    [id],
  );

  const onKeyUp = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || event.key === "Process") return;
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        return;
      }
      void sendBrowserInput(id, {
        type: "keyboard",
        eventType: "keyUp",
        key: event.key,
        code: event.code,
        modifiers: modifierBitmask(event),
      });
    },
    [id],
  );

  const onInput = useCallback(
    (event: React.FormEvent<HTMLTextAreaElement>) => {
      const native = event.nativeEvent as InputEvent;
      if (native.isComposing) return;
      const target = event.currentTarget;
      const text = target.value;
      target.value = "";
      if (!text) return;
      void sendBrowserInput(id, {
        type: "keyboard",
        eventType: "char",
        text,
      });
    },
    [id],
  );

  const onCompositionEnd = useCallback(
    (event: React.CompositionEvent<HTMLTextAreaElement>) => {
      const text = event.data || event.currentTarget.value;
      event.currentTarget.value = "";
      if (!text) return;
      void sendBrowserInput(id, {
        type: "keyboard",
        eventType: "char",
        text,
      });
    },
    [id],
  );

  const onPaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const text = event.clipboardData.getData("text");
      if (!text) return;
      event.preventDefault();
      event.currentTarget.value = "";
      void sendBrowserInput(id, {
        type: "keyboard",
        eventType: "char",
        text,
      });
    },
    [id],
  );

  const closeSession = useCallback(async () => {
    await exec({ type: "closeSession" });
    setConnected(false);
    setScreencasting(false);
    setHasFrame(false);
    setTabs([]);
  }, [exec]);

  return {
    viewportHost,
    canvas,
    imeInput,
    env,
    envLoading,
    envReady,
    installing,
    install,
    refreshEnv,
    bypassChromeCheck,
    setBypassChromeCheck,
    sessionName,
    isolated,
    setIsolated,
    connected,
    connecting,
    screencasting,
    hasFrame,
    url,
    title,
    tabs,
    loading,
    error,
    notice,
    draft,
    activeAgentAction,
    // Phase 2 observable state & actions
    activities,
    consoleLogs,
    pageErrors,
    snapshotText,
    snapshotInteractive,
    setSnapshotInteractive,
    snapshotLoading,
    recording,
    recordingBusy,
    capturingScreenshot,
    a11yReport,
    vitalsReport,
    auditLoading,
    captureSnapshot,
    highlightRef,
    refreshPageErrors,
    clearLogs,
    clearActivities,
    captureScreenshotToChat,
    sendSnapshotToChat,
    sendErrorsToChat,
    toggleRecording,
    runA11yAudit,
    runVitalsCheck,
    sendDiagnosticsToChat,
    // Phase 3 network, diff & security state & actions
    networkRequests,
    networkRoutes,
    networkLoading,
    harRecording,
    diffBaselineReady,
    diffSnapshot,
    diffScreenshot,
    diffLoading,
    security,
    securitySaving,
    refreshNetworkRequests,
    clearNetworkRequests,
    addNetworkRoute,
    removeNetworkRoute,
    toggleHarRecording,
    sendNetworkToChat,
    captureDiffBaseline,
    runDiffSnapshot,
    runDiffScreenshot,
    sendDiffToChat,
    saveSecurity,
    setDraft,
    setNotice,
    navigate,
    exec,
    reconnect,
    closeSession,
    handlers: {
      onMouseDown,
      onMouseUp,
      onMouseMove,
      onWheel,
      onKeyDown,
      onKeyUp,
      onInput,
      onCompositionEnd,
      onPaste,
    },
  };
}
