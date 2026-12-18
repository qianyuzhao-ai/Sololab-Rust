import { useEffect, useMemo, useState } from "react";
import {
  ActivityIcon,
  AlertTriangleIcon,
  BanIcon,
  BookmarkCheckIcon,
  CheckCircle2Icon,
  CopyIcon,
  CrosshairIcon,
  DownloadIcon,
  FileDiffIcon,
  GaugeIcon,
  ImageIcon,
  Loader2Icon,
  NetworkIcon,
  PlusIcon,
  RefreshCwIcon,
  ScanTextIcon,
  SendIcon,
  ShieldCheckIcon,
  SquareIcon,
  TerminalIcon,
  Trash2Icon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import { Button, cn } from "@sololab/ui";
import type {
  BrowserA11yReport,
  BrowserDiffScreenshotResult,
  BrowserDiffSnapshotResult,
  BrowserNetworkRequest,
  BrowserNetworkRoute,
  BrowserVitalsReport,
} from "../bridge/browser";
import type { BrowserActivityEntry, BrowserConsoleEntry } from "./useBrowser";

export type DevDrawerTab =
  | "activity"
  | "console"
  | "snapshot"
  | "network"
  | "diff"
  | "diagnostics";

interface BrowserDevDrawerProps {
  tab: DevDrawerTab;
  onSelectTab: (tab: DevDrawerTab) => void;
  onClose: () => void;
  connected: boolean;
  activities: BrowserActivityEntry[];
  consoleLogs: BrowserConsoleEntry[];
  pageErrors: string[];
  snapshotText: string;
  snapshotInteractive: boolean;
  snapshotLoading: boolean;
  a11yReport: BrowserA11yReport | null;
  vitalsReport: BrowserVitalsReport | null;
  auditLoading: boolean;
  networkRequests: BrowserNetworkRequest[];
  networkRoutes: BrowserNetworkRoute[];
  networkLoading: boolean;
  harRecording: boolean;
  diffBaselineReady: boolean;
  diffSnapshot: BrowserDiffSnapshotResult | null;
  diffScreenshot: BrowserDiffScreenshotResult | null;
  diffLoading: boolean;
  onToggleSnapshotInteractive: (next: boolean) => void;
  onRefreshSnapshot: (interactive?: boolean) => Promise<string>;
  onHighlightRef: (selector: string) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
  onRefreshErrors: () => Promise<void>;
  onClearLogs: () => Promise<void>;
  onClearActivities: () => void;
  onSendSnapshotToChat: () => Promise<void>;
  onSendErrorsToChat: () => void;
  onRunA11y: () => Promise<void>;
  onRunVitals: () => Promise<void>;
  onSendDiagnosticsToChat: () => void;
  onRefreshNetwork: (filter?: string, resourceType?: string) => Promise<void>;
  onClearNetwork: () => Promise<void>;
  onAddNetworkRoute: (params: {
    urlPattern: string;
    abort: boolean;
    body?: string;
    resourceType?: string;
    allowOrigin?: string;
  }) => Promise<boolean>;
  onRemoveNetworkRoute: (urlPattern?: string) => Promise<void>;
  onToggleHar: () => Promise<void>;
  onSendNetworkToChat: () => void;
  onCaptureDiffBaseline: () => Promise<void>;
  onRunDiffSnapshot: () => Promise<void>;
  onRunDiffScreenshot: () => Promise<void>;
  onSendDiffToChat: () => void;
}

function formatTime(ts: number): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return "";
  }
}

function summarizeParams(params: unknown): string {
  if (!params || typeof params !== "object") return "";
  const entries = Object.entries(params as Record<string, unknown>).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  if (!entries.length) return "";
  return entries
    .slice(0, 2)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
}

function extractRef(line: string): string | null {
  const bracket = line.match(/\[ref=(e\d+)\]/i);
  if (bracket) return `@${bracket[1]}`;
  const at = line.match(/(?:^|\s)(@e\d+)\b/);
  return at ? at[1] : null;
}

