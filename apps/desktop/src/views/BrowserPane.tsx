import { readSearchEngine, saveSearchEngine, searchEngines, type SearchEngine } from "../bridge/browserAddress";
import { verificationPage } from "./browserSync";
import { matchesKey } from "@sololab/ui";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
  CameraIcon,
  HandIcon,
  ScanSearchIcon,
  CopyIcon,
  DownloadIcon,
  FileDownIcon,
  GlobeIcon,
  LayersIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PanelBottomCloseIcon,
  PanelBottomOpenIcon,
  PowerOffIcon,
  RefreshCwIcon,
  ScanTextIcon,
  ShieldIcon,
  SquareIcon,
  VideoIcon,
  WifiOffIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { Button, Chip, cn, Input, NativeSelect, Switch, Textarea } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { BrowserDevDrawer, type DevDrawerTab } from "./BrowserDevDrawer";
import { useBrowserAutomation } from "./useBrowserAutomation";
import { useBrowserReferences } from "./BrowserReferences";
import { useBrowser, type BrowserProps } from "./useBrowser";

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
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-3.5" strokeWidth={1.8} />
    </Button>
  );
}

export function BrowserPane(props: BrowserProps) {
  const [privateSession, setPrivateSession] = useState<string | null>(null);
  return (
    <BrowserSession
      key={privateSession ?? "shared"}
      {...props}
      privateSession={privateSession}
      onChangeSession={setPrivateSession}
    />
  );
}

