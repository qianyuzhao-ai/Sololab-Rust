import { useCallback, useEffect, useRef, useState } from "react";
import {
  attachBrowserStream,
  browserAddress,
  detachBrowserStream,
  getBrowserEnvStatus,
  installAgentBrowser,
  resolveWorkspaceBrowserSession,
  runBrowserCommand,
  sendBrowserInput,
  type AgentBrowserEnvStatus,
  type BrowserCommand,
  type BrowserStreamEvent,
  type BrowserTabInfo,
  type FrameMetadata,
} from "../bridge/browser";
import { isTauriRuntime } from "../bridge/tauriBridge";

export interface BrowserProps {
  id: number;
  active: boolean;
  initialUrl: string;
  workspaceId: string | null;
  workspaceName: string | null;
  onTitle: (id: number, title: string) => void;
}

export interface BrowserHistoryEntry {
  url: string;
  title: string;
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
  { id, active, initialUrl, workspaceId, onTitle }: BrowserProps,
  covered: boolean,
) {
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
  const [history, setHistory] = useState<BrowserHistoryEntry[]>([]);
  const [zoom, setZoom] = useState(100);
  const [activeAgentAction, setActiveAgentAction] = useState<string | null>(null);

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
  }, [refreshEnv]);

  // Resolve workspace-shared session name (or isolated per-tab session).
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (isolated) {
      setSessionName(`sololab-iso-${id}`);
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
  }, [id, isolated, workspaceId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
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
    if (!consumedInitialUrlRef.current && initialUrl.trim()) {
      consumedInitialUrlRef.current = true;
      try {
        normalizedInitial = browserAddress(initialUrl);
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
              if (info.tabs) setTabs(info.tabs);
            })
            .catch(() => {});
          break;
        case "status":
          setConnected(event.connected);
          setScreencasting(event.screencasting);
          break;
        case "command":
          setActiveAgentAction(event.action);
          break;
        case "result":
          setActiveAgentAction(null);
          if (["open", "navigate", "goto", "back", "forward", "reload", "tab"].includes(event.action)) {
            void runBrowserCommand(sessionName, { type: "getInfo" })
              .then((info) => {
                if (cancelled) return;
                if (info.url !== null) setUrl(info.url);
                if (info.title !== null) setTitle(info.title);
                if (info.tabs) setTabs(info.tabs);
              })
              .catch(() => {});
          }
          break;
        case "error":
          setNotice(event.message);
          break;
        case "disconnected":
          setConnected(false);
          setScreencasting(false);
          setActiveAgentAction(null);
          break;
        case "console":
          break;
      }
    };

    attachBrowserStream(id, sessionName, normalizedInitial, initialViewport, handleEvent)
      .then((res) => {
        if (cancelled) return;
        setConnected(true);
        setConnecting(false);
        if (res.url) setUrl(res.url);
        if (res.title) setTitle(res.title);
        setTabs(res.tabs);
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
  }, [attachGeneration, drawFrame, envReady, id, initialUrl, sessionName]);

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
      if (width < 240 || height < 200) return;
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

  // Sync tab title and per-pane history when URL/title changes.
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
    onTitle(id, label);
    setHistory((items) =>
      [{ url, title: label }, ...items.filter((entry) => entry.url !== url)].slice(0, 80),
    );
  }, [id, onTitle, title, url]);

  const exec = useCallback(
    async (command: BrowserCommand) => {
      if (!sessionName) return null;
      try {
        const res = await runBrowserCommand(sessionName, command);
        if (res.url !== null) setUrl(res.url);
        if (res.title !== null) setTitle(res.title);
        if (res.tabs !== null) setTabs(res.tabs);
        if (res.notice) setNotice(res.notice);
        return res;
      } catch (reason) {
        setNotice(String(reason));
        return null;
      }
    },
    [sessionName],
  );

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
        if (res.tabs) setTabs(res.tabs);
        if (!connected) setAttachGeneration((n) => n + 1);
      } catch (reason) {
        setError(String(reason));
      } finally {
        setLoading(false);
      }
    },
    [connected, sessionName],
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

  const changeZoom = useCallback(
    (value: number) => {
      const clamped = Math.max(50, Math.min(200, value));
      setZoom(clamped);
      void exec({ type: "zoom", factor: clamped / 100 });
    },
    [exec],
  );

  const mapPoint = useCallback((clientX: number, clientY: number) => {
    const el = canvas.current;
    const meta = frameMetaRef.current;
    if (!el || !meta || meta.deviceWidth <= 0 || meta.deviceHeight <= 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(meta.deviceWidth, ((clientX - rect.left) / rect.width) * meta.deviceWidth));
    const y = Math.max(0, Math.min(meta.deviceHeight, ((clientY - rect.top) / rect.height) * meta.deviceHeight));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }, []);

  const focusViewport = useCallback(() => {
    imeInput.current?.focus({ preventScroll: true });
  }, []);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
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

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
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

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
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
      // Let Paste fire native onPaste so clipboard text is sent cleanly.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") {
        return;
      }
      // Printable single character without Cmd/Ctrl/Alt -> let onInput send `char` cleanly
      // (supports dead keys, shifted symbols, and macOS option characters).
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
    history,
    zoom,
    activeAgentAction,
    setDraft,
    setNotice,
    navigate,
    exec,
    reconnect,
    changeZoom,
    closeSession,
    handlers: {
      onPointerDown,
      onPointerUp,
      onPointerMove,
      onWheel,
      onKeyDown,
      onKeyUp,
      onInput,
      onCompositionEnd,
      onPaste,
    },
  };
}