function vitalTone(metric: "lcp" | "fcp" | "ttfb" | "inp" | "cls", value: number): string {
  const thresholds: Record<typeof metric, [number, number]> = {
    lcp: [2500, 4000],
    fcp: [1800, 3000],
    ttfb: [800, 1800],
    inp: [200, 500],
    cls: [0.1, 0.25],
  };
  const [good, poor] = thresholds[metric];
  if (value <= good) return "text-status-success";
  if (value <= poor) return "text-status-warning";
  return "text-status-error";
}

function impactTone(impact: string): string {
  switch (impact.toLowerCase()) {
    case "critical":
    case "serious":
      return "text-status-error bg-status-error/10";
    case "moderate":
      return "text-status-warning bg-status-warning/10";
    default:
      return "text-oreo-secondary bg-oreo-subtle";
  }
}

function statusTone(status: number | null): string {
  if (status === null) return "text-oreo-tertiary";
  if (status >= 400) return "text-status-error";
  if (status >= 300) return "text-status-warning";
  return "text-status-success";
}

export function BrowserDevDrawer({
  tab,
  onSelectTab,
  onClose,
  connected,
  activities,
  consoleLogs,
  pageErrors,
  snapshotText,
  snapshotInteractive,
  snapshotLoading,
  a11yReport,
  vitalsReport,
  auditLoading,
  networkRequests,
  networkRoutes,
  networkLoading,
  harRecording,
  diffBaselineReady,
  diffSnapshot,
  diffScreenshot,
  diffLoading,
  onToggleSnapshotInteractive,
  onRefreshSnapshot,
  onHighlightRef,
  onCopyText,
  onRefreshErrors,
  onClearLogs,
  onClearActivities,
  onSendSnapshotToChat,
  onSendErrorsToChat,
  onRunA11y,
  onRunVitals,
  onSendDiagnosticsToChat,
  onRefreshNetwork,
  onClearNetwork,
  onAddNetworkRoute,
  onRemoveNetworkRoute,
  onToggleHar,
  onSendNetworkToChat,
  onCaptureDiffBaseline,
  onRunDiffSnapshot,
  onRunDiffScreenshot,
  onSendDiffToChat,
}: BrowserDevDrawerProps) {
  const [consoleFilter, setConsoleFilter] = useState<"all" | "errors">("all");
  const [netFilter, setNetFilter] = useState("");
  const [showRouteForm, setShowRouteForm] = useState(false);
  const [routePattern, setRoutePattern] = useState("**/api/**");
  const [routeMode, setRouteMode] = useState<"abort" | "mock">("abort");
  const [routeBody, setRouteBody] = useState('{"ok":true}');
  const [routeResourceType, setRouteResourceType] = useState("");
  const [routeAllowOrigin, setRouteAllowOrigin] = useState("");

  useEffect(() => {
    if (!connected) return;
    if (tab === "console") {
      void onRefreshErrors();
    } else if (tab === "snapshot" && !snapshotText && !snapshotLoading) {
      void onRefreshSnapshot();
    } else if (tab === "network" && !networkRequests.length && !networkLoading) {
      void onRefreshNetwork(netFilter);
    }
  }, [
    connected,
    netFilter,
    networkLoading,
    networkRequests.length,
    onRefreshErrors,
    onRefreshNetwork,
    onRefreshSnapshot,
    snapshotLoading,
    snapshotText,
    tab,
  ]);

  const errorCount = useMemo(
    () =>
      pageErrors.length +
      consoleLogs.filter((l) => l.level === "error" || l.level === "warning").length,
    [consoleLogs, pageErrors.length],
  );

  const visibleLogs = useMemo(
    () =>
      consoleFilter === "errors"
        ? consoleLogs.filter((l) => l.level === "error" || l.level === "warning")
        : consoleLogs,
    [consoleFilter, consoleLogs],
  );

  const snapshotLines = useMemo(
    () => (snapshotText ? snapshotText.split("\n") : []),
    [snapshotText],
  );

  const diffLines = useMemo(
    () => (diffSnapshot?.diff ? diffSnapshot.diff.split("\n") : []),
    [diffSnapshot?.diff],
  );

  const tabs: { id: DevDrawerTab; label: string; icon: typeof ActivityIcon; badge?: number }[] = [
    { id: "activity", label: "操作流", icon: ActivityIcon, badge: activities.length || undefined },
    { id: "console", label: "控制台", icon: TerminalIcon, badge: errorCount || undefined },
    { id: "snapshot", label: "快照", icon: ScanTextIcon },
    { id: "network", label: "网络", icon: NetworkIcon, badge: networkRoutes.length || undefined },
    { id: "diff", label: "对比", icon: FileDiffIcon },
    { id: "diagnostics", label: "诊断", icon: GaugeIcon },
  ];

  async function submitRoute(event: React.FormEvent) {
    event.preventDefault();
    if (!routePattern.trim()) return;
    const ok = await onAddNetworkRoute({
      urlPattern: routePattern.trim(),
      abort: routeMode === "abort",
      body: routeMode === "mock" ? routeBody : undefined,
      resourceType: routeResourceType.trim() || undefined,
      allowOrigin: routeMode === "mock" ? routeAllowOrigin.trim() || undefined : undefined,
    });
    if (ok) {
      setShowRouteForm(false);
    }
  }

  return (
    <div className="flex h-64 shrink-0 flex-col border-t border-oreo-border-subtle bg-oreo-base text-xs">
      {/* Drawer tab bar */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle px-2">
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                className={cn(
                  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-oreo-elevated text-foreground"
                    : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                )}
                onClick={() => onSelectTab(item.id)}
              >
                <Icon className="size-3" strokeWidth={1.8} />
                <span>{item.label}</span>
                {item.badge ? (
                  <span
                    className={cn(
                      "tabular-nums font-mono text-[10px]",
                      item.id === "console"
                        ? "text-status-error"
                        : item.id === "network"
                          ? "text-status-info"
                          : "text-oreo-tertiary",
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <Button
          aria-label="收起调试抽屉"
          title="收起调试抽屉"
          type="button"
          size="icon-xs"
          variant="ghost"
          className="size-6 shrink-0 rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground"
          onClick={onClose}
        >
          <XIcon className="size-3.5" />
        </Button>
      </div>

      {/* Tab body */}
      {tab === "activity" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px] text-oreo-tertiary">
            <span>实时记录 Agent 与会话执行的命令</span>
            <button
              type="button"
              disabled={!activities.length}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
              onClick={onClearActivities}
            >
              <Trash2Icon className="size-3" />
              清空
            </button>
          </div>
          <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {!activities.length ? (
              <p className="px-1.5 py-4 text-center text-[11.5px] text-oreo-tertiary">
                暂无操作记录。当 Agent 或你在当前会话执行浏览器命令时，这里会实时显示。
              </p>
            ) : (
              <div className="space-y-1">
                {activities.map((entry) => {
                  const summary = summarizeParams(entry.params);
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center gap-2 rounded-md border border-oreo-border-subtle/60 bg-oreo-elevated/60 px-2 py-1 font-mono text-[11px]"
                    >
                      {entry.status === "running" ? (
                        <Loader2Icon className="size-3 shrink-0 animate-spin text-status-info" />
                      ) : entry.status === "ok" ? (
                        <CheckCircle2Icon className="size-3 shrink-0 text-status-success" />
                      ) : (
                        <XCircleIcon className="size-3 shrink-0 text-status-error" />
                      )}
                      <span className="shrink-0 font-semibold text-foreground">{entry.action}</span>
                      {summary && (
                        <span className="min-w-0 flex-1 truncate text-oreo-secondary" title={summary}>
                          {summary}
                        </span>
                      )}
                      <span className="ml-auto shrink-0 tabular-nums text-[10px] text-oreo-tertiary">
                        {entry.durationMs !== undefined
                          ? `${entry.durationMs}ms`
                          : formatTime(entry.timestamp)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : tab === "console" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px]">
            <div className="flex items-center gap-1">
              {(["all", "errors"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={cn(
                    "cursor-pointer rounded px-1.5 py-0.5 transition-colors",
                    consoleFilter === kind
                      ? "bg-oreo-elevated font-medium text-foreground"
                      : "text-oreo-secondary hover:bg-oreo-hover",
                  )}
                  onClick={() => setConsoleFilter(kind)}
                >
                  {kind === "all" ? "全部" : `仅错误/警告 (${errorCount})`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!errorCount}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={onSendErrorsToChat}
              >
                <SendIcon className="size-3" />
                发给 Agent 排查
              </button>
              <button
                type="button"
                title="刷新未捕获异常"
                disabled={!connected}
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={() => void onRefreshErrors()}
              >
                <RefreshCwIcon className="size-3" />
              </button>
              <button
                type="button"
                title="清空日志"
                disabled={!consoleLogs.length && !pageErrors.length}
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={() => void onClearLogs()}
              >
                <Trash2Icon className="size-3" />
              </button>
            </div>
          </div>

          <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 font-mono text-[11px]">
            {!pageErrors.length && !visibleLogs.length ? (
              <p className="px-1.5 py-4 text-center font-sans text-[11.5px] text-oreo-tertiary">
                暂无控制台日志或未捕获异常。
              </p>
            ) : (
              <div className="space-y-1">
                {pageErrors.map((err, idx) => (
                  <div
                    key={`err-${idx}`}
                    className="flex items-start gap-1.5 rounded bg-status-error/8 px-2 py-1 text-status-error"
                  >
                    <AlertTriangleIcon className="mt-0.5 size-3 shrink-0" />
                    <span className="min-w-0 break-all whitespace-pre-wrap">{err}</span>
                  </div>
                ))}
                {visibleLogs.map((log) => (
                  <div
                    key={log.id}
                    className={cn(
                      "flex items-start gap-2 rounded px-2 py-0.5",
                      log.level === "error"
                        ? "bg-status-error/8 text-status-error"
                        : log.level === "warning"
                          ? "bg-status-warning/8 text-status-warning"
                          : "text-oreo-secondary hover:bg-oreo-hover/50",
                    )}
                  >
                    <span className="shrink-0 text-[10px] text-oreo-tertiary">
                      {formatTime(log.timestamp)}
                    </span>
                    <span className="shrink-0 uppercase text-[10px] opacity-80">{log.level}</span>
                    <span className="min-w-0 flex-1 break-all whitespace-pre-wrap text-foreground">
                      {log.text}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === "snapshot" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px]">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-oreo-secondary select-none">
              <input
                type="checkbox"
                className="accent-foreground"
                checked={snapshotInteractive}
                onChange={(e) => {
                  const next = e.target.checked;
                  onToggleSnapshotInteractive(next);
                  void onRefreshSnapshot(next);
                }}
              />
              <span>仅可交互元素 (-i)</span>
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!connected || snapshotLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onSendSnapshotToChat()}
              >
                <SendIcon className="size-3" />
                发到对话
              </button>
              <button
                type="button"
                disabled={!connected || snapshotLoading}
                title="重新抓取快照"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={() => void onRefreshSnapshot()}
              >
                <RefreshCwIcon className={cn("size-3", snapshotLoading && "animate-spin")} />
              </button>
            </div>
          </div>

          <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 font-mono text-[11px]">
            {snapshotLoading && !snapshotLines.length ? (
              <div className="flex items-center justify-center gap-1.5 py-5 font-sans text-oreo-secondary">
                <Loader2Icon className="size-3.5 animate-spin" />
                正在读取无障碍树快照…
              </div>
            ) : !snapshotLines.length ? (
              <p className="px-1.5 py-4 text-center font-sans text-[11.5px] text-oreo-tertiary">
                点击右上角刷新按钮抓取当前页面的无障碍树与 <code className="font-mono">@ref</code> 引用。
              </p>
            ) : (
              <div className="space-y-0.5">
                {snapshotLines.map((line, idx) => {
                  const refToken = extractRef(line);
                  return (
                    <div
                      key={idx}
                      className="group flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-oreo-hover/70"
                    >
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-all text-foreground">
                        {line}
                      </span>
                      {refToken && (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            title={`在页面高亮 ${refToken}`}
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-elevated hover:text-foreground"
                            onClick={() => void onHighlightRef(refToken)}
                          >
                            <CrosshairIcon className="size-3" />
                          </button>
                          <button
                            type="button"
                            title={`复制 ${refToken}`}
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-elevated hover:text-foreground"
                            onClick={() => onCopyText(refToken, `已复制引用 ${refToken}`)}
                          >
                            <CopyIcon className="size-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : tab === "network" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px]">
            <input
              type="text"
              placeholder="过滤 URL..."
              className="h-5 w-28 rounded border border-oreo-border-subtle bg-oreo-elevated px-1.5 text-[11px] outline-none placeholder:text-oreo-tertiary focus:border-oreo-border-focus"
              value={netFilter}
              onChange={(e) => setNetFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void onRefreshNetwork(netFilter);
                }
              }}
            />
            <button
              type="button"
              disabled={!connected}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors disabled:opacity-40",
                showRouteForm
                  ? "bg-oreo-elevated text-foreground"
                  : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
              )}
              onClick={() => setShowRouteForm((v) => !v)}
            >
              <PlusIcon className="size-3" />
              拦截/Mock
            </button>
            <button
              type="button"
              disabled={!connected}
              title={harRecording ? "停止并导出 .har" : "开始记录 HAR"}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-colors disabled:opacity-40",
                harRecording
                  ? "bg-status-error/15 font-medium text-status-error"
                  : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
              )}
              onClick={() => void onToggleHar()}
            >
              {harRecording ? (
                <SquareIcon className="size-2.5 fill-current" />
              ) : (
                <DownloadIcon className="size-3" />
              )}
              {harRecording ? "导出 HAR" : "录 HAR"}
            </button>

            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                disabled={!networkRequests.length}
                title="发送请求日志给 Agent"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={onSendNetworkToChat}
              >
                <SendIcon className="size-3" />
              </button>
              <button
                type="button"
                disabled={!connected || networkLoading}
                title="刷新网络请求"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={() => void onRefreshNetwork(netFilter)}
              >
                <RefreshCwIcon className={cn("size-3", networkLoading && "animate-spin")} />
              </button>
              <button
                type="button"
                disabled={!networkRequests.length}
                title="清空请求记录"
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-secondary hover:bg-oreo-hover hover:text-foreground disabled:opacity-40"
                onClick={() => void onClearNetwork()}
              >
                <Trash2Icon className="size-3" />
              </button>
            </div>
          </div>

          <div className="sl-code-scroll min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-1.5">
            {showRouteForm && (
              <form
                onSubmit={(e) => void submitRoute(e)}
                className="space-y-1.5 rounded-md border border-oreo-border-subtle bg-oreo-elevated p-2 text-[11px]"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    required
                    placeholder="URL 模式，例如 **/api/users"
                    className="h-6 min-w-0 flex-1 rounded border border-oreo-border-subtle bg-oreo-base px-2 font-mono text-[11px] outline-none"
                    value={routePattern}
                    onChange={(e) => setRoutePattern(e.target.value)}
                  />
                  <select
                    aria-label="规则动作"
                    className="h-6 rounded border border-oreo-border-subtle bg-oreo-base px-1.5 text-[11px] outline-none"
                    value={routeMode}
                    onChange={(e) => setRouteMode(e.target.value as "abort" | "mock")}
                  >
                    <option value="abort">拦截 (--abort)</option>
                    <option value="mock">Mock JSON</option>
                  </select>
                </div>
                {routeMode === "mock" && (
                  <div className="flex items-center gap-1.5">
                    <input
                      placeholder='Mock JSON，例如 {"users":[]}'
                      className="h-6 min-w-0 flex-1 rounded border border-oreo-border-subtle bg-oreo-base px-2 font-mono text-[11px] outline-none"
                      value={routeBody}
                      onChange={(e) => setRouteBody(e.target.value)}
                    />
                    <input
                      placeholder="跨源 Allow-Origin（可选）"
                      className="h-6 w-36 rounded border border-oreo-border-subtle bg-oreo-base px-2 font-mono text-[11px] outline-none"
                      value={routeAllowOrigin}
                      onChange={(e) => setRouteAllowOrigin(e.target.value)}
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <input
                    placeholder="资源类型（可选，如 script,xhr,fetch）"
                    className="h-6 min-w-0 flex-1 rounded border border-oreo-border-subtle bg-oreo-base px-2 font-mono text-[11px] outline-none"
                    value={routeResourceType}
                    onChange={(e) => setRouteResourceType(e.target.value)}
                  />
                  <Button size="sm" type="submit" className="h-6 px-2.5 text-[11px]">
                    添加规则
                  </Button>
                </div>
              </form>
            )}

            {networkRoutes.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between px-0.5 text-[10.5px] text-oreo-tertiary">
                  <span>生效中的拦截 / Mock 规则 ({networkRoutes.length})</span>
                  <button
                    type="button"
                    className="cursor-pointer hover:text-foreground"
                    onClick={() => void onRemoveNetworkRoute()}
                  >
                    全部移除
                  </button>
                </div>
                {networkRoutes.map((route) => (
                  <div
                    key={route.urlPattern}
                    className="flex items-center gap-1.5 rounded border border-oreo-border-subtle bg-oreo-elevated/70 px-2 py-1 font-mono text-[11px]"
                  >
                    <BanIcon className="size-3 shrink-0 text-status-warning" />
                    <span className="shrink-0 uppercase text-[10px] text-oreo-secondary">
                      {route.abort ? "abort" : "mock"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-foreground" title={route.urlPattern}>
                      {route.urlPattern}
                    </span>
                    {route.resourceType && (
                      <span className="shrink-0 text-[10px] text-oreo-tertiary">
                        [{route.resourceType}]
                      </span>
                    )}
                    <button
                      type="button"
                      title="移除规则"
                      className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-oreo-tertiary hover:bg-oreo-hover hover:text-foreground"
                      onClick={() => void onRemoveNetworkRoute(route.urlPattern)}
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!networkRequests.length ? (
              <p className="py-4 text-center text-[11.5px] text-oreo-tertiary">
                暂无网络请求记录。刷新页面后点击右上角刷新按钮查看。
              </p>
            ) : (
              <div className="space-y-0.5 font-mono text-[11px]">
                {networkRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center gap-2 rounded px-1.5 py-0.5 hover:bg-oreo-hover/60"
                  >
                    <span className="w-10 shrink-0 font-semibold text-oreo-secondary">
                      {req.method}
                    </span>
                    <span className={cn("w-8 shrink-0 tabular-nums", statusTone(req.status))}>
                      {req.status ?? "…"}
                    </span>
                    <span className="w-12 shrink-0 truncate text-[10px] text-oreo-tertiary">
                      {req.resourceType}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-foreground" title={req.url}>
                      {req.url}
                    </span>
                    {req.durationMs !== null && (
                      <span className="shrink-0 tabular-nums text-[10px] text-oreo-tertiary">
                        {req.durationMs}ms
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === "diff" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!connected || diffLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onCaptureDiffBaseline()}
              >
                <BookmarkCheckIcon className="size-3" />
                {diffBaselineReady ? "更新基准" : "设为基准"}
              </button>
              <button
                type="button"
                disabled={!connected || diffLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onRunDiffSnapshot()}
              >
                <FileDiffIcon className="size-3" />
                结构 Diff
              </button>
              <button
                type="button"
                disabled={!connected || diffLoading || !diffBaselineReady}
                title={diffBaselineReady ? "与基准图逐像素对比" : "请先点击「设为基准」"}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onRunDiffScreenshot()}
              >
                <ImageIcon className="size-3" />
                视觉 Diff
              </button>
            </div>
            {(diffSnapshot || diffScreenshot) && (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-oreo-secondary hover:bg-oreo-hover hover:text-foreground"
                onClick={onSendDiffToChat}
              >
                <SendIcon className="size-3" />
                发给 Agent
              </button>
            )}
          </div>

          <div className="sl-code-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2">
            {diffLoading && (
              <div className="flex items-center gap-1.5 text-oreo-secondary">
                <Loader2Icon className="size-3.5 animate-spin" />
                <span>正在计算页面差异…</span>
              </div>
            )}

            {!diffLoading && !diffSnapshot && !diffScreenshot && (
              <p className="py-4 text-center text-[11.5px] text-oreo-tertiary">
                先点击「设为基准」记录当前页面，操作页面或代码热更新后再运行「结构 Diff」或「视觉 Diff」查看精准变更。
              </p>
            )}

            {diffSnapshot && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-oreo-secondary">
                  <span className="font-medium">无障碍树结构 Diff</span>
                  <span className="tabular-nums font-mono text-[10.5px]">
                    {!diffSnapshot.changed ? (
                      <span className="text-status-success">无变更</span>
                    ) : (
                      <>
                        <span className="text-status-success">+{diffSnapshot.additions ?? 0}</span>{" "}
                        / <span className="text-status-error">-{diffSnapshot.removals ?? 0}</span>
                      </>
                    )}
                  </span>
                </div>
                {diffLines.length > 0 && (
                  <div className="rounded border border-oreo-border-subtle bg-oreo-elevated p-2 font-mono text-[10.5px]">
                    {diffLines.map((line, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          "whitespace-pre-wrap break-all",
                          line.startsWith("+")
                            ? "text-status-success"
                            : line.startsWith("-")
                              ? "text-status-error"
                              : "text-oreo-secondary",
                        )}
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {diffScreenshot && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-oreo-secondary">
                  <span className="font-medium">视觉像素 Diff</span>
                  <span className="tabular-nums font-mono text-[10.5px]">
                    {diffScreenshot.mismatchPercent !== null
                      ? `差异 ${diffScreenshot.mismatchPercent.toFixed(2)}%`
                      : diffScreenshot.changed
                        ? "检测到像素差异"
                        : "完全一致"}
                    {diffScreenshot.diffPixels !== null
                      ? ` (${diffScreenshot.diffPixels} px)`
                      : ""}
                  </span>
                </div>
                {diffScreenshot.diffImageBase64 ? (
                  <img
                    alt="视觉像素差异图"
                    src={`data:image/png;base64,${diffScreenshot.diffImageBase64}`}
                    className="max-h-44 rounded border border-oreo-border-subtle object-contain"
                  />
                ) : diffScreenshot.raw ? (
                  <pre className="rounded border border-oreo-border-subtle bg-oreo-elevated p-2 font-mono text-[10.5px] whitespace-pre-wrap">
                    {diffScreenshot.raw}
                  </pre>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-oreo-border-subtle/60 px-2.5 py-1 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!connected || auditLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onRunA11y()}
              >
                <ShieldCheckIcon className="size-3" />
                无障碍审计
              </button>
              <button
                type="button"
                disabled={!connected || auditLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded bg-oreo-elevated px-2 py-0.5 font-medium text-foreground hover:bg-oreo-hover disabled:opacity-40"
                onClick={() => void onRunVitals()}
              >
                <GaugeIcon className="size-3" />
                Web Vitals
              </button>
            </div>
            {(a11yReport || vitalsReport) && (
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-oreo-secondary hover:bg-oreo-hover hover:text-foreground"
                onClick={onSendDiagnosticsToChat}
              >
                <SendIcon className="size-3" />
                发给 Agent 优化
              </button>
            )}
          </div>

          <div className="sl-code-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2">
            {auditLoading && (
              <div className="flex items-center gap-1.5 text-oreo-secondary">
                <Loader2Icon className="size-3.5 animate-spin" />
                <span>正在执行页面诊断…</span>
              </div>
            )}

            {!auditLoading && !a11yReport && !vitalsReport && (
              <p className="py-4 text-center text-[11.5px] text-oreo-tertiary">
                点击上方按钮运行离线 <code className="font-mono">axe-core</code> 无障碍合规检查或 Core Web Vitals 性能采样。
              </p>
            )}

            {vitalsReport && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-oreo-secondary">Core Web Vitals</div>
                {vitalsReport.raw ? (
                  <pre className="overflow-x-auto rounded border border-oreo-border-subtle bg-oreo-elevated p-2 font-mono text-[10.5px] whitespace-pre-wrap text-foreground">
                    {vitalsReport.raw}
                  </pre>
                ) : (
                  <div className="grid grid-cols-5 gap-1.5">
                    {(
                      [
                        ["LCP", "lcp", vitalsReport.lcpMs, "ms"],
                        ["FCP", "fcp", vitalsReport.fcpMs, "ms"],
                        ["TTFB", "ttfb", vitalsReport.ttfbMs, "ms"],
                        ["INP", "inp", vitalsReport.inpMs, "ms"],
                        ["CLS", "cls", vitalsReport.cls, ""],
                      ] as const
                    ).map(([label, metric, val, unit]) => (
                      <div
                        key={label}
                        className="rounded-md border border-oreo-border-subtle bg-oreo-elevated px-2 py-1.5 text-center"
                      >
                        <div className="text-[10px] text-oreo-tertiary">{label}</div>
                        <div
                          className={cn(
                            "mt-0.5 tabular-nums font-mono text-xs font-semibold",
                            val === null ? "text-oreo-tertiary" : vitalTone(metric, val),
                          )}
                        >
                          {val === null
                            ? "—"
                            : metric === "cls"
                              ? val.toFixed(3)
                              : `${Math.round(val)}${unit}`}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {a11yReport && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-oreo-secondary">
                  <span className="font-medium">无障碍审计 (axe-core)</span>
                  <span className="tabular-nums font-mono text-[10.5px] text-oreo-tertiary">
                    {a11yReport.violations.length} 违规 · {a11yReport.incompleteCount} 待确认
                  </span>
                </div>
                {a11yReport.raw ? (
                  <pre className="overflow-x-auto rounded border border-oreo-border-subtle bg-oreo-elevated p-2 font-mono text-[10.5px] whitespace-pre-wrap text-foreground">
                    {a11yReport.raw}
                  </pre>
                ) : !a11yReport.violations.length ? (
                  <div className="flex items-center gap-1.5 rounded-md border border-oreo-border-subtle bg-oreo-elevated px-2.5 py-2 text-status-success">
                    <CheckCircle2Icon className="size-3.5" />
                    <span>未检测到无障碍违规项。</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {a11yReport.violations.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-md border border-oreo-border-subtle bg-oreo-elevated px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                              impactTone(v.impact),
                            )}
                          >
                            {v.impact}
                          </span>
                          <span className="font-mono font-medium text-foreground">{v.id}</span>
                          <span className="ml-auto tabular-nums font-mono text-[10px] text-oreo-tertiary">
                            {v.nodesCount} 节点
                          </span>
                        </div>
                        {v.help && <p className="mt-1 text-[11px] text-oreo-secondary">{v.help}</p>}
                        {v.targets.length > 0 && (
                          <div className="mt-1 truncate font-mono text-[10px] text-oreo-tertiary">
                            {v.targets.join(" · ")}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
