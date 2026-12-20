import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Bot, Camera, Globe, Hand, LockKeyhole, RefreshCw,
  ScanSearch, ScanText, Settings2, Square, TerminalSquare, Video, X,
} from "lucide-react";
import { Button, cn, Input, matchesKey, NativeSelect } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { getBrowserSecurityConfig, resolveWorkspaceBrowserSession } from "../bridge/browser";
import { browserAddress, readSearchEngine, saveSearchEngine, searchEngines, type SearchEngine } from "../bridge/browserAddress";
import { nativeCommand, nativeReference, onNativeShortcut, openNativeBrowser } from "../bridge/nativeBrowser";
import { BrowserHandoff, Tool } from "./BrowserControls";
import { BrowserDevDrawer } from "./BrowserDevDrawer";
import { BrowserSettings } from "./BrowserSettings";
import { useBrowserTools } from "./useBrowserTools";
import { useBrowserReferences } from "./BrowserReferences";
import type { BrowserProps } from "./browserTypes";
import { useBrowserAutomation } from "./useBrowserAutomation";
import { useNativeViewport } from "./useNativeViewport";

export function BrowserPane(props: BrowserProps) {
  if (!isTauriRuntime()) {
    return <p className="p-4 text-caption text-content-secondary">请在 SoloLab 桌面端打开内置浏览器。</p>;
  }
  return <ChromiumPane {...props} />;
}

