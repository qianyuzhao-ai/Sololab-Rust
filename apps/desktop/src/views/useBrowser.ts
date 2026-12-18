import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import type { InspectorTab, RemoteBrowserTab } from "../stores/workbenchStore";
import {
  attachBrowserStream,
  type BrowserInput,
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
import { browserAddress } from "../bridge/browserAddress";
import { mergeTitles, newPopup, placeholderTitle, type PopupIntent } from "./browserSync";
import { isTauriRuntime } from "../bridge/tauriBridge";

export interface BrowserProps {
  active: boolean;
  activeTab: InspectorTab | null;
  browserTabCount: number;
  workspaceId: string | null;
  workspaceName: string | null;
  onSyncTabs: (
    tabs: RemoteBrowserTab[],
    options?: { resetBindings?: boolean; focusActive?: boolean; isolated?: boolean },
  ) => void;
  onNewBrowserTab: () => void;
  onInsertIntoChat: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
  registerCloseTab: (fn: ((browserTabId: string) => void) | null) => void;
}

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
    onSyncTabs,
    onInsertIntoChat: insertIntoChat,
    registerCloseTab,
  }: BrowserProps,
  covered: boolean,
  privateSession: string | null,
) {
  const streamId = useRef("");
  const mounted = useRef(false);
  const closed = useRef(false);
  const closing = useRef(false);
  const attachPending = useRef<Promise<unknown> | null>(null);
  const revision = useRef(0);
  const remoteTabs = useRef<BrowserTabInfo[]>([]);
  const popupIntent = useRef<PopupIntent | null>(null);
  const requestRefresh = useRef<(delay?: number) => void>(() => {});
  const navigationSeq = useRef(0);
  const remoteId = useRef<string | undefined>(undefined);
  const existingOnly = useRef(!privateSession && activeTab?.existingOnly === true);
  const initialUrlRef = useRef(
    !privateSession && !activeTab?.browserTabId && activeTab?.workspaceId === workspaceId
      ? activeTab.browserUrl ?? ""
      : "",
  );
  const onInsertIntoChat = useCallback((payload: Parameters<typeof insertIntoChat>[0]) => {
    if (mounted.current) insertIntoChat(payload);
  }, [insertIntoChat]);

  useLayoutEffect(() => {
    mounted.current = true;
    onSyncTabs([], { resetBindings: true, isolated: !!privateSession });
    return () => {
      mounted.current = false;
    };
  }, [onSyncTabs, privateSession]);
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
  const switchingTargetRef = useRef<string | null>(null);
  const creatingForInspectorIdRef = useRef<number | null>(null);

  const [env, setEnv] = useState<AgentBrowserEnvStatus | null>(null);
  const [envLoading, setEnvLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [bypassChromeCheck, setBypassChromeCheck] = useState(false);

  const [resolveAttempt, setResolveAttempt] = useState(0);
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
  const [failures, setFailures] = useState<Record<string, { url: string; message: string }>>({});
  const navigationError = activeTab?.browserTabId ? failures[activeTab.browserTabId] : undefined;
  const clearFailure = useCallback((id?: string, keepUrl?: string) => {
    if (!id) return;
    setFailures((current) => {
      if (!current[id] || current[id].url === keepUrl) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);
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
    if (privateSession) {
      setSessionName(privateSession);
      return;
    }
    let cancelled = false;
    resolveWorkspaceBrowserSession(workspaceId)
      .then((resolved) => {
        if (!cancelled) setSessionName(resolved);
      })
      .catch((reason) => {
        if (!cancelled) setError(String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [privateSession, resolveAttempt, workspaceId]);

  useEffect(() => {
    if (!privateSession) return;
    return () => {
      // A private daemon belongs only to this pane. Wait for any late launch.
      void Promise.resolve(attachPending.current).catch(() => {}).then(async () => {
        if (!mounted.current && !closed.current && attachPending.current) {
          await runBrowserCommand(privateSession, { type: "closeSession" });
        }
      }).catch((reason) => console.warn("关闭独立浏览器会话失败", reason));
    };
  }, [privateSession]);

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
          const owner = streamId.current;
          queuedFrameRef.current = null;
          frameMetaRef.current = item.metadata;
          const el = canvas.current;
          if (el) {
            try {
              const blob = decodeBase64ToBlob(item.data);
              const bitmap = await createImageBitmap(blob);
              if (!mounted.current || owner !== streamId.current) {
                bitmap.close();
                current = queuedFrameRef.current;
                continue;
              }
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
            void sendBrowserInput(streamId.current, { type: "ack", seq: item.seq }).catch(() => {});
          } else {
            pendingAckRef.current = item.seq;
          }
          current = queuedFrameRef.current;
        }
      } finally {
        drawingRef.current = false;
      }
    },
    [],
  );

  // Resume ack pacing & maxFps when tab visibility changes.
  useEffect(() => {
    if (!connected) return;
    if (isVisible) {
      void sendBrowserInput(streamId.current, { type: "config", maxFps: 30, pacing: "ack" }).catch(() => {});
      if (pendingAckRef.current !== null) {
        const seq = pendingAckRef.current;
        pendingAckRef.current = null;
        void sendBrowserInput(streamId.current, { type: "ack", seq }).catch(() => {});
      }
    } else {
      void sendBrowserInput(streamId.current, { type: "config", maxFps: 1, pacing: "ack" }).catch(() => {});
    }
  }, [connected, isVisible]);

  const envReady = Boolean(env?.installed && (env.chromeReady || bypassChromeCheck));

  const applyTabs = useCallback((incoming: BrowserTabInfo[]) => {
    if (!mounted.current || closed.current || !incoming.length) return;
    const previous = remoteTabs.current;
    const next = mergeTitles(previous, incoming);
    const selected = next.find((tab) => tab.active);
    const changed = selected?.id !== remoteId.current;
    const prior = previous.find((t) => t.active);
    const intent = popupIntent.current;
    if (intent && (performance.now() > intent.expires || (changed && selected?.id !== intent.source))) {
      popupIntent.current = null;
    }
    const popup = popupIntent.current && newPopup(popupIntent.current, next, performance.now());
    const focusPopup = popup && activeRef.current && !switchingTargetRef.current && !creatingForInspectorIdRef.current;
    if (focusPopup) {
      popupIntent.current = null;
      // Let the normal Inspector selection effect switch Chrome to the new page.
      onSyncTabs(next.map((t) => ({ ...t, active: t.id === popup.id })), { focusActive: true });
    }
    if (next.length === previous.length && next.every((t, i) => {
      const old = previous[i];
      return t.id === old.id && t.active === old.active && t.url === old.url &&
        t.title === old.title && t.label === old.label;
    })) return;
    revision.current++;
    remoteTabs.current = next;
    if (selected && (changed || prior?.url !== selected.url)) {
      if (placeholderTitle(selected)) requestRefresh.current(changed ? 0 : 380);
      if (!changed) clearFailure(selected.id, selected.url);
    }
    for (const tab of previous) {
      if (!next.some((t) => t.id === tab.id)) clearFailure(tab.id);
    }
    remoteId.current = selected?.id;
    if (selected) {
      setUrl(selected.url);
      setTitle(selected.title);
      if (changed) setDraft(null);
    }
    setTabs(next);
    if (!focusPopup) onSyncTabs(next, { focusActive: changed });
  }, [clearFailure, onSyncTabs]);

  const watchPopup = useCallback((focus: boolean) => {
    if (!remoteId.current) return;
    popupIntent.current = {
      source: switchingTargetRef.current ?? remoteId.current,
      known: new Set(remoteTabs.current.map((t) => t.id)),
      expires: performance.now() + 1800,
      focus,
    };
    // Native target=_blank clicks can open a background tab without a URL event.
    requestRefresh.current(180);
  }, []);

  // Attach to agent-browser session stream once environment and sessionName are ready.
  useEffect(() => {
    if (!isTauriRuntime() || !envReady || !sessionName) return;
    let cancelled = false;
    let attached = false;
    let disconnected = false;
    const id = crypto.randomUUID();
    streamId.current = id;
    closed.current = false;
    pendingAckRef.current = null;
    queuedFrameRef.current = null;
    const startingRevision = ++revision.current;
    setConnected(false);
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

    // Older CLI versions may omit tabs. Collapse bursts and let pushed snapshots win.
    let refreshTimer: number | undefined;
    let refreshing = false;
    let titleRetries = 0;
    const scheduleRefresh = (delay = 250) => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(async () => {
        if (cancelled || disconnected || closing.current || closed.current) return;
        if (refreshing) {
          scheduleRefresh();
          return;
        }
        refreshing = true;
        const expected = revision.current;
        const intent = popupIntent.current;
        try {
          const info = await runBrowserCommand(sessionName, { type: "getInfo" });
          if (cancelled || closed.current || !info.tabs?.length) return;
          const selected = info.tabs.find((t) => t.active);
          const current = remoteTabs.current.find((t) => t.active);
          if (expected === revision.current) {
            applyTabs(info.tabs);
          } else if (selected && selected.id === current?.id && selected.url === current.url &&
              placeholderTitle(current) && !placeholderTitle(selected)) {
            applyTabs(remoteTabs.current.map((t) => t.active ? selected : t));
          }
          // A fast tab switch can precede the document's title, especially
          // with a newly created popup. Bound retries for genuinely untitled pages.
          const pending = remoteTabs.current.find((t) => t.active);
          if (pending && placeholderTitle(pending) && titleRetries < 2) {
            titleRetries++;
            scheduleRefresh(400 * titleRetries);
          } else if (intent && intent === popupIntent.current && intent.expires - performance.now() > 900) {
            scheduleRefresh(850);
          }
        } catch (reason) {
          if (!cancelled) setNotice(String(reason));
        } finally {
          refreshing = false;
        }
      }, delay);
    };
    requestRefresh.current = (delay) => {
      titleRetries = 0;
      scheduleRefresh(delay);
    };
    const handleEvent = (event: BrowserStreamEvent) => {
      if (cancelled || !mounted.current || closed.current) return;
      switch (event.type) {
        case "tabs":
          if (event.tabs.length) {
            applyTabs(event.tabs);
          } else {
            revision.current++;
            remoteId.current = undefined;
            remoteTabs.current = [];
            setFailures({});
            setTabs([]);
            setTitle("");
            setUrl("");
            setDraft(null);
            onSyncTabs([], { resetBindings: true });
          }
          break;
        case "frame":
          void drawFrame(event);
          break;
        case "url":
          setUrl(event.url);
          setLoading(false);
          scheduleRefresh();
          break;
        case "status":
          if (attached) setConnected(event.connected);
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
          if (event.success && [
            "open", "navigate", "goto", "back", "forward", "reload", "click",
            "tab", "tab_new", "tab_switch", "tab_close",
          ].includes(event.action)) scheduleRefresh();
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
          disconnected = true;
          window.clearTimeout(refreshTimer);
          setConnected(false);
          setScreencasting(false);
          setActiveAgentAction(null);
          break;
      }
    };

    const pending = attachBrowserStream(
      id, sessionName, normalizedInitial, initialViewport, handleEvent,
      existingOnly.current && attachGeneration === 0,
    );
    attachPending.current = pending;
    void pending
      .then((res) => {
        if (cancelled || !mounted.current) return;
        attached = true;
        setConnected(!disconnected);
        setConnecting(false);
        if (startingRevision === revision.current) applyTabs(res.tabs);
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
      })
      .finally(() => {
        // Cleanup may have run before Rust finished registering this stream.
        if (cancelled) void detachBrowserStream(id).catch(() => {});
      });

    return () => {
      cancelled = true;
      streamId.current = "";
      popupIntent.current = null;
      requestRefresh.current = () => {};
      window.clearTimeout(refreshTimer);
      if (lastMoveRafRef.current !== null) {
        cancelAnimationFrame(lastMoveRafRef.current);
        lastMoveRafRef.current = null;
      }
      void detachBrowserStream(id).catch(() => {});
    };
  }, [applyTabs, attachGeneration, drawFrame, envReady, onSyncTabs, sessionName]);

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
        if (closing.current || closed.current) return;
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

  const exec = useCallback(
    async (command: BrowserCommand) => {
      if (!sessionName || !mounted.current) return null;
      const expected = revision.current;
      const owner = remoteId.current;
      const history = command.type === "back" || command.type === "forward" || command.type === "reload";
      if (history || ["newTab", "switchTab", "closeTab"].includes(command.type)) {
        if (command.type !== "switchTab" || command.target !== popupIntent.current?.source) {
          popupIntent.current = null;
        }
        navigationSeq.current++;
        setLoading(false);
      }
      try {
        const res = await runBrowserCommand(sessionName, command);
        if (!mounted.current) return null;
        if (history) clearFailure(owner);
        if (command.type === "switchTab") requestRefresh.current(0);
        if (res.tabs && expected === revision.current) applyTabs(res.tabs);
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
    [applyTabs, clearFailure, sessionName],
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
        const expected = revision.current;
        switchingTargetRef.current = target;
        void exec({ type: "switchTab", target }).then((result) => {
          if (switchingTargetRef.current !== target) return;
          switchingTargetRef.current = null;
          if (!result && mounted.current && expected === revision.current) {
            onSyncTabs(tabs, { focusActive: true });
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
  }, [activeTab, browserTabCount, connected, exec, onSyncTabs, sessionName, tabs]);

  const navigate = useCallback(
    async (input: string) => {
      if (!sessionName || !input.trim() || !isTauriRuntime()) return;
      let target: string;
      try {
        target = browserAddress(input);
      } catch (reason) {
        setNotice((reason as Error).message);
        return;
      }
      const owner = remoteId.current;
      const seq = ++navigationSeq.current;
      popupIntent.current = null;
      clearFailure(owner);
      setDraft(null);
      setError("");
      setLoading(true);
      setUrl(target);
      try {
        const expected = revision.current;
        const res = await runBrowserCommand(sessionName, { type: "navigate", url: target });
        if (!mounted.current || seq !== navigationSeq.current) return;
        if (expected === revision.current && res.tabs) applyTabs(res.tabs);
        requestRefresh.current(300);
        if (!connected) setAttachGeneration((n) => n + 1);
      } catch (reason) {
        if (!mounted.current || seq !== navigationSeq.current) return;
        if (owner && connected) {
          setFailures((prev) => ({ ...prev, [owner]: { url: target, message: String(reason) } }));
        } else {
          setError(String(reason));
        }
      } finally {
        if (seq === navigationSeq.current) setLoading(false);
      }
    },
    [applyTabs, clearFailure, connected, sessionName],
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
    if (!sessionName) setResolveAttempt((n) => n + 1);
    else setAttachGeneration((n) => n + 1);
  }, [sessionName]);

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

  const closeSession = useCallback(async () => {
    if (closed.current) return true;
    if (!sessionName || closing.current) return false;
    closing.current = true;
    const result = await exec({ type: "closeSession" });
    closing.current = false;
    if (!result) return false;
    closed.current = true;
    revision.current++;
    remoteId.current = undefined;
    remoteTabs.current = [];
    navigationSeq.current++;
    setFailures({});
    setConnected(false);
    setScreencasting(false);
    setHasFrame(false);
    setTabs([]);
    setUrl("");
    setTitle("");
    setDraft(null);
    setActivities([]);
    setActiveAgentAction(null);
    setConsoleLogs([]);
    setPageErrors([]);
    setSnapshotText("");
    setA11yReport(null);
    setVitalsReport(null);
    setNetworkRequests([]);
    setDiffSnapshot(null);
    setDiffScreenshot(null);
    onSyncTabs([], { resetBindings: true, isolated: !!privateSession });
    return true;
  }, [exec, onSyncTabs, privateSession, sessionName]);

  const saveSecurity = useCallback(
    async (next: BrowserSecurityConfig, restartSession = false) => {
      setSecuritySaving(true);
      try {
        const saved = await setBrowserSecurityConfig(next);
        setSecurity(saved);
        if (restartSession && sessionName) {
          if (!(await closeSession())) return;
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
    [closeSession, sessionName],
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
      void sendBrowserInput(streamId.current, {
        type: "mouse",
        eventType: "mousePressed",
        x: pt.x,
        y: pt.y,
        button: mouseButtonName(event.button),
        clickCount: event.detail || 1,
        modifiers: modifierBitmask(event),
      });
    },
    [focusViewport, mapPoint],
  );

  const onMouseUp = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      if (event.button !== 2) watchPopup(event.button === 0 && !event.metaKey && !event.ctrlKey);
      void sendBrowserInput(streamId.current, {
        type: "mouse",
        eventType: "mouseReleased",
        x: pt.x,
        y: pt.y,
        button: mouseButtonName(event.button),
        clickCount: event.detail || 1,
        modifiers: modifierBitmask(event),
      });
    },
    [mapPoint, watchPopup],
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
          void sendBrowserInput(streamId.current, {
            type: "mouse",
            eventType: "mouseMoved",
            x: next.x,
            y: next.y,
            modifiers: next.modifiers,
          });
        });
      }
    },
    [mapPoint],
  );

  const onWheel = useCallback(
    (event: React.WheelEvent<HTMLCanvasElement>) => {
      const pt = mapPoint(event.clientX, event.clientY);
      if (!pt) return;
      void sendBrowserInput(streamId.current, {
        type: "mouse",
        eventType: "mouseWheel",
        x: pt.x,
        y: pt.y,
        deltaX: Math.round(event.deltaX),
        deltaY: Math.round(event.deltaY),
        modifiers: modifierBitmask(event),
      });
    },
    [mapPoint],
  );

  // Serialize keyboard IPC so Enter cannot overtake an IME commit or paste.
  const keyQueue = useRef(Promise.resolve());
  const sendKey = useCallback((input: Extract<BrowserInput, { type: "keyboard" }>) => {
    const owner = streamId.current;
    const target = remoteId.current;
    keyQueue.current = keyQueue.current.then(async () => {
      if (!owner || owner !== streamId.current || target !== remoteId.current || closed.current) return;
      await sendBrowserInput(owner, input);
    }).catch((reason) => setNotice(String(reason)));
  }, []);

  const composing = useRef(false);
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || composing.current || event.key === "Process" ||
          event.key === "Dead" || event.keyCode === 229) return;
      const shortcut = event.ctrlKey || event.metaKey;
      if (shortcut && event.key.toLowerCase() === "v") return; // Native paste owns this chord.
      const printable = event.key.length === 1 && !shortcut;
      event.preventDefault();
      if (event.key === "Enter") watchPopup(!shortcut);
      sendKey({
        type: "keyboard",
        eventType: "keyDown",
        key: event.key,
        code: event.code,
        text: printable ? event.key : event.key === "Enter" && !shortcut ? "\r" : undefined,
        windowsVirtualKeyCode: event.keyCode,
        modifiers: modifierBitmask(event),
      });
    },
    [sendKey, watchPopup],
  );

  const onKeyUp = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || composing.current || event.key === "Process" ||
          event.key === "Dead" || event.keyCode === 229 ||
          ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v")) return;
      sendKey({
        type: "keyboard",
        eventType: "keyUp",
        key: event.key,
        code: event.code,
        windowsVirtualKeyCode: event.keyCode,
        modifiers: modifierBitmask(event),
      });
    },
    [sendKey],
  );

  const commitText = useCallback((target: HTMLTextAreaElement, text: string) => {
    target.value = "";
    if (text) sendKey({ type: "keyboard", eventType: "char", text });
  }, [sendKey]);

  const onInput = useCallback(
    (event: React.FormEvent<HTMLTextAreaElement>) => {
      const native = event.nativeEvent as InputEvent;
      if (native.isComposing || composing.current) return;
      commitText(event.currentTarget, event.currentTarget.value);
    },
    [commitText],
  );

  const onCompositionEnd = useCallback(
    (event: React.CompositionEvent<HTMLTextAreaElement>) => {
      composing.current = false;
      // WebKit may deliver a final input after compositionend. Read the committed
      // value once and clear it before either event can forward it a second time.
      const target = event.currentTarget;
      if (!event.data) {
        target.value = "";
        return;
      }
      commitText(target, event.data);
    },
    [commitText],
  );

  const onPaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      event.preventDefault();
      composing.current = false;
      commitText(event.currentTarget, event.clipboardData.getData("text/plain"));
    },
    [commitText],
  );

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
    connected,
    connecting,
    screencasting,
    hasFrame,
    url,
    title,
    tabs,
    loading,
    error,
    navigationError,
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
      onCompositionStart: () => { composing.current = true; },
      onCompositionEnd,
      onPaste,
    },
  };
}