function BrowserSession(props: BrowserProps & {
  privateSession: string | null;
  onChangeSession: (session: string | null) => void;
}) {
  const [engine, setEngine] = useState(readSearchEngine);
  const [menu, setMenu] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DevDrawerTab>("activity");
  const [secDomains, setSecDomains] = useState("");
  const [secBoundaries, setSecBoundaries] = useState(false);
  const [secMaxOutput, setSecMaxOutput] = useState("");
  const [secDenyActions, setSecDenyActions] = useState<string[]>([]);
  const address = useRef<HTMLInputElement>(null);
  const browser = useBrowser(props, menu, props.privateSession);

  useEffect(() => {
    setSecDomains(browser.security.allowedDomains.join(", "));
    setSecBoundaries(browser.security.contentBoundaries);
    setSecMaxOutput(browser.security.maxOutput ? String(browser.security.maxOutput) : "");
    setSecDenyActions(browser.security.denyActions);
  }, [browser.security]);
  const { url, connected, connecting, env, envLoading, envReady } = browser;
  const automation = useBrowserAutomation(props, props.privateSession ? "" : browser.sessionName, connected, browser.setNotice);
  const refs = useBrowserReferences(props, browser, props.active && !menu && !browser.error);
  const activeAction = automation.action ?? browser.activeAgentAction;
  const displayUrl = browser.navigationError?.url ?? (url === "about:blank" ? "" : url);
  const ready = !!displayUrl && connected && !browser.error;
  const issueCount =
    browser.pageErrors.length +
    browser.consoleLogs.filter((l) => l.level === "error" || l.level === "warning").length;

  useEffect(() => {
    if (!props.active) return;
    if (envReady && !displayUrl && !connecting) address.current?.focus();
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (matchesKey("address", event)) {
        event.preventDefault();
        address.current?.focus();
        address.current?.select();
      } else if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "t"
      ) {
        event.preventDefault();
        props.onNewBrowserTab();
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [props.active, props.onNewBrowserTab, envReady, displayUrl, connecting]);

  function visit(value: string) {
    setMenu(false);
    void browser.navigate(value);
    address.current?.blur();
  }

  if (!isTauriRuntime()) {
    return <p className="p-4 text-caption text-content-secondary">请在 SoloLab 桌面端打开内置浏览器。</p>;
  }

  const sessionScopeLabel = props.privateSession
    ? "独立隔离会话"
    : props.workspaceName
      ? `工作区共享 · ${props.workspaceName}`
      : "工作区共享 · 默认";

  const statusTooltip = activeAction
    ? `Agent 正在执行 ${activeAction}（点击查看操作流）`
    : `${sessionScopeLabel}${browser.sessionName ? `\nAGENT_BROWSER_SESSION=${browser.sessionName}（点击复制）` : ""}`;

  return (
    <div className="@container/browser flex min-h-0 flex-1 flex-col text-caption">
      {/* Unified navigation, address bar, status globe & quick tools */}
      <form
        className={cn(
          "flex shrink-0 items-center gap-0.5 border-b border-line-subtle px-2 py-2",
          envReady && "@max-md/browser:flex-wrap @max-md/browser:gap-y-1",
        )}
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
            else if (browser.navigationError) visit(browser.navigationError.url);
            else void browser.exec({ type: "reload" });
          }}
        />

        <div
          className={cn(
            "mx-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-card border border-line-subtle bg-surface-panel px-1.5 focus-within:border-focus",
            envReady && "@max-md/browser:order-first @max-md/browser:mx-0 @max-md/browser:w-full @max-md/browser:flex-none",
          )}
        >
          <Button
            size="icon-xs"
            variant="ghost"
            type="button"
            title={statusTooltip}
            aria-label={activeAction ? `Agent 正在执行 ${activeAction}` : sessionScopeLabel}
            onClick={async () => {
              if (activeAction) {
                setMenu(false);
                setDrawerTab("activity");
                setDrawerOpen(true);
                return;
              }
              if (!browser.sessionName) return;
              try {
                await navigator.clipboard.writeText(browser.sessionName);
                browser.setNotice(`已复制会话名：${browser.sessionName}`);
              } catch {
                browser.setNotice(browser.sessionName);
              }
            }}
          >
            {activeAction ? (
              <BotIcon className="size-3.5 animate-pulse text-status-progress" strokeWidth={1.9} />
            ) : (
              <>
                <GlobeIcon
                  className={cn(
                    "size-3.5",
                    (browser.loading || connecting) && !browser.error && "animate-pulse",
                  )}
                  strokeWidth={1.8}
                />
                {envReady && (
                  <span
                    className={cn(
                      "absolute right-0 bottom-0 size-1.5 rounded-pill ring-1 ring-surface-panel",
                      connected
                        ? "bg-status-success"
                        : connecting
                          ? "animate-pulse bg-status-warning"
                          : "bg-content-tertiary",
                    )}
                  />
                )}
              </>
            )}
          </Button>
          <Input
            variant="embedded"
            ref={address}
            aria-label="浏览器地址栏"
            className="flex-1"
            placeholder={`在 ${engine} 中搜索或输入网址`}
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
        </div>

        {envReady && (
          <div className="flex shrink-0 flex-wrap items-center gap-0.5 @max-md/browser:ml-auto">
            {!props.privateSession && (
              <Tool icon={HandIcon} label={automation.pause ? "交还浏览器控制权" : "接管浏览器"}
                selected={!!automation.pause} disabled={!automation.state || automation.pending}
                onClick={() => void automation.control(automation.pause ? "resume" : "pause")} />
            )}
            <Tool icon={ScanSearchIcon} label="选取网页元素" selected={refs.picking}
              disabled={!refs.canPick || !!refs.busy} onClick={() => void refs.capture("element")} />
            <Button
              size="icon-xs"
              variant="ghost"
              type="button"
              aria-label="截图插入对话"
              title="截图插入对话（按住 Shift 截取整页）"
              disabled={!refs.enabled || !!refs.busy}
              onClick={(event) => void refs.capture("screenshot", { fullPage: event.shiftKey })}
            >
              {refs.busy === "screenshot" ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <CameraIcon className="size-3.5" strokeWidth={1.8} />
              )}
            </Button>

            <Button
              size="icon-xs"
              variant="ghost"
              type="button"
              aria-label="页面快照插入对话"
              title="抓取页面快照 (@ref) 插入对话"
              disabled={!refs.enabled || browser.snapshotLoading || !!refs.busy}
              onClick={() => void refs.capture("snapshot")}
            >
              <ScanTextIcon className="size-3.5" strokeWidth={1.8} />
            </Button>

            <Button
              size="icon-xs"
              variant={browser.recording.active ? "destructive" : "ghost"}
              aria-pressed={browser.recording.active}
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
              onClick={() => void browser.toggleRecording()}
            >
              {browser.recording.active ? (
                <SquareIcon className="size-3 fill-current" />
              ) : (
                <VideoIcon className="size-3.5" strokeWidth={1.8} />
              )}
            </Button>

            <Button
              size="icon-xs"
              variant="ghost"
              aria-pressed={drawerOpen}
              type="button"
              aria-label={drawerOpen ? "收起调试抽屉" : "展开调试抽屉"}
              title={drawerOpen ? "收起调试抽屉" : "展开操作流 / 控制台 / 快照 / 网络 / 对比 / 诊断"}
              disabled={!connected}
              onClick={() => {
                setMenu(false);
                setDrawerOpen((v) => !v);
              }}
            >
              {drawerOpen ? (
                <PanelBottomCloseIcon className="size-3.5" strokeWidth={1.8} />
              ) : (
                <PanelBottomOpenIcon className="size-3.5" strokeWidth={1.8} />
              )}
              {!drawerOpen && issueCount > 0 && (
                <span className="absolute top-0.5 right-0.5 size-1.5 rounded-pill bg-status-error" />
              )}
            </Button>
          </div>
        )}

        <Tool
          icon={menu ? XIcon : MoreHorizontalIcon}
          label={menu ? "返回网页" : "浏览器菜单"}
          selected={menu}
          disabled={!envReady}
          onClick={() => setMenu(!menu)}
        />
      </form>

      {refs.dialog}
      {automation.pause && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle bg-status-warning-subtle px-3 py-2">
          <div className="min-w-32 flex-1 wrap-anywhere text-status-warning" role="status">
            <div className="font-medium">{automation.owner ? automation.owner + " 请求你接管浏览器" : "你已接管浏览器"}</div>
            {automation.pause.reason && <div>{automation.pause.reason}</div>}
            <div className="text-meta">已暂停工作区内的浏览器工具和托管命令。</div>
          </div>
          {automation.stop && <Button variant="outline" size="xs" disabled={automation.pending}
            onClick={() => void automation.stop?.()}>停止任务</Button>}
          <Button size="xs" disabled={automation.pending} onClick={() => void automation.control("resume")}>
            交还控制权
          </Button>
        </div>
      )}
      {!menu && connected && browser.navigationError && (
        <div role="alert" className="flex items-center gap-2 border-b border-line-subtle px-3 py-2 text-caption">
          <span className="min-w-0 flex-1 break-words text-status-error">
            网页加载失败，{browser.navigationError.message}
          </span>
          <Button variant="outline" size="sm" disabled={browser.loading}
            onClick={() => visit(browser.navigationError!.url)}>重新加载网页</Button>
        </div>
      )}
      {!menu && connected && verificationPage(url) && (
        <div role="status" className="border-b border-line-subtle px-3 py-2 text-caption text-content-secondary">
          搜索网站要求验证。请在网页中完成验证，或在
          <Button size="xs" variant="link" onClick={() => setMenu(true)}>浏览器菜单</Button>
          更改默认搜索引擎。
        </div>
      )}
      {browser.notice && (
        <div role="status" className="border-b border-line-subtle px-3 py-1.5 text-content-secondary">
          {browser.notice}
        </div>
      )}

      {/* Main content area */}
      {envLoading ? (
        <div className="m-auto flex flex-col items-center gap-2.5 p-6 text-center text-content-secondary">
          <Loader2Icon className="size-4 animate-spin" />
          <span>正在检测 agent-browser 运行环境…</span>
        </div>
      ) : !envReady ? (
        <div className="m-auto w-full max-w-sm space-y-4 p-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-body font-medium text-content-primary">
              <GlobeIcon className="size-4 text-content-secondary" />
              <span>启用 agent-browser</span>
            </div>
            <p className="leading-5 text-content-secondary">
              {!env?.installed
                ? "右侧栏浏览器由 agent-browser 驱动，可与当前工作区的 Agent 共享同一浏览器会话并实时同步画面。"
                : "已检测到 agent-browser，但尚未检测到可用的 Chrome 浏览器，请先下载内置 Chrome for Testing。"}
            </p>
            {env?.installed && (
              <p className="font-mono text-meta text-content-tertiary">
                {env.version ?? "agent-browser"} ·{" "}
                {env.installSource === "isolated" ? "Sololab 隔离目录" : "系统全局"}
              </p>
            )}
          </div>

          {browser.error && (
            <div className="rounded-card border border-status-error/30 bg-status-error/5 px-3 py-2 text-caption leading-relaxed text-status-error">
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
          <p className="text-meta leading-5 text-content-tertiary">
            将安装到 Sololab 隔离的 <code className="font-mono">adapters/</code> 目录，不会污染全局 npm；若你已通过 Homebrew 或 npm 全局安装，点击“重新检测”即可直接复用。
          </p>
        </div>
      ) : menu ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-xl px-4 py-4">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-line-subtle pb-3">
              <span className="font-medium text-content-secondary">页面与会话操作</span>
              <div className="flex items-center gap-1">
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
            </div>

            <label className="mb-4 flex items-center justify-between gap-3 text-caption">
              默认搜索引擎
              <NativeSelect
                fieldSize="sm"
                aria-label="默认搜索引擎"
                value={engine}
                onChange={(event) => {
                  const value = event.target.value as SearchEngine;
                  try {
                    saveSearchEngine(value);
                    setEngine(value);
                  } catch {
                    browser.setNotice("无法保存搜索引擎设置");
                  }
                }}
              >
                {Object.keys(searchEngines).map((name) => <option key={name}>{name}</option>)}
              </NativeSelect>
            </label>

            {/* Session mode switch */}
            <div className="mb-4 flex items-center justify-between gap-2 rounded-card border border-line-subtle bg-surface-panel px-3 py-2.5">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-content-primary">
                  <LayersIcon className="size-3.5 text-content-secondary" />
                  <span>{props.privateSession ? "独立隔离会话" : "工作区共享会话"}</span>
                </div>
                <div className="truncate font-mono text-meta text-content-tertiary">
                  AGENT_BROWSER_SESSION={browser.sessionName}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={browser.connecting}
                onClick={async () => {
                  if (props.privateSession && !(await browser.closeSession())) return;
                  props.onChangeSession(props.privateSession ? null : `sololab-isolated-${crypto.randomUUID()}`);
                  setMenu(false);
                }}
              >
                {props.privateSession ? "切回工作区共享" : "新建独立会话"}
              </Button>
            </div>

            {/* Security guardrails */}
            <div className="mb-4 space-y-2.5 rounded-card border border-line-subtle bg-surface-panel px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-content-primary">
                  <ShieldIcon className="size-3.5 text-content-secondary" />
                  <span>安全护栏（同步作用于右侧栏与 Agent）</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-meta text-content-secondary">
                  域名白名单（留空不限制，逗号分隔，如 localhost, *.example.com）
                </label>
                <Input
                  fieldSize="sm"
                  aria-label="允许访问的域名"
                  type="text"
                  placeholder="localhost, 127.0.0.1, *.example.com"
                  value={secDomains}
                  onChange={(e) => setSecDomains(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-meta text-content-secondary select-none">
                  <Switch
                    checked={secBoundaries}
                    onChange={(e) => setSecBoundaries(e.target.checked)}
                  />
                  <span>防注入内容边界标记</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-meta text-content-secondary">
                  <span>输出字符上限</span>
                  <Input
                    fieldSize="xs"
                    variant="code"
                    type="number"
                    min={1000}
                    step={5000}
                    placeholder="50000"
                    className="w-20"
                    value={secMaxOutput}
                    onChange={(e) => setSecMaxOutput(e.target.value)}
                  />
                </label>
              </div>

              <div className="space-y-1">
                <span className="block text-meta text-content-secondary">禁止危险操作类别</span>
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
                      <Chip
                        size="sm"
                        selected={active}
                        key={cat}
                        type="button"
                        onClick={() =>
                          setSecDenyActions((prev) =>
                            prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
                          )
                        }
                      >
                        {label}
                      </Chip>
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
          </div>
        </div>
      ) : browser.error ? (
        <div className="m-auto max-w-sm space-y-3 p-6 text-center">
          <p className="leading-relaxed text-content-secondary">{browser.error}</p>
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
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-surface-muted/30"
        >
          {/* Hidden textarea captures keyboard shortcuts, CJK IME composition, and paste */}
          <Textarea
            ref={browser.imeInput}
            aria-label="浏览器键盘输入"
            tabIndex={-1}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            variant="capture"
            onKeyDown={browser.handlers.onKeyDown}
            onKeyUp={browser.handlers.onKeyUp}
            onInput={browser.handlers.onInput}
            onCompositionStart={browser.handlers.onCompositionStart}
            onCompositionEnd={browser.handlers.onCompositionEnd}
            onPaste={browser.handlers.onPaste}
          />
          <canvas
            ref={browser.canvas}
            className={cn(
              "block shrink-0 select-none",
              !browser.hasFrame && "opacity-0",
              refs.picking && "cursor-crosshair",
            )}
            onContextMenu={(event) => event.preventDefault()}
            onMouseDown={refs.picking ? event => event.preventDefault() : browser.handlers.onMouseDown}
            onMouseUp={refs.picking ? undefined : browser.handlers.onMouseUp}
            onMouseMove={refs.picking ? undefined : browser.handlers.onMouseMove}
            onClick={refs.picking ? refs.pick : undefined}
            onWheel={browser.handlers.onWheel}
          />
          {refs.hint}

          {!connected && !connecting ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-base/85 p-6 text-center">
              <WifiOffIcon className="size-4 text-content-tertiary" />
              <p className="text-content-secondary">浏览器会话已停止或连接已断开</p>
              <Button size="sm" variant="outline" onClick={browser.reconnect}>
                重新连接会话
              </Button>
            </div>
          ) : !browser.hasFrame ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-content-secondary">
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
          canReference={refs.enabled && !refs.busy}
          activities={[...automation.entries, ...browser.activities].sort((a, b) => b.timestamp - a.timestamp)}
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
          onClearActivities={() => { browser.clearActivities(); void automation.control("clear"); }}
          onSendSnapshotToChat={() => refs.capture("snapshot")}
          onSendErrorsToChat={errorsOnly => void refs.capture("console", { errorsOnly })}
          onRunA11y={browser.runA11yAudit}
          onRunVitals={browser.runVitalsCheck}
          onSendDiagnosticsToChat={browser.sendDiagnosticsToChat}
          onRefreshNetwork={browser.refreshNetworkRequests}
          onClearNetwork={browser.clearNetworkRequests}
          onAddNetworkRoute={browser.addNetworkRoute}
          onRemoveNetworkRoute={browser.removeNetworkRoute}
          onToggleHar={browser.toggleHarRecording}
          onSendNetworkToChat={filter => void refs.capture("network", { errorsOnly: false, filter })}
          onCaptureDiffBaseline={browser.captureDiffBaseline}
          onRunDiffSnapshot={browser.runDiffSnapshot}
          onRunDiffScreenshot={browser.runDiffScreenshot}
          onSendDiffToChat={browser.sendDiffToChat}
        />
      )}
    </div>
  );
}
