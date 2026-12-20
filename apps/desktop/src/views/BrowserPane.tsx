import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, BookOpen, Camera, Download, Hand, RefreshCw,
  ScanSearch, ScanText, Settings2, Square, TerminalSquare, Video, X,
} from "lucide-react";
import { Button, cn } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { getBrowserSecurityConfig, resolveWorkspaceBrowserSession } from "../bridge/browser";
import { browserAddress, type SearchEngine } from "../bridge/browserAddress";
import { nativeCommand, nativeReference, nativeReopen, openNativeBrowser, type ZoomDirection } from "../bridge/nativeBrowser";
import { BrowserAddress } from "./BrowserAddress";
import { BrowserLibraryPanel, BrowserStart, transferring, type LibrarySection } from "./BrowserLibrary";
import { useBrowserData } from "./useBrowserData";
import { useBrowserFind } from "./BrowserFind";
import { useBrowserShortcuts } from "./useBrowserShortcuts";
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
  const [panel, setPanel] = useState<LibrarySection | "settings" | null>(null);
  const settings = panel === "settings";
  const project = props.workspaceName ?? "默认项目";
  const isolated = !!tab.browserIsolated;
  const root = useRef<HTMLDivElement>(null);
  const libraryButton = useRef<HTMLButtonElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const [denyActions, setDenyActions] = useState<string[]>([]);
  const [interactive, setInteractive] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [retryUrl, setRetryUrl] = useState<string>();
  const [pendingVisit, setPendingVisit] = useState<string>();
  const data = useBrowserData(page, setNotice);
  const transfers = data.downloads.filter(transferring).length;
  const find = useBrowserFind(page, setNotice);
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
  }, !error && !panel);
  const tools = useBrowserTools(page, ready, refs, automation, interactive, setInteractive,
    props.onInsertIntoChat, setNotice);
  const viewport = useNativeViewport(!url || error || panel || refs.pickingReady || refs.dialog ? undefined : page?.id);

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

  function visit(value = address.current?.value ?? "", engine?: SearchEngine) {
    try {
      const target = browserAddress(value, engine);
      setPanel(null);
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
  function focusAddress() {
    setPanel(null);
    address.current?.focus();
    address.current?.select();
  }

  function openSaved(target: string) {
    setPanel(null);
    if (!url && page && !error) setPendingVisit(target);
    else onNewBrowserTab(target, false, id);
  }

  function closePanel() {
    const trigger = settings ? settingsButton : panel === "downloads" ? downloadButton : libraryButton;
    setPanel(null);
    trigger.current?.focus();
  }

  function showPanel(next: NonNullable<typeof panel>) {
    if (next === panel) { closePanel(); return; }
    if (find.visible) find.close(false);
    setPanel(next);
  }

  const hasPanel = !!panel;
  useLayoutEffect(() => {
    if (!hasPanel) return;
    const target = settings ? '[aria-label="页内查找"]' : '[aria-label="浏览记录"] [aria-selected="true"]';
    const control = root.current?.querySelector<HTMLButtonElement>(target);
    if (control && !control.disabled) control.focus();
  }, [hasPanel, settings]);

  function zoom(direction: ZoomDirection) {
    if (pageId && ready) void nativeCommand(workspaceId, { type: "zoom", id: pageId, direction })
      .catch(reason => setNotice(String(reason)));
  }

  function openFind() {
    if (!ready || refs.picking) return;
    setPanel(null);
    find.open();
  }

  useBrowserShortcuts(root, pageId, key => {
    if (key === "escape") {
      if (document.activeElement === address.current) return false;
      if (panel) closePanel();
      else if (find.visible) find.close();
      else return false;
    } else if (key === "l") focusAddress();
    else if (key === "t") onNewBrowserTab("", isolated);
    else if (key === "restore") {
      if (isolated) return true;
      void nativeReopen(workspaceId).then(target => {
        if (!root.current) return;
        if (target) openSaved(target);
        else setNotice("没有可恢复的标签页");
      }).catch(reason => setNotice(String(reason)));
    } else if (key === "f") openFind();
    else if (key === "g" || key === "previous") {
      if (find.visible) find.move(key === "previous");
      else openFind();
    } else if (key === "d") void data.toggleBookmark();
    else if (key === "+" || key === "=") zoom("in");
    else if (key === "-") zoom("out");
    else if (key === "0") zoom("reset");
    else if (key === "w" && pageId) {
      void nativeCommand(workspaceId, { type: "close", id: pageId })
        .catch(reason => setNotice(String(reason)));
    } else if (key === "r") command("reload");
    else if (key === "[") command("back");
    else if (key === "]") command("forward");
    else return false;
    return true;
  });

  const source = { project, isolated, data, onOpen: openSaved, onShow: showPanel };
  const percent = page?.zoom ?? 100;
  return (
    <div ref={root} className="@container/browser flex min-h-0 flex-1 flex-col text-caption">
      <form className="flex shrink-0 flex-wrap items-center gap-0.5 gap-y-1 border-b border-line-subtle px-2 py-2"
        onSubmit={(event) => { event.preventDefault(); visit(); }}>
        <Tool label="后退" icon={ArrowLeft} disabled={!page?.back} onClick={() => command("back")} />
        <Tool label="前进" icon={ArrowRight} disabled={!page?.forward} onClick={() => command("forward")} />
        <Tool label={page?.loading ? "停止加载" : "刷新"} icon={page?.loading ? X : RefreshCw}
          disabled={!page || !url} onClick={() => command(page?.loading ? "stop" : "reload")} />
        <div className="mx-1 flex min-w-0 flex-1 flex-wrap items-center gap-0.5 @max-xl/browser:order-first @max-xl/browser:mx-0 @max-xl/browser:w-full @max-xl/browser:flex-none">
          <BrowserAddress input={address} url={pendingVisit ?? url} project={project} isolated={isolated}
            action={automation.action ?? undefined} data={data} ready={ready} suggest={!props.newTabOnVisit}
            zoom={percent} resetZoom={() => zoom("reset")} onVisit={visit} notice={setNotice} />
          {!isolated && <Tool buttonRef={libraryButton} icon={BookOpen} label="书签与历史记录"
            disabled={!page || !!refs.picking} selected={!!panel && !settings && panel !== "downloads"}
            onClick={() => panel && !settings && panel !== "downloads" ? closePanel() : showPanel("bookmarks")} />}
          <div className="relative">
            <Tool buttonRef={downloadButton} icon={Download} label="下载管理" disabled={!page || !!refs.picking}
              selected={panel === "downloads"} onClick={() => showPanel("downloads")} />
            {transfers > 0 && <span role="status" className="pointer-events-none absolute -top-0.5 right-0.5 size-1.5 rounded-pill bg-status-progress">
              <span className="sr-only">{transfers} 个未完成的下载</span>
            </span>}
          </div>
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-0.5">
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
          <Tool icon={TerminalSquare} label="展开调试抽屉" selected={tools.open && !panel}
            disabled={!!refs.picking}
            onClick={() => {
              tools.setOpen(!!panel || !tools.open);
              setPanel(null);
            }} />
          <Tool buttonRef={settingsButton} icon={Settings2} label="浏览器设置" selected={settings} disabled={!!refs.picking}
            onClick={() => showPanel("settings")} />
        </div>
      </form>
      {!panel && find.bar}
      <BrowserHandoff automation={automation} />
      {notice && <p role="status" className="border-b border-line-subtle px-3 py-2 wrap-anywhere">{notice}</p>}
      {settings && (
        <BrowserSettings isolated={isolated} url={url} ready={ready} data={data} project={project}
          zoom={percent} onZoom={zoom} onFind={openFind}
          onCopy={() => void tools.copy(url, "网址")}
          onClose={closePanel}
          onExport={() => {
            closePanel();
            void tools.run({ type: "exportPdf" });
          }}
          onNewTab={isolated => onNewBrowserTab("", isolated)}
          onSave={config => {
            setDenyActions(config.denyActions);
            tools.reset();
            closePanel();
            setNotice("已更新浏览器安全设置");
          }} />
      )}
      {panel && panel !== "settings" && <BrowserLibraryPanel {...source} section={panel} onClose={closePanel} />}
      <div ref={viewport} data-native-viewport={pageId}
        className={cn("relative min-h-0 flex-1 overflow-hidden", panel && "hidden")}>
        {!error && !url && !panel && <BrowserStart {...source} onFocus={focusAddress} />}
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
      {tools.open && !panel && <BrowserDevDrawer key={page?.documentId} denyActions={denyActions} {...tools.drawer} />}
      {refs.dialog}
    </div>
  );
}