function ChromiumPane(props: BrowserProps) {
  const { tab, workspaceId, onNewBrowserTab } = props;
  const { nativePage: page, browserSessionId, browserUrl, id } = tab;
  const [settings, setSettings] = useState(false);
  const [denyActions, setDenyActions] = useState<string[]>([]);
  const [interactive, setInteractive] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [retryUrl, setRetryUrl] = useState<string>();
  const [engine, setEngine] = useState(readSearchEngine);
  const [pendingVisit, setPendingVisit] = useState<string>();
  const [draft, setDraft] = useState<string | null>(null);
  const address = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const automation = useBrowserAutomation(props, sessionName, !!page, setNotice);
  const url = page?.url === "about:blank" ? "" : page?.url ?? browserUrl ?? "";
  const error = failure || page?.error;
  const ready = !!page && !!url && !page.loading && !error;
  const refs = useBrowserReferences(props, {
    tabId: page?.id, url, canvas, documentId: page?.documentId, setNotice,
    ready, security: { denyActions }, snapshotInteractive: interactive,
    runReference: (command) => nativeReference(page!, command),
    async preparePick() {
      // A still frame is needed only while choosing an element. The live page
      // receives ordinary mouse, touchpad, IME and keyboard input directly.
      const { screenshot } = await nativeReference(page!, { type: "screenshot", fullPage: false });
      if (!screenshot) throw Error("未能截取页面");
      const image = new Image();
      image.src = `data:${screenshot.mimeType};base64,${screenshot.data}`;
      await image.decode();
      const target = canvas.current;
      if (!target) return;
      target.width = image.width;
      target.height = image.height;
      target.getContext("2d")?.drawImage(image, 0, 0);
    },
  }, !error && !settings);
  const tools = useBrowserTools(page, ready, refs, automation, interactive, setInteractive,
    props.onInsertIntoChat, setNotice);
  const viewport = useNativeViewport(!url || error || settings || refs.pickingReady || refs.dialog ? undefined : page?.id);

  useEffect(() => {
    let active = true;
    void getBrowserSecurityConfig().then(config => {
      if (active) setDenyActions(config.denyActions);
    }).catch(reason => { if (active) setNotice(String(reason)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!refs.picking && canvas.current) canvas.current.width = canvas.current.height = 0;
  }, [refs.picking]);

  useEffect(() => {
    let cancelled = false;
    void resolveWorkspaceBrowserSession(workspaceId).then((name) => {
      if (!cancelled) setSessionName(name);
    }).catch((reason) => { if (!cancelled) setNotice(String(reason)); });
    return () => { cancelled = true; };
  }, [workspaceId]);

  useEffect(() => {
    if (page) return;
    let cancelled = false;
    setFailure("");
    void (async () => {
      let initialUrl = null;
      try { initialUrl = retryUrl ?? (browserUrl ? browserAddress(browserUrl) : null); }
      catch (reason) { setNotice(String(reason)); }
      await openNativeBrowser(workspaceId, id, browserSessionId ?? null, initialUrl, tab.browserIsolated);
    })().catch((reason) => { if (!cancelled) setFailure(String(reason)); });
    return () => { cancelled = true; };
  }, [page, workspaceId, id, browserSessionId, browserUrl, tab.browserIsolated, attempt, retryUrl]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function command(type: "back" | "forward" | "reload" | "stop") {
    if (page) void nativeCommand(workspaceId, { type, id: page.id }).catch((reason) => setNotice(String(reason)));
  }

  const pageId = page?.id;
  useEffect(() => {
    if (!pageId || !pendingVisit) return;
    setPendingVisit(undefined);
    void nativeCommand(workspaceId, { type: "navigate", id: pageId, url: pendingVisit })
      .catch((reason) => setNotice(String(reason)));
  }, [pageId, workspaceId, pendingVisit]);

  function visit() {
    try {
      setSettings(false);
      const target = browserAddress(address.current?.value ?? "", engine);
      address.current?.blur();
      if (props.newTabOnVisit) {
        // A new chat can leave the previous chat's preview visible. Its first
        // manual visit must not replace that running document.
        onNewBrowserTab(target);
      } else if (!page && failure) {
        setRetryUrl(target);
        setPendingVisit(undefined);
        setAttempt(n => n + 1);
      } else {
        setPendingVisit(target);
      }
    } catch (reason) {
      setNotice(String(reason));
    }
  }

  useEffect(() => {
    if (!browserUrl && !page) address.current?.focus();
  }, []);
  useEffect(() => {
    const focus = () => {
      address.current?.focus();
      address.current?.select();
    };
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"]') ||
          address.current?.closest('[inert], [data-settings="true"]')) return;
      if (event.key === "Escape" && settings) {
        event.preventDefault();
        setSettings(false);
      } else if (matchesKey("address", event)) {
        setSettings(false);
        event.preventDefault();
        focus();
      } else if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey &&
          event.key.toLowerCase() === "t") {
        event.preventDefault();
        onNewBrowserTab();
      }
    };
    window.addEventListener("keydown", shortcut, true);
    const off = onNativeShortcut(({ id: target, key }) => {
      if (target !== pageId) return;
      if (key === "l") focus();
      else if (key === "t") onNewBrowserTab();
      else if (key === "w") {
        void nativeCommand(workspaceId, { type: "close", id: target })
          .catch((reason) => setNotice(String(reason)));
      } else if (key === "r") command("reload");
      else if (key === "[") command("back");
      else if (key === "]") command("forward");
    });
    return () => { off(); window.removeEventListener("keydown", shortcut, true); };
  }, [pageId, id, workspaceId, onNewBrowserTab, settings]);

  return (
    <div className="@container/browser flex min-h-0 flex-1 flex-col text-caption">
      <form className="flex shrink-0 items-center gap-0.5 border-b border-line-subtle px-2 py-2 @max-lg/browser:flex-wrap @max-lg/browser:gap-y-1"
        onSubmit={(event) => { event.preventDefault(); visit(); }}>
        <Tool label="后退" icon={ArrowLeft} disabled={!page?.back} onClick={() => command("back")} />
        <Tool label="前进" icon={ArrowRight} disabled={!page?.forward} onClick={() => command("forward")} />
        <Tool label={page?.loading ? "停止加载" : "刷新"} icon={page?.loading ? X : RefreshCw}
          disabled={!page || !url} onClick={() => command(page?.loading ? "stop" : "reload")} />
        <div className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-card border border-line-subtle bg-surface-panel px-2 focus-within:border-focus @max-lg/browser:order-first @max-lg/browser:mx-0 @max-lg/browser:w-full @max-lg/browser:flex-none">
          <label className="relative grid size-5 place-items-center rounded-control text-content-secondary has-focus-visible:outline-2 has-focus-visible:outline-focus"
            title={automation.action || `Chromium · ${props.workspaceName ?? "默认"} · 选择搜索引擎`}>
            {tab.browserIsolated ? <LockKeyhole className="size-3.5" /> : automation.action ? <Bot className="size-3.5 text-status-progress" /> : <Globe className="size-3.5" />}
            <NativeSelect variant="overlay" aria-label="选择搜索引擎" value={engine}
              onChange={(event) => {
                const next = event.target.value as SearchEngine;
                setEngine(next);
                try { saveSearchEngine(next); }
                catch { setNotice("无法保存搜索引擎设置"); }
              }}>
              {Object.keys(searchEngines).map((name) => <option key={name}>{name}</option>)}
            </NativeSelect>
          </label>
          <Input ref={address} variant="embedded" aria-label="浏览器地址栏" className="flex-1"
            value={draft ?? pendingVisit ?? url} placeholder={`在 ${engine} 中搜索或输入网址`}
            spellCheck={false} autoComplete="off" autoCapitalize="off"
            onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.target.select()}
            onBlur={() => setDraft(null)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (matchesKey("visit", event)) {
                event.preventDefault();
                visit();
              } else if (matchesKey("revert", event)) {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Enter") event.preventDefault();
            }} />
        </div>
        <div className="flex shrink-0 items-center gap-0.5 @max-lg/browser:ml-auto">
          {!tab.browserIsolated && <Tool icon={Hand} label={automation.pause ? "交还浏览器控制权" : "接管浏览器"}
            selected={!!automation.pause} disabled={!automation.state || automation.pending}
            onClick={() => void automation.control(automation.pause ? "resume" : "pause")} />}
          <Tool icon={ScanSearch} label="选取网页元素" selected={refs.picking}
            disabled={!refs.canPick || !!refs.busy} onClick={() => void refs.capture("element")} />
          <Button size="icon-sm" variant="ghost" type="button" aria-label="截图插入对话"
            title="截图插入对话（按住 Shift 截取整页）" disabled={!refs.canCapture || !!refs.busy}
            onClick={(event) => void refs.capture("screenshot", { fullPage: event.shiftKey })}>
            <Camera className="size-3.5" />
          </Button>
          <Tool icon={ScanText} label="页面快照插入对话" disabled={!refs.canCapture || !!refs.busy}
            onClick={() => void refs.capture("snapshot")} />
          <Tool icon={page?.recording ? Square : Video} label={page?.recording ? "停止录屏" : "开始录屏"}
            selected={!!page?.recording}
            disabled={(!page?.recording && (!ready || denyActions.some(a =>
              ["download", "snapshot", "read", "get"].includes(a)))) || tools.busy.some(name => name.startsWith("record"))}
            onClick={() => void tools.run({ type: page?.recording ? "recordStop" : "recordStart" })} />
          <Tool icon={TerminalSquare} label="展开调试抽屉" selected={tools.open && !settings}
            disabled={!!refs.picking}
            onClick={() => {
              tools.setOpen(settings || !tools.open);
              setSettings(false);
            }} />
          <Tool icon={Settings2} label="浏览器设置" selected={settings} disabled={!!refs.picking}
            onClick={() => setSettings(!settings)} />
        </div>
      </form>
      <BrowserHandoff automation={automation} />
      {notice && <p role="status" className="border-b border-line-subtle px-3 py-2 wrap-anywhere">{notice}</p>}
      {settings && (
        <BrowserSettings isolated={!!tab.browserIsolated} url={url} ready={ready}
          onCopy={() => void tools.copy(url, "网址")}
          onClose={() => setSettings(false)}
          onExport={() => {
            setSettings(false);
            void tools.run({ type: "exportPdf" });
          }}
          onNewTab={isolated => onNewBrowserTab("", isolated)}
          onSave={config => {
            setDenyActions(config.denyActions);
            tools.reset();
            setSettings(false);
            setNotice("已更新浏览器安全设置");
          }} />
      )}
      <div ref={viewport} data-native-viewport={pageId}
        className={cn("relative min-h-0 flex-1 overflow-hidden", settings && "hidden")}>
        {error && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4">
            <p role="alert" className="wrap-anywhere text-status-error">{error}</p>
            <Button size="sm" variant="secondary" onClick={() => failure ? setAttempt((n) => n + 1) : command("reload")}>重试</Button>
          </div>
        )}
        <canvas ref={canvas} onClick={refs.pick} aria-label="点选网页元素"
          className={cn("absolute inset-0 h-full w-full cursor-crosshair", !refs.pickingReady && "hidden")} />
        {refs.hint}
      </div>
      {tools.open && !settings && <BrowserDevDrawer key={page?.documentId} denyActions={denyActions} {...tools.drawer} />}
      {refs.dialog}
    </div>
  );
}
