import { matchesKey } from "@sololab/ui";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookMarkedIcon,
  BotIcon,
  CameraIcon,
  CopyIcon,
  DownloadIcon,
  FileDownIcon,
  GlobeIcon,
  HistoryIcon,
  LayersIcon,
  Loader2Icon,
  MinusIcon,
  MoreHorizontalIcon,
  PanelBottomCloseIcon,
  PanelBottomOpenIcon,
  PlusIcon,
  PowerOffIcon,
  RefreshCwIcon,
  ScanTextIcon,
  SearchIcon,
  ShieldIcon,
  SquareIcon,
  StarIcon,
  VideoIcon,
  WifiOffIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { Button, cn } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { BrowserDevDrawer, type DevDrawerTab } from "./BrowserDevDrawer";
import { useBrowser, type BrowserProps } from "./useBrowser";

interface Bookmark {
  url: string;
  title: string;
}
const key = "sololab-browser-bookmarks";

function readBookmarks(): Bookmark[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return list.filter(
      (entry: Bookmark) => typeof entry?.title === "string" && /^https?:\/\//i.test(entry.url),
    );
  } catch {
    return [];
  }
}

function Tool({
  icon: Icon,
  label,
  onClick,
  disabled,
  selected,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Button
      aria-label={label}
      title={label}
      type="button"
      size="icon-sm"
      variant="ghost"
      className={cn(
        "size-7 shrink-0 rounded-md text-oreo-secondary hover:bg-oreo-hover",
        selected && "bg-oreo-subtle text-foreground",
      )}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-3.5" strokeWidth={1.8} />
    </Button>
  );
}

function tabDisplayTitle(tab: { label: string | null; title: string; url: string; id: string }) {
  if (tab.label) return tab.label;
  if (tab.title.trim()) return tab.title.trim();
  if (/^https?:\/\//i.test(tab.url)) {
    try {
      return new URL(tab.url).hostname;
    } catch {
      return tab.url;
    }
  }
  return tab.url && tab.url !== "about:blank" ? tab.url : "新标签页";
}

