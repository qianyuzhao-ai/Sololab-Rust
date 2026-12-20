import { useEffect, useMemo, useRef, useState } from "react";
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
import {
  Button, cn, Input, NativeSelect, SearchField, SegmentedControl, Switch,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@sololab/ui";
import type {
  BrowserA11yReport,
  BrowserDiffScreenshotResult,
  BrowserDiffSnapshotResult,
  BrowserNetworkRequest,
  BrowserNetworkRoute,
  BrowserVitalsReport,
} from "../bridge/browser";
import type { BrowserActivityEntry, BrowserConsoleEntry } from "./browserTypes";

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
  denyActions: string[];
  canReference: boolean;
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
  onSendErrorsToChat: (errorsOnly: boolean) => void;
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
  onSendNetworkToChat: (filter: string) => void;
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
      return "text-content-secondary bg-surface-muted";
  }
}

function statusTone(status: number | null): string {
  if (status === null) return "text-content-tertiary";
  if (status >= 400) return "text-status-error";
  if (status >= 300) return "text-status-warning";
  return "text-status-success";
}

export function BrowserDevDrawer({
  tab,
  onSelectTab,
  onClose,
  connected,
  denyActions,
  canReference,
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

  const blocked = tab !== "activity" && (
    denyActions.includes("read") || denyActions.includes("get") ||
    (tab === "diagnostics" && denyActions.includes("eval")) ||
    (tab === "network" && denyActions.includes("network")) ||
    ((tab === "diff" || tab === "snapshot") && denyActions.includes("snapshot"))
  );

  // An empty response is a valid result. Avoid retrying continuously when the
  // browser has no requests, the filter misses or a snapshot is unavailable.
  const requested = useRef<DevDrawerTab | null>(null);
  useEffect(() => {
    if (!connected || blocked) { requested.current = null; return; }
    if (requested.current === tab) return;
    requested.current = tab;
    if (tab === "console") {
      void onRefreshErrors();
    } else if (tab === "snapshot" && !snapshotText && !snapshotLoading) {
      void onRefreshSnapshot();
    } else if (tab === "network" && !networkRequests.length && !networkLoading) {
      void onRefreshNetwork(netFilter);
    }
  }, [
    connected,
    blocked,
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
    <div className="flex h-64 shrink-0 flex-col border-t border-line-subtle bg-surface-base text-caption">
      <Tabs value={tab} onValueChange={(value) => onSelectTab(value as DevDrawerTab)} className="flex-1">
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-line-subtle px-2">
          <TabsList size="sm" aria-label="调试工具">
            {tabs.map((item) => {
              const Icon = item.icon;
              return (
                <TabsTrigger key={item.id} value={item.id} title={item.label}>
                  <Icon className="size-3" strokeWidth={1.8} aria-hidden="true" />
                  <span className={item.id === tab ? undefined : "@max-xl/browser:sr-only"}>{item.label}</span>
                  {item.badge ? (
                    <span
                      className={cn(
                        "tabular-nums font-mono text-micro",
                        item.id === "console"
                          ? "text-status-error"
                          : item.id === "network"
                            ? "text-status-progress"
                            : "text-content-tertiary",
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <Button
            aria-label="收起调试抽屉"
            title="收起调试抽屉"
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={onClose}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>

        {blocked && (
          <p role="status" className="px-3 py-4 text-content-secondary">
            此工具已在浏览器安全设置中禁用。
          </p>
        )}
        <TabsContent value="activity">
          {tab === "activity" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-line-subtle/60 px-2.5 py-1 text-meta text-content-tertiary">
                <span>当前项目最近的 Agent 浏览器操作</span>
                <Button
                  size="xs"
                  variant="ghost"
                  type="button"
                  disabled={!activities.length}
                  onClick={onClearActivities}
                >
                  <Trash2Icon className="size-3" />
                  清空
                </Button>
              </div>
              <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
                {!activities.length ? (
                  <p className="px-1.5 py-4 text-center text-caption text-content-tertiary">
                    Agent 操作浏览器时，记录会显示在这里。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {activities.map((entry) => {
                      const summary = summarizeParams(entry.params);
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center gap-2 rounded-control border border-line-subtle/60 bg-surface-panel/60 px-2 py-1 font-mono text-meta"
                        >
                          {entry.status === "running" ? (
                            <Loader2Icon className="size-3 shrink-0 animate-spin text-status-progress" />
                          ) : entry.status === "ok" ? (
                            <CheckCircle2Icon className="size-3 shrink-0 text-status-success" />
                          ) : (
                            <XCircleIcon className="size-3 shrink-0 text-status-error" />
                          )}
                          <span className="shrink-0 font-semibold text-content-primary">{entry.action}</span>
                          {summary && (
                            <span className="min-w-0 flex-1 truncate text-content-secondary" title={summary}>
                              {summary}
                            </span>
                          )}
                          <span className="ml-auto shrink-0 tabular-nums text-micro text-content-tertiary">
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
          )}
        </TabsContent>
        <TabsContent value="console">
          {!blocked && tab === "console" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-subtle/60 px-2.5 py-1 text-meta">
                <SegmentedControl
                  label="日志级别"
                  size="sm"
                  options={[["all", "全部"], ["errors", `仅错误/警告 (${errorCount})`]]}
                  value={consoleFilter}
                  onValueChange={setConsoleFilter}
                />
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!canReference}
                    onClick={() => onSendErrorsToChat(consoleFilter === "errors")}
                  >
                    <SendIcon className="size-3" />
                    引用日志
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="刷新控制台和未捕获异常"
                    type="button"
                    title="刷新控制台和未捕获异常"
                    disabled={!connected}
                    onClick={() => void onRefreshErrors()}
                  >
                    <RefreshCwIcon className="size-3" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="清空日志"
                    type="button"
                    title="清空日志"
                    disabled={!consoleLogs.length && !pageErrors.length}
                    onClick={() => void onClearLogs()}
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                </div>
              </div>

              <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 font-mono text-meta">
                {!pageErrors.length && !visibleLogs.length ? (
                  <p className="px-1.5 py-4 text-center font-sans text-caption text-content-tertiary">
                    暂无控制台日志或未捕获异常。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {pageErrors.map((err, idx) => (
                      <div
                        key={`err-${idx}`}
                        className="flex items-start gap-1.5 rounded-tiny bg-status-error/8 px-2 py-1 text-status-error"
                      >
                        <AlertTriangleIcon className="mt-0.5 size-3 shrink-0" />
                        <span className="min-w-0 break-all whitespace-pre-wrap">{err}</span>
                      </div>
                    ))}
                    {visibleLogs.map((log) => (
                      <div
                        key={log.id}
                        className={cn(
                          "flex items-start gap-2 rounded-tiny px-2 py-0.5",
                          log.level === "error"
                            ? "bg-status-error/8 text-status-error"
                            : log.level === "warning"
                              ? "bg-status-warning/8 text-status-warning"
                              : "text-content-secondary hover:bg-hover/50",
                        )}
                      >
                        <span className="shrink-0 text-micro text-content-tertiary">
                          {formatTime(log.timestamp)}
                        </span>
                        <span className="shrink-0 uppercase text-micro opacity-80">{log.level}</span>
                        <span className="min-w-0 flex-1 break-all whitespace-pre-wrap text-content-primary">
                          {log.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="snapshot">
          {!blocked && tab === "snapshot" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-subtle/60 px-2.5 py-1 text-meta">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-content-secondary select-none">
                  <Switch
                    checked={snapshotInteractive}
                    onChange={(e) => {
                      const next = e.target.checked;
                      onToggleSnapshotInteractive(next);
                      void onRefreshSnapshot(next);
                    }}
                  />
                  <span>仅可交互元素</span>
                </label>
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!canReference || snapshotLoading}
                    onClick={() => void onSendSnapshotToChat()}
                  >
                    <SendIcon className="size-3" />
                    引用快照
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="重新抓取快照"
                    type="button"
                    disabled={!connected || snapshotLoading}
                    title="重新抓取快照"
                    onClick={() => void onRefreshSnapshot()}
                  >
                    <RefreshCwIcon className={cn("size-3", snapshotLoading && "animate-spin")} />
                  </Button>
                </div>
              </div>

              <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5 font-mono text-meta">
                {snapshotLoading && !snapshotLines.length ? (
                  <div className="flex items-center justify-center gap-1.5 py-5 font-sans text-content-secondary">
                    <Loader2Icon className="size-3.5 animate-spin" />
                    正在读取无障碍树快照…
                  </div>
                ) : !snapshotLines.length ? (
                  <p className="px-1.5 py-4 text-center font-sans text-caption text-content-tertiary">
                    点击右上角刷新按钮抓取当前页面的无障碍树与 <code className="font-mono">@ref</code> 引用。
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {snapshotLines.map((line, idx) => {
                      const refToken = extractRef(line);
                      return (
                        <div
                          key={idx}
                          className="group flex items-center gap-1 rounded-tiny px-1.5 py-0.5 hover:bg-hover/70"
                        >
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all text-content-primary">
                            {line}
                          </span>
                          {refToken && (
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`在页面高亮 ${refToken}`}
                                type="button"
                                title={`在页面高亮 ${refToken}`}
                                onClick={() => void onHighlightRef(refToken)}
                              >
                                <CrosshairIcon className="size-3" />
                              </Button>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`复制 ${refToken}`}
                                type="button"
                                title={`复制 ${refToken}`}
                                onClick={() => onCopyText(refToken, `已复制引用 ${refToken}`)}
                              >
                                <CopyIcon className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="network">
          {!blocked && tab === "network" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line-subtle/60 px-2.5 py-1 text-meta">
                <SearchField
                  fieldSize="xs"
                  aria-label="过滤 URL"
                  onValueChange={setNetFilter}
                  placeholder="过滤 URL..."
                  className="w-32"
                  value={netFilter}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void onRefreshNetwork(netFilter);
                    }
                  }}
                />
                <Button
                  size="xs"
                  variant="ghost"
                  aria-pressed={showRouteForm}
                  type="button"
                  disabled={!connected}
                  onClick={() => setShowRouteForm((v) => !v)}
                >
                  <PlusIcon className="size-3" />
                  拦截/Mock
                </Button>
                <Button
                  size="xs"
                  variant={harRecording ? "destructive" : "ghost"}
                  aria-pressed={harRecording}
                  type="button"
                  disabled={!connected || denyActions.includes("download")}
                  title={harRecording ? "停止并导出 .har" : "开始记录 HAR"}
                  onClick={() => void onToggleHar()}
                >
                  {harRecording ? (
                    <SquareIcon className="size-2.5 fill-current" />
                  ) : (
                    <DownloadIcon className="size-3" />
                  )}
                  {harRecording ? "导出 HAR" : "录 HAR"}
                </Button>

                <div className="ml-auto flex items-center gap-1">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="引用请求日志"
                    type="button"
                    disabled={!canReference}
                    title="引用请求日志"
                    onClick={() => onSendNetworkToChat(netFilter)}
                  >
                    <SendIcon className="size-3" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="刷新网络请求"
                    type="button"
                    disabled={!connected || networkLoading}
                    title="刷新网络请求"
                    onClick={() => void onRefreshNetwork(netFilter)}
                  >
                    <RefreshCwIcon className={cn("size-3", networkLoading && "animate-spin")} />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="清空请求记录"
                    type="button"
                    disabled={!networkRequests.length}
                    title="清空请求记录"
                    onClick={() => void onClearNetwork()}
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                </div>
              </div>

              <div className="sl-code-scroll min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-1.5">
                {showRouteForm && (
                  <form
                    onSubmit={(e) => void submitRoute(e)}
                    className="space-y-1.5 rounded-control border border-line-subtle bg-surface-panel p-2 text-meta"
                  >
                    <div className="flex items-center gap-1.5">
                      <Input
                        fieldSize="xs"
                        aria-label="URL 模式"
                        required
                        placeholder="URL 模式，例如 **/api/users"
                        className="flex-1"
                        value={routePattern}
                        onChange={(e) => setRoutePattern(e.target.value)}
                      />
                      <NativeSelect
                        fieldSize="xs"
                        aria-label="规则动作"
                        value={routeMode}
                        onChange={(e) => setRouteMode(e.target.value as "abort" | "mock")}
                      >
                        <option value="abort">拦截请求</option>
                        <option value="mock">Mock JSON</option>
                      </NativeSelect>
                    </div>
                    {routeMode === "mock" && (
                      <div className="flex items-center gap-1.5">
                        <Input
                          fieldSize="xs"
                          aria-label="Mock JSON"
                          placeholder='Mock JSON，例如 {"users":[]}'
                          className="flex-1"
                          value={routeBody}
                          onChange={(e) => setRouteBody(e.target.value)}
                        />
                        <Input
                          fieldSize="xs"
                          aria-label="跨源 Allow-Origin"
                          placeholder="跨源 Allow-Origin（可选）"
                          className="w-36"
                          value={routeAllowOrigin}
                          onChange={(e) => setRouteAllowOrigin(e.target.value)}
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        fieldSize="xs"
                        aria-label="资源类型"
                        placeholder="资源类型（可选，如 script,xhr,fetch）"
                        className="flex-1"
                        value={routeResourceType}
                        onChange={(e) => setRouteResourceType(e.target.value)}
                      />
                      <Button size="xs" type="submit">
                        添加规则
                      </Button>
                    </div>
                  </form>
                )}

                {networkRoutes.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-0.5 text-meta text-content-tertiary">
                      <span>生效中的拦截 / Mock 规则 ({networkRoutes.length})</span>
                      <Button
                        size="xs"
                        variant="ghost"
                        type="button"
                        onClick={() => void onRemoveNetworkRoute()}
                      >
                        全部移除
                      </Button>
                    </div>
                    {networkRoutes.map((route) => (
                      <div
                        key={route.urlPattern}
                        className="flex items-center gap-1.5 rounded-tiny border border-line-subtle bg-surface-panel/70 px-2 py-1 font-mono text-meta"
                      >
                        <BanIcon className="size-3 shrink-0 text-status-warning" />
                        <span className="shrink-0 uppercase text-micro text-content-secondary">
                          {route.abort ? "abort" : "mock"}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-content-primary" title={route.urlPattern}>
                          {route.urlPattern}
                        </span>
                        {route.resourceType && (
                          <span className="shrink-0 text-micro text-content-tertiary">
                            [{route.resourceType}]
                          </span>
                        )}
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label="移除规则"
                          type="button"
                          title="移除规则"
                          onClick={() => void onRemoveNetworkRoute(route.urlPattern)}
                        >
                          <XIcon className="size-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {!networkRequests.length ? (
                  <p className="py-4 text-center text-caption text-content-tertiary">
                    暂无网络请求记录。刷新页面后点击右上角刷新按钮查看。
                  </p>
                ) : (
                  <div className="space-y-0.5 font-mono text-meta">
                    {networkRequests.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center gap-2 rounded-tiny px-1.5 py-0.5 hover:bg-hover/60"
                      >
                        <span className="w-10 shrink-0 font-semibold text-content-secondary">
                          {req.method}
                        </span>
                        <span title={req.error ?? undefined} className={cn("w-8 shrink-0 tabular-nums", req.error ? "text-status-error" : statusTone(req.status))}>
                          {req.error ? "失败" : req.status ?? "…"}
                        </span>
                        <span className="w-12 shrink-0 truncate text-micro text-content-tertiary">
                          {req.resourceType}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-content-primary" title={req.url}>
                          {req.url}
                        </span>
                        {req.durationMs !== null && (
                          <span className="shrink-0 tabular-nums text-micro text-content-tertiary">
                            {req.durationMs}ms
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="diff">
          {!blocked && tab === "diff" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-line-subtle/60 px-2.5 py-1 text-meta">
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!connected || diffLoading}
                    onClick={() => void onCaptureDiffBaseline()}
                  >
                    <BookmarkCheckIcon className="size-3" />
                    {diffBaselineReady ? "更新基准" : "设为基准"}
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!connected || diffLoading || !diffBaselineReady}
                    onClick={() => void onRunDiffSnapshot()}
                  >
                    <FileDiffIcon className="size-3" />
                    结构 Diff
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!connected || diffLoading || !diffBaselineReady}
                    title={diffBaselineReady ? "与基准图逐像素对比" : "请先点击「设为基准」"}
                    onClick={() => void onRunDiffScreenshot()}
                  >
                    <ImageIcon className="size-3" />
                    视觉 Diff
                  </Button>
                </div>
                {(diffSnapshot || diffScreenshot) && (
                  <Button
                    size="xs"
                    variant="ghost"
                    type="button"
                    onClick={onSendDiffToChat}
                  >
                    <SendIcon className="size-3" />
                    发给 Agent
                  </Button>
                )}
              </div>

              <div className="sl-code-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2">
                {diffLoading && (
                  <div className="flex items-center gap-1.5 text-content-secondary">
                    <Loader2Icon className="size-3.5 animate-spin" />
                    <span>正在计算页面差异…</span>
                  </div>
                )}

                {!diffLoading && !diffSnapshot && !diffScreenshot && (
                  <p className="py-4 text-center text-caption text-content-tertiary">
                    先点击「设为基准」记录当前页面，操作页面或代码热更新后再运行「结构 Diff」或「视觉 Diff」查看精准变更。
                  </p>
                )}

                {diffSnapshot && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-meta text-content-secondary">
                      <span className="font-medium">无障碍树结构 Diff</span>
                      <span className="tabular-nums font-mono text-meta">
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
                      <div className="rounded-tiny border border-line-subtle bg-surface-panel p-2 font-mono text-meta">
                        {diffLines.map((line, idx) => (
                          <div
                            key={idx}
                            className={cn(
                              "whitespace-pre-wrap break-all",
                              line.startsWith("+")
                                ? "text-status-success"
                                : line.startsWith("-")
                                  ? "text-status-error"
                                  : "text-content-secondary",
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
                    <div className="flex items-center justify-between text-meta text-content-secondary">
                      <span className="font-medium">视觉像素 Diff</span>
                      <span className="tabular-nums font-mono text-meta">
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
                        className="max-h-44 rounded-tiny border border-line-subtle object-contain"
                      />
                    ) : diffScreenshot.raw ? (
                      <pre className="rounded-tiny border border-line-subtle bg-surface-panel p-2 font-mono text-meta whitespace-pre-wrap">
                        {diffScreenshot.raw}
                      </pre>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="diagnostics">
          {!blocked && tab === "diagnostics" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-line-subtle/60 px-2.5 py-1 text-meta">
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!connected || auditLoading}
                    onClick={() => void onRunA11y()}
                  >
                    <ShieldCheckIcon className="size-3" />
                    无障碍审计
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    type="button"
                    disabled={!connected || auditLoading}
                    onClick={() => void onRunVitals()}
                  >
                    <GaugeIcon className="size-3" />
                    Web Vitals
                  </Button>
                </div>
                {(a11yReport || vitalsReport) && (
                  <Button
                    size="xs"
                    variant="ghost"
                    type="button"
                    onClick={onSendDiagnosticsToChat}
                  >
                    <SendIcon className="size-3" />
                    发给 Agent 优化
                  </Button>
                )}
              </div>

              <div className="sl-code-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2">
                {auditLoading && (
                  <div className="flex items-center gap-1.5 text-content-secondary">
                    <Loader2Icon className="size-3.5 animate-spin" />
                    <span>正在执行页面诊断…</span>
                  </div>
                )}

                {!auditLoading && !a11yReport && !vitalsReport && (
                  <p className="py-4 text-center text-caption text-content-tertiary">
                    点击上方按钮运行离线 <code className="font-mono">axe-core</code> 无障碍合规检查或 Core Web Vitals 性能采样。
                  </p>
                )}

                {vitalsReport && (
                  <div className="space-y-1.5">
                    <div className="text-meta font-medium text-content-secondary">Core Web Vitals</div>
                    {vitalsReport.raw ? (
                      <pre className="overflow-x-auto rounded-tiny border border-line-subtle bg-surface-panel p-2 font-mono text-meta whitespace-pre-wrap text-content-primary">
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
                            className="rounded-control border border-line-subtle bg-surface-panel px-2 py-1.5 text-center"
                          >
                            <div className="text-micro text-content-tertiary">{label}</div>
                            <div
                              className={cn(
                                "mt-0.5 tabular-nums font-mono text-caption font-semibold",
                                val === null ? "text-content-tertiary" : vitalTone(metric, val),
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
                    <div className="flex items-center justify-between text-meta text-content-secondary">
                      <span className="font-medium">无障碍审计 (axe-core)</span>
                      <span className="tabular-nums font-mono text-meta text-content-tertiary">
                        {a11yReport.violations.length} 违规 · {a11yReport.incompleteCount} 待确认
                      </span>
                    </div>
                    {a11yReport.raw ? (
                      <pre className="overflow-x-auto rounded-tiny border border-line-subtle bg-surface-panel p-2 font-mono text-meta whitespace-pre-wrap text-content-primary">
                        {a11yReport.raw}
                      </pre>
                    ) : !a11yReport.violations.length ? (
                      <div className="flex items-center gap-1.5 rounded-control border border-line-subtle bg-surface-panel px-2.5 py-2 text-status-success">
                        <CheckCircle2Icon className="size-3.5" />
                        <span>未检测到无障碍违规项。</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {a11yReport.violations.map((v) => (
                          <div
                            key={v.id}
                            className="rounded-control border border-line-subtle bg-surface-panel px-2.5 py-1.5"
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "rounded-tiny px-1.5 py-0.5 font-mono text-micro uppercase",
                                  impactTone(v.impact),
                                )}
                              >
                                {v.impact}
                              </span>
                              <span className="font-mono font-medium text-content-primary">{v.id}</span>
                              <span className="ml-auto tabular-nums font-mono text-micro text-content-tertiary">
                                {v.nodesCount} 节点
                              </span>
                            </div>
                            {v.help && <p className="mt-1 text-meta text-content-secondary">{v.help}</p>}
                            {v.targets.length > 0 && (
                              <div className="mt-1 truncate font-mono text-micro text-content-tertiary">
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
        </TabsContent>
      </Tabs>
    </div>
  );
}