export function BrowserPane(props: BrowserProps) {
  const [menu, setMenu] = useState(false);
  const [list, setList] = useState<"bookmarks" | "history">("bookmarks");
  const [bookmarks, setBookmarks] = useState(readBookmarks);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DevDrawerTab>("activity");
  const [secDomains, setSecDomains] = useState("");
  const [secBoundaries, setSecBoundaries] = useState(false);
  const [secMaxOutput, setSecMaxOutput] = useState("");
  const [secDenyActions, setSecDenyActions] = useState<string[]>([]);
  const address = useRef<HTMLInputElement>(null);
  const browser = useBrowser(props, menu);

  useEffect(() => {
    setSecDomains(browser.security.allowedDomains.join(", "));
    setSecBoundaries(browser.security.contentBoundaries);
    setSecMaxOutput(browser.security.maxOutput ? String(browser.security.maxOutput) : "");
    setSecDenyActions(browser.security.denyActions);
  }, [browser.security]);
  const { url, title, connected, connecting, env, envLoading, envReady, zoom, changeZoom } = browser;
  const displayUrl = url === "about:blank" ? "" : url;
  const saved = !!displayUrl && bookmarks.some((item) => item.url === displayUrl);
  const entries = list === "bookmarks" ? bookmarks : browser.history;
  const ready = !!displayUrl && connected && !browser.error;
  const issueCount =
    browser.pageErrors.length +
    browser.consoleLogs.filter((l) => l.level === "error" || l.level === "warning").length;

  useEffect(() => {
    if (!props.active) return;
    setBookmarks(readBookmarks());
    if (envReady && !displayUrl && !connecting) address.current?.focus();
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (matchesKey("address", event)) {
        event.preventDefault();
        address.current?.select();
      } else if (matchesKey("find", event) && connected) {
        if (event.target instanceof Element && event.target.closest("[data-message-search-scope]")) return;
        event.preventDefault();
        setMenu(false);
        setFinding(true);
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [props.active, envReady, displayUrl, connecting, connected]);

  function bookmark(entry: Bookmark) {
    const items = readBookmarks();
    const next = items.some((item) => item.url === entry.url)
      ? items.filter((item) => item.url !== entry.url)
      : [{ url: entry.url, title: entry.title || entry.url }, ...items];
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setBookmarks(next);
    } catch {
      browser.setNotice("无法保存书签");
    }
  }

  function visit(value: string) {
    setMenu(false);
    setFinding(false);
    void browser.navigate(value);
    address.current?.blur();
  }

  function find(backwards: boolean) {
    if (query) void browser.exec({ type: "find", text: query, backwards });
  }

  if (!isTauriRuntime()) {
    return <p className="p-4 text-xs text-oreo-secondary">请在 Sololab 桌面端打开内置浏览器。</p>;
  }

  const sessionScopeLabel = browser.isolated
    ? "独立会话"
    : props.workspaceName
      ? `共享 · ${props.workspaceName}`
      : "共享 · 默认";

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      {/* Navigation toolbar */}
      <form
        className="flex shrink-0 items-center gap-0.5 border-b border-oreo-border-subtle px-2 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          visit(address.current?.value ?? "");
        }}
      >
        <Tool
          icon={ArrowLeftIcon}
          label="后退"
          disabled={!connected}
          onClick={() => {
            setMenu(false);
            void browser.exec({ type: "back" });
          }}
        />
        <Tool
          icon={ArrowRightIcon}
          label="前进"
          disabled={!connected}
          onClick={() => {
            setMenu(false);
            void browser.exec({ type: "forward" });
          }}
        />
        <Tool
          icon={RefreshCwIcon}
          label={browser.error || !connected ? "重新连接" : "刷新"}
          disabled={!envReady || connecting}
          onClick={() => {
            setMenu(false);
            if (browser.error || !connected) browser.reconnect();
            else void browser.exec({ type: "reload" });
          }}
        />
        <div className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-oreo-border-subtle bg-oreo-elevated pl-2 focus-within:border-oreo-border-focus">
          <GlobeIcon
            className={cn(
              "size-3.5 shrink-0 text-oreo-tertiary",
              (browser.loading || connecting) && !browser.error && "animate-pulse",
            )}
          />
          <input
            ref={address}
            aria-label="浏览器地址栏"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-oreo-tertiary"
            placeholder="搜索或输入网址"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            disabled={!envReady}
            value={browser.draft ?? displayUrl}
            onFocus={(event) => event.target.select()}
            onBlur={() => browser.setDraft(null)}
            onChange={(event) => browser.setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (matchesKey("visit", event)) {
                event.preventDefault();
                visit(event.currentTarget.value);
              } else if (matchesKey("revert", event)) {
                event.preventDefault();
                browser.setDraft(null);
                event.currentTarget.blur();
              } else if (event.key === "Enter") event.preventDefault();
            }}
          />
          <Tool
            icon={StarIcon}
            label={saved ? "移除书签" : "添加书签"}
            selected={saved}
            disabled={!ready}
            onClick={() => bookmark({ url: displayUrl, title })}
          />
        </div>
        <Tool
          icon={menu ? XIcon : MoreHorizontalIcon}
          label={menu ? "返回网页" : "浏览器菜单"}
          selected={menu}
          disabled={!envReady}
          onClick={() => {
            setMenu(!menu);
            setFinding(false);
          }}
        />
      </form>

      {/* Chrome tab strip & agent-browser session status */}
      {envReady && !menu && (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle bg-oreo-base px-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {browser.tabs.map((tab) => (
              <div
                key={tab.id}
                className={cn(
                  "inline-flex h-6 max-w-36 shrink-0 items-center rounded border pr-0.5 text-[11px] transition-colors",
                  tab.active
                    ? "border-oreo-border-subtle bg-oreo-elevated text-foreground"
                    : "border-transparent text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  title={tab.url || tab.id}
                  className="min-w-0 truncate px-2 py-0.5 text-left"
                  onClick={() => void browser.exec({ type: "switchTab", target: tab.id })}
                >
                  {tabDisplayTitle(tab)}
                </button>
                {browser.tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`关闭标签页 ${tabDisplayTitle(tab)}`}
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
                    onClick={() => void browser.exec({ type: "closeTab", target: tab.id })}
                  >
                    <XIcon className="size-2.5" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              aria-label="新建浏览器标签页"
              title="新建浏览器标签页"
              disabled={!connected}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
              onClick={() => void browser.exec({ type: "newTab" })}
            >
              <PlusIcon className="size-3" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {browser.activeAgentAction ? (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-oreo-elevated px-2 py-0.5 font-mono text-[10.5px] text-foreground"
                title={`Agent 正在执行 ${browser.activeAgentAction}（点击查看操作流）`}
                onClick={() => {
                  setDrawerTab("activity");
                  setDrawerOpen(true);
                }}
              >
                <BotIcon className="size-3 animate-pulse text-status-info" />
                {browser.activeAgentAction}
              </button>
            ) : (
              <button
                type="button"
                title={`AGENT_BROWSER_SESSION=${browser.sessionName}（点击复制）`}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[11px] text-oreo-secondary transition-colors hover:bg-oreo-hover hover:text-foreground"
                onClick={async () => {
                  if (!browser.sessionName) return;
                  try {
                    await navigator.clipboard.writeText(browser.sessionName);
                    browser.setNotice(`已复制会话名：${browser.sessionName}`);
                  } catch {
                    browser.setNotice(browser.sessionName);
                  }
                }}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    connected
                      ? "bg-status-success"
                      : connecting
                        ? "animate-pulse bg-status-warning"
                        : "bg-oreo-tertiary",
                  )}
                />
                <span className="max-w-24 truncate">{sessionScopeLabel}</span>
              </button>
            )}

            <button
              type="button"
              aria-label="截图插入对话"
              title="截图插入对话（按住 Shift 截取整页）"
              disabled={!connected || browser.capturingScreenshot}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
              onClick={(event) => void browser.captureScreenshotToChat(event.shiftKey)}
            >
              {browser.capturingScreenshot ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <CameraIcon className="size-3.5" strokeWidth={1.8} />
              )}
            </button>

            <button
              type="button"
              aria-label="页面快照插入对话"
              title="抓取页面快照 (@ref) 插入对话"
              disabled={!connected || browser.snapshotLoading}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
              onClick={() => void browser.sendSnapshotToChat()}
            >
              <ScanTextIcon className="size-3.5" strokeWidth={1.8} />
            </button>

            <button
              type="button"
              aria-label={browser.recording.active ? "停止录屏" : "开始录屏"}
              title={
                browser.recording.active
                  ? "停止录屏并保存"
                  : env?.ffmpegAvailable === false
                    ? "开始录屏（需先安装 ffmpeg）"
                    : "开始录制浏览器视频 (.webm)"
              }
              disabled={!connected || browser.recordingBusy}
              className={cn(
                "inline-flex size-6 cursor-pointer items-center justify-center rounded transition-colors disabled:opacity-40",
                browser.recording.active
                  ? "bg-status-error/15 text-status-error hover:bg-status-error/25"
                  : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
              )}
              onClick={() => void browser.toggleRecording()}
            >
              {browser.recording.active ? (
                <SquareIcon className="size-3 fill-current" />
              ) : (
                <VideoIcon className="size-3.5" strokeWidth={1.8} />
              )}
            </button>

            <button
              type="button"
              aria-label={drawerOpen ? "收起调试抽屉" : "展开调试抽屉"}
              title={drawerOpen ? "收起调试抽屉" : "展开操作流 / 控制台 / 快照 / 诊断"}
              disabled={!connected}
              className={cn(
                "relative inline-flex size-6 cursor-pointer items-center justify-center rounded transition-colors disabled:opacity-40",
                drawerOpen
                  ? "bg-oreo-elevated text-foreground"
                  : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
              )}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? (
                <PanelBottomCloseIcon className="size-3.5" strokeWidth={1.8} />
              ) : (
                <PanelBottomOpenIcon className="size-3.5" strokeWidth={1.8} />
              )}
              {!drawerOpen && issueCount > 0 && (
                <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-status-error" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Find bar */}
      {finding && (
        <form
          className="flex items-center gap-1 border-b border-oreo-border-subtle px-3 py-1"
          onSubmit={(event) => {
            event.preventDefault();
            find(false);
          }}
        >
          <SearchIcon className="size-3.5 text-oreo-secondary" />
          <input
            autoFocus
            aria-label="在页面中查找"
            placeholder="在页面中查找"
            className="min-w-0 flex-1 bg-transparent outline-none"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (matchesKey("closeFind", event)) {
                event.preventDefault();
                setFinding(false);
              } else if (matchesKey("previous", event) || matchesKey("next", event)) {
                event.preventDefault();
                find(matchesKey("previous", event));
              } else if (event.key === "Enter") event.preventDefault();
            }}
          />
          <Tool icon={ArrowUpIcon} label="上一个匹配项" onClick={() => find(true)} />
          <Tool icon={ArrowDownIcon} label="下一个匹配项" onClick={() => find(false)} />
          <Tool icon={XIcon} label="关闭查找" onClick={() => setFinding(false)} />
        </form>
      )}

      {browser.notice && (
        <div role="status" className="border-b border-oreo-border-subtle px-3 py-1.5 text-oreo-secondary">
          {browser.notice}
        </div>
      )}

      {/* Main content area */}
      {envLoading ? (
        <div className="m-auto flex flex-col items-center gap-2.5 p-6 text-center text-oreo-secondary">
          <Loader2Icon className="size-4 animate-spin" />
          <span>正在检测 agent-browser 运行环境…</span>
        </div>
      ) : !envReady ? (
        <div className="m-auto w-full max-w-sm space-y-4 p-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <GlobeIcon className="size-4 text-oreo-secondary" />
              <span>启用 agent-browser</span>
            </div>
            <p className="leading-5 text-oreo-secondary">
              {!env?.installed
                ? "右侧栏浏览器由 agent-browser 驱动，可与当前工作区的 Agent 共享同一浏览器会话并实时同步画面。"
                : "已检测到 agent-browser，但尚未检测到可用的 Chrome 浏览器，请先下载内置 Chrome for Testing。"}
            </p>
            {env?.installed && (
              <p className="font-mono text-[11px] text-oreo-tertiary">
                {env.version ?? "agent-browser"} ·{" "}
                {env.installSource === "isolated" ? "Sololab 隔离目录" : "系统全局"}
              </p>
            )}
          </div>

          {browser.error && (
            <div className="rounded-lg border border-status-error/30 bg-status-error/5 px-3 py-2 text-[11.5px] leading-relaxed text-status-error">
              {browser.error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={browser.installing}
              onClick={() => void browser.install(true)}
            >
              {browser.installing ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <DownloadIcon className="size-3.5" />
              )}
              {browser.installing
                ? "正在安装（首次需下载 Chrome）…"
                : !env?.installed
                  ? "一键安装到隔离目录"
                  : "下载 Chrome 浏览器"}
            </Button>
            {env?.installed && !env.chromeReady && (
              <Button
                size="sm"
                variant="outline"
                disabled={browser.installing}
                onClick={() => browser.setBypassChromeCheck(true)}
              >
                直接尝试启动
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={browser.installing}
              onClick={() => void browser.refreshEnv()}
            >
              重新检测
            </Button>
          </div>
          <p className="text-[11px] leading-5 text-oreo-tertiary">
            将安装到 Sololab 隔离的 <code className="font-mono">adapters/</code> 目录，不会污染全局 npm；若你已通过 Homebrew 或 npm 全局安装，点击“重新检测”即可直接复用。
          </p>
        </div>
      ) : menu ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-xl px-4 py-4">
            <div className="mb-4 flex items-center gap-1 border-b border-oreo-border-subtle pb-3">
              <Tool
                icon={MinusIcon}
                label="缩小网页"
                disabled={!connected || zoom <= 50}
                onClick={() => changeZoom(zoom - 10)}
              />
              <button
                type="button"
                className="w-12 cursor-pointer font-mono"
                title="恢复默认缩放"
                disabled={!connected}
                onClick={() => changeZoom(100)}
              >
                {zoom}%
              </button>
              <Tool
                icon={PlusIcon}
                label="放大网页"
                disabled={!connected || zoom >= 200}
                onClick={() => changeZoom(zoom + 10)}
              />
              <div className="flex-1" />
              <Tool
                icon={SearchIcon}
                label="页内查找"
                disabled={!connected}
                onClick={() => {
                  setMenu(false);
                  setFinding(true);
                }}
              />
              <Tool
                icon={CopyIcon}
                label="复制网址"
                disabled={!ready}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(displayUrl);
                    browser.setNotice("网址已复制");
                  } catch {
                    browser.setNotice("无法复制网址");
                  }
                }}
              />
              <Tool
                icon={FileDownIcon}
                label="导出为 PDF"
                disabled={!ready}
                onClick={() => {
                  setMenu(false);
                  void browser.exec({ type: "exportPdf" });
                }}
              />
              <Tool
                icon={PowerOffIcon}
                label="停止当前浏览器会话"
                disabled={!connected}
                onClick={() => {
                  setMenu(false);
                  void browser.closeSession();
                }}
              />
            </div>

            {/* Session mode switch */}
            <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-oreo-border-subtle bg-oreo-elevated px-3 py-2.5">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <LayersIcon className="size-3.5 text-oreo-secondary" />
                  <span>{browser.isolated ? "独立隔离会话" : "工作区共享会话"}</span>
                </div>
                <div className="truncate font-mono text-[11px] text-oreo-tertiary">
                  AGENT_BROWSER_SESSION={browser.sessionName}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  browser.setIsolated((v) => !v);
                  setMenu(false);
                }}
              >
                {browser.isolated ? "切回工作区共享" : "新建独立会话"}
              </Button>
            </div>

            {/* Security guardrails */}
            <div className="mb-4 space-y-2.5 rounded-lg border border-oreo-border-subtle bg-oreo-elevated px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <ShieldIcon className="size-3.5 text-oreo-secondary" />
                  <span>安全护栏（同步作用于右侧栏与 Agent）</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-oreo-secondary">
                  域名白名单（留空不限制，逗号分隔，如 localhost, *.example.com）
                </label>
                <input
                  type="text"
                  placeholder="localhost, 127.0.0.1, *.example.com"
                  className="h-7 w-full rounded-md border border-oreo-border-subtle bg-oreo-base px-2 font-mono text-[11px] outline-none placeholder:text-oreo-tertiary focus:border-oreo-border-focus"
                  value={secDomains}
                  onChange={(e) => setSecDomains(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-oreo-secondary select-none">
                  <input
                    type="checkbox"
                    className="accent-foreground"
                    checked={secBoundaries}
                    onChange={(e) => setSecBoundaries(e.target.checked)}
                  />
                  <span>防注入内容边界标记</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-oreo-secondary">
                  <span>输出字符上限</span>
                  <input
                    type="number"
                    min={1000}
                    step={5000}
                    placeholder="50000"
                    className="h-6 w-20 rounded border border-oreo-border-subtle bg-oreo-base px-1.5 font-mono text-[11px] outline-none"
                    value={secMaxOutput}
                    onChange={(e) => setSecMaxOutput(e.target.value)}
                  />
                </label>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-oreo-secondary">禁止危险操作类别</span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["eval", "脚本执行 (eval)"],
                      ["download", "文件下载"],
                      ["upload", "文件上传"],
                      ["network", "网络篡改"],
                      ["state", "状态写入"],
                    ] as const
                  ).map(([cat, label]) => {
                    const active = secDenyActions.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={active}
                        className={cn(
                          "cursor-pointer rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                          active
                            ? "border-status-warning/50 bg-status-warning/10 font-medium text-status-warning"
                            : "border-oreo-border-subtle bg-oreo-base text-oreo-secondary hover:text-foreground",
                        )}
                        onClick={() =>
                          setSecDenyActions((prev) =>
                            prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
                          )
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={browser.securitySaving}
                  onClick={() => {
                    const parsedMax = Number.parseInt(secMaxOutput, 10);
                    void browser.saveSecurity(
                      {
                        allowedDomains: secDomains
                          .split(/[,\n]+/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                        contentBoundaries: secBoundaries,
                        maxOutput: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : null,
                        denyActions: secDenyActions,
                      },
                      false,
                    );
                  }}
                >
                  保存策略
                </Button>
                <Button
                  size="sm"
                  disabled={browser.securitySaving || !connected}
                  onClick={() => {
                    const parsedMax = Number.parseInt(secMaxOutput, 10);
                    void browser.saveSecurity(
                      {
                        allowedDomains: secDomains
                          .split(/[,\n]+/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                        contentBoundaries: secBoundaries,
                        maxOutput: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : null,
                        denyActions: secDenyActions,
                      },
                      true,
                    );
                    setMenu(false);
                  }}
                >
                  保存并重启当前会话
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {(["bookmarks", "history"] as const).map((kind) => {
                const Icon = kind === "bookmarks" ? BookMarkedIcon : HistoryIcon;
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={list === kind}
                    className={cn(
                      "flex cursor-pointer items-center gap-1.5 py-1 font-medium",
                      list !== kind && "text-oreo-tertiary",
                    )}
                    onClick={() => setList(kind)}
                  >
                    <Icon className="size-3.5" />
                    {kind === "bookmarks" ? "书签" : "本页历史"}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-col gap-1">
              {entries.map((entry) => (
                <div
                  key={entry.url}
                  className="flex min-w-0 items-center gap-2 rounded-lg px-2 hover:bg-oreo-hover"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer py-2 text-left"
                    title={entry.url}
                    onClick={() => visit(entry.url)}
                  >
                    <div className="truncate font-medium">{entry.title || entry.url}</div>
                    <div className="mt-1 truncate text-[11px] text-oreo-tertiary">{entry.url}</div>
                  </button>
                  {list === "bookmarks" && (
                    <Tool icon={XIcon} label="删除书签" onClick={() => bookmark(entry)} />
                  )}
                </div>
              ))}
              {!entries.length && (
                <p className="py-2 leading-5 text-oreo-tertiary">
                  {list === "bookmarks"
                    ? "点击地址栏的星标，将常用网页保存到这里。"
                    : "这个标签页还没有浏览记录。"}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : browser.error ? (
        <div className="m-auto max-w-sm space-y-3 p-6 text-center">
          <p className="leading-relaxed text-oreo-secondary">{browser.error}</p>
          <div className="flex justify-center gap-2">
            <Button size="sm" variant="outline" onClick={browser.reconnect}>
              重试连接
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void browser.refreshEnv()}>
              检查环境
            </Button>
          </div>
        </div>
      ) : (
        <div
          ref={browser.viewportHost}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-oreo-subtle/30"
        >
          {/* Hidden textarea captures keyboard shortcuts, CJK IME composition, and paste */}
          <textarea
            ref={browser.imeInput}
            aria-label="浏览器键盘输入"
            tabIndex={-1}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="pointer-events-none absolute top-0 left-0 size-px opacity-0"
            onKeyDown={browser.handlers.onKeyDown}
            onKeyUp={browser.handlers.onKeyUp}
            onInput={browser.handlers.onInput}
            onCompositionEnd={browser.handlers.onCompositionEnd}
            onPaste={browser.handlers.onPaste}
          />
          <canvas
            ref={browser.canvas}
            className={cn(
              "block max-h-full max-w-full select-none object-contain",
              !browser.hasFrame && "opacity-0",
            )}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={browser.handlers.onPointerDown}
            onPointerUp={browser.handlers.onPointerUp}
            onPointerMove={browser.handlers.onPointerMove}
            onWheel={browser.handlers.onWheel}
          />

          {!connected && !connecting ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-oreo-base/85 p-6 text-center">
              <WifiOffIcon className="size-4 text-oreo-tertiary" />
              <p className="text-oreo-secondary">浏览器会话已停止或连接已断开</p>
              <Button size="sm" variant="outline" onClick={browser.reconnect}>
                重新连接会话
              </Button>
            </div>
          ) : !browser.hasFrame ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-oreo-secondary">
              <Loader2Icon className="size-4 animate-spin" />
              <span>{connecting ? "正在启动 agent-browser 会话…" : "等待浏览器首帧画面…"}</span>
            </div>
          ) : null}
        </div>
      )}

      {envReady && !menu && !browser.error && drawerOpen && (
        <BrowserDevDrawer
          tab={drawerTab}
          onSelectTab={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          connected={connected}
          activities={browser.activities}
          consoleLogs={browser.consoleLogs}
          pageErrors={browser.pageErrors}
          snapshotText={browser.snapshotText}
          snapshotInteractive={browser.snapshotInteractive}
          snapshotLoading={browser.snapshotLoading}
          a11yReport={browser.a11yReport}
          vitalsReport={browser.vitalsReport}
          auditLoading={browser.auditLoading}
          networkRequests={browser.networkRequests}
          networkRoutes={browser.networkRoutes}
          networkLoading={browser.networkLoading}
          harRecording={browser.harRecording}
          diffBaselineReady={browser.diffBaselineReady}
          diffSnapshot={browser.diffSnapshot}
          diffScreenshot={browser.diffScreenshot}
          diffLoading={browser.diffLoading}
          onToggleSnapshotInteractive={browser.setSnapshotInteractive}
          onRefreshSnapshot={browser.captureSnapshot}
          onHighlightRef={browser.highlightRef}
          onCopyText={(text, label) => {
            void navigator.clipboard
              .writeText(text)
              .then(() => browser.setNotice(label))
              .catch(() => browser.setNotice("复制失败"));
          }}
          onRefreshErrors={browser.refreshPageErrors}
          onClearLogs={browser.clearLogs}
          onClearActivities={browser.clearActivities}
          onSendSnapshotToChat={browser.sendSnapshotToChat}
          onSendErrorsToChat={browser.sendErrorsToChat}
          onRunA11y={browser.runA11yAudit}
          onRunVitals={browser.runVitalsCheck}
          onSendDiagnosticsToChat={browser.sendDiagnosticsToChat}
          onRefreshNetwork={browser.refreshNetworkRequests}
          onClearNetwork={browser.clearNetworkRequests}
          onAddNetworkRoute={browser.addNetworkRoute}
          onRemoveNetworkRoute={browser.removeNetworkRoute}
          onToggleHar={browser.toggleHarRecording}
          onSendNetworkToChat={browser.sendNetworkToChat}
          onCaptureDiffBaseline={browser.captureDiffBaseline}
          onRunDiffSnapshot={browser.runDiffSnapshot}
          onRunDiffScreenshot={browser.runDiffScreenshot}
          onSendDiffToChat={browser.sendDiffToChat}
        />
      )}
    </div>
  );
}
