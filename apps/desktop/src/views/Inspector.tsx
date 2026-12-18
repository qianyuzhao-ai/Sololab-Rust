import { lazy, Suspense, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  ChevronDownIcon,
  FileDiffIcon,
  LogsIcon,
  GlobeIcon,
  Maximize2Icon,
  Minimize2Icon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  ShapesIcon,
  ShieldAlertIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import {
  Badge,
  Button,
  PermissionApprovalCard,
  UnifiedDiffViewer,
  cn,
  type TerminalLiveOutput,
} from "@sololab/ui";
import type {
  FileChangeRecord,
  PendingPermissionRequest,
  PromptAttachment,
  WorkspaceProject,
} from "@sololab/shared-types";
import type {
  InspectorTab,
  InspectorView,
  RemoteBrowserTab,
} from "../stores/workbenchStore";
import { readSearchEngine } from "../bridge/browserAddress";
import { BrowserPane } from "./BrowserPane";
import { usePaneWidth } from "./usePaneWidth";

const TerminalPane = lazy(() => import("./TerminalPane"));
const CanvasPane = lazy(() => import("./canvas/CanvasPane"));

interface ContentProps {
  projects: WorkspaceProject[];
  onProject: (id?: string | null) => void;
  canvasSessionId?: string;
  activeWorkspaceId: string | null;
  activeWorkspaceName: string | null;
  onSyncBrowserTabs: (
    tabs: RemoteBrowserTab[],
    options?: { resetBindings?: boolean; focusActive?: boolean; isolated?: boolean },
  ) => void;
  onNewBrowserTab: () => void;
  onInsertIntoChat: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
  onSelectView: (view: InspectorView, browserUrl?: string) => void;
  pendingPermissions: PendingPermissionRequest[];
  fileChanges: FileChangeRecord[];
  terminals: Record<string, TerminalLiveOutput>;
  rollingBackIds: Record<string, boolean>;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onRollbackChange: (sessionId: string, changeId: string) => void;
}

export interface InspectorProps extends ContentProps {
  open: boolean;
  tabs: InspectorTab[];
  activeTabId: number;
  onSelectTab: (id: number) => void;
  onNewTab: () => void;
  onCloseTab: (id: number) => void;
}

export function Inspector({
  open,
  tabs,
  activeTabId,
  onSelectTab,
  onNewTab,
  onCloseTab,
  ...content
}: InspectorProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(468);
  const { width, handle } = usePaneWidth("right", available);

  useLayoutEffect(() => {
    const area = pane.current?.parentElement;
    if (!open || !area) {
      setFullscreen(false);
      return;
    }
    const measure = () => setAvailable(area.clientWidth - 380);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [open]);

  const tabStrip = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const strip = tabStrip.current;
    if (!open || !strip) return;
    const measure = () => setOverflow(strip.scrollWidth > strip.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    measure();
    return () => observer.disconnect();
  }, [open, tabs]);

  const activeRef = useRef<HTMLDivElement>(null);
  const closeRemoteTabRef = useRef<((browserTabId: string) => void) | null>(null);
  const browserTabs = tabs.filter((t) => t.view === "browser");
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isBrowserActive = open && activeTab?.view === "browser";
  const views = {
    launcher: { label: "新标签页", icon: null, badge: 0 },
    terminal: { label: "终端", icon: TerminalSquareIcon, badge: 0 },
    output: { label: "命令输出", icon: LogsIcon, badge: Object.keys(content.terminals).length },
    browser: { label: "浏览器", icon: GlobeIcon, badge: 0 },
    canvas: { label: "画布", icon: ShapesIcon, badge: 0 },
    diffs: { label: "变更审查", icon: FileDiffIcon, badge: content.fileChanges.length },
    permissions: { label: "审批", icon: ShieldAlertIcon, badge: content.pendingPermissions.length },
  };

  function handleCloseTab(id: number) {
    const target = tabs.find((t) => t.id === id);
    if (
      target?.view === "browser" &&
      target.browserTabId &&
      browserTabs.length > 1
    ) {
      closeRemoteTabRef.current?.(target.browserTabId);
    }
    onCloseTab(id);
  }

  useLayoutEffect(() => {
    if (open) activeRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeTabId, open, fullscreen, tabs, width]);

  return (
    <aside
      ref={pane}
      data-fullscreen={fullscreen}
      style={{ width: fullscreen ? "100%" : width }}
      className={cn(
        open ? "flex" : "hidden",
        "sl-inspector relative h-full min-w-[320px] flex-col bg-oreo-base",
        !fullscreen && "border-l border-oreo-border-subtle",
      )}
    >
      {!fullscreen && handle}
      {/* Extension Tab Bar (Figma: 02 · 基础框架 三栏扩展工作台) */}
      <div
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle px-3 pb-[3px]"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-1">
          <div
            ref={tabStrip}
            className="flex min-w-0 items-center gap-1 overflow-x-auto"
            onWheel={(event) => {
              if (overflow && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
            }}
          >
            {tabs.map(({ id, view, terminalNumber, browserTitle }) => {
              const active = id === activeTabId;
              const { label: title, icon: Icon, badge } = views[view];
              const label = terminalNumber ? `${title} ${terminalNumber}` : browserTitle || title;
              return (
                <div
                  key={id}
                  ref={active ? activeRef : null}
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center rounded-oreo-control border pr-1 text-xs font-medium transition-colors",
                    active
                      ? "border-oreo-border-subtle bg-oreo-elevated text-foreground"
                      : "border-transparent text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                  )}
                >
                  <button
                    title={label}
                    aria-pressed={active}
                    className="inline-flex h-full cursor-pointer items-center gap-1.5 whitespace-nowrap pr-1.5 pl-2"
                    onClick={() => onSelectTab(id)}
                    type="button"
                  >
                    {Icon && (
                      <Icon
                        className={cn("size-[13px]", view === "permissions" && badge > 0 && "text-status-warning")}
                        strokeWidth={1.75}
                      />
                    )}
                    <span className="max-w-36 truncate">{label}</span>
                    {badge > 0 && (
                      <span className="font-mono text-[10.5px] text-oreo-tertiary">{badge}</span>
                    )}
                  </button>
                  <button
                    aria-label={`关闭${label}`}
                    className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
                    onClick={() => handleCloseTab(id)}
                    type="button"
                  >
                    <XIcon className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
          {overflow && (
            <label title="所有标签页" className="relative grid size-7 shrink-0 place-items-center rounded-md text-oreo-secondary hover:bg-oreo-subtle">
              <ChevronDownIcon className="size-4" />
              <select
                aria-label="所有标签页"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                value={activeTabId}
                onChange={(event) => onSelectTab(Number(event.target.value))}
              >
                {tabs.map((tab, index) => (
                  <option key={tab.id} value={tab.id}>
                    {index + 1}. {tab.browserTitle || views[tab.view].label}
                    {tab.browserUrl ? ` · ${tab.browserUrl}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            aria-label="打开新标签页"
            className="size-7 shrink-0 rounded-oreo-control text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
            onClick={onNewTab}
            size="icon-sm"
            title="新标签页"
            type="button"
            variant="ghost"
          >
            <PlusIcon className="size-3.5" strokeWidth={1.75} />
          </Button>
        </div>

        <Button
          aria-label={fullscreen ? "退出右栏全屏" : "右栏全屏"}
          className="size-6 shrink-0 rounded-[6px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
          onClick={() => setFullscreen((v) => !v)}
          size="icon-xs"
          title={fullscreen ? "退出右栏全屏" : "右栏全屏"}
          type="button"
          variant="ghost"
        >
          {fullscreen ? (
            <Minimize2Icon className="size-[13px]" strokeWidth={1.75} />
          ) : (
            <Maximize2Icon className="size-[13px]" strokeWidth={1.75} />
          )}
        </Button>
      </div>

      {tabs
        .filter((tab) => tab.view !== "browser")
        .map((tab) => (
          <InspectorContent
            key={tab.id}
            active={open && tab.id === activeTabId}
            item={tab}
            {...content}
            onInsertIntoChat={tab.view === "canvas" ? (payload) => {
              setFullscreen(false);
              content.onInsertIntoChat(payload);
            } : content.onInsertIntoChat}
          />
        ))}

      {browserTabs.length > 0 && (
        <div
          className={cn(
            "min-h-0 flex-1 flex-col",
            isBrowserActive ? "flex" : "hidden",
          )}
        >
          <BrowserPane
            active={isBrowserActive}
            activeTab={activeTab?.view === "browser" ? activeTab : null}
            browserTabCount={browserTabs.length}
            workspaceId={content.activeWorkspaceId}
            workspaceName={content.activeWorkspaceName}
            key={content.activeWorkspaceId ?? "default"}
            onSyncTabs={content.onSyncBrowserTabs}
            onNewBrowserTab={content.onNewBrowserTab}
            onInsertIntoChat={content.onInsertIntoChat}
            registerCloseTab={(fn) => {
              closeRemoteTabRef.current = fn;
            }}
          />
        </div>
      )}
    </aside>
  );
}

function InspectorContent({
  projects,
  onProject,
  active,
  activeWorkspaceId,
  canvasSessionId,
  onInsertIntoChat,
  item,
  onSelectView,
  pendingPermissions,
  fileChanges,
  terminals,
  rollingBackIds,
  onResolvePermission,
  onRollbackChange,
}: ContentProps & { active: boolean; item: InspectorTab }) {
  const { view: tab, focusId } = item;
  const [launcherQuery, setLauncherQuery] = useState("");
  const terminalList = Object.values(terminals);
  const totalAdditions = fileChanges.reduce((acc, c) => acc + c.additions, 0);
  const totalDeletions = fileChanges.reduce((acc, c) => acc + c.deletions, 0);

  const handleOmniboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    const raw = launcherQuery.trim();
    if (!raw) return;

    setLauncherQuery("");
    onSelectView("browser", raw);
  };

  const filteredFileChanges = !focusId && launcherQuery.trim()
    ? fileChanges.filter((c) =>
        c.filePath.toLowerCase().includes(launcherQuery.trim().toLowerCase()),
      )
    : fileChanges;

  return (
    <div className={cn("sl-code-scroll min-h-0 flex-1 flex-col overflow-y-auto", active ? "flex" : "hidden")}>
      {tab === "launcher" ? (
        /* New Tab Body (Figma: Search or URL Omnibox + "打开" Launcher Cards) */
        <div className="flex flex-1 flex-col gap-7 px-9 pt-[112px] pb-12">
          <form onSubmit={handleOmniboxSubmit}>
            <div className="flex h-[42px] w-full items-center gap-2.5 rounded-[22px] border border-oreo-border bg-oreo-elevated px-4 transition-colors focus-within:border-oreo-border-focus/50">
              <SearchIcon
                className="size-[15px] shrink-0 text-oreo-tertiary"
                strokeWidth={1.75}
              />
              <input
                aria-label={`在 ${readSearchEngine()} 中搜索或输入网址`}
                className="w-full min-w-0 border-none bg-transparent text-[13px] text-foreground placeholder:text-oreo-tertiary outline-none"
                onChange={(e) => setLauncherQuery(e.target.value)}
                placeholder={`在 ${readSearchEngine()} 中搜索或输入网址`}
                type="text"
                value={launcherQuery}
              />
            </div>
          </form>

          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[12.5px] font-medium text-oreo-secondary">
                打开
              </span>
              <MoreHorizontalIcon className="size-3.5 text-oreo-tertiary" />
            </div>

            <div className="flex flex-wrap items-start gap-3">
              {[
                {
                  id: "terminal" as const,
                  icon: TerminalSquareIcon,
                  title: "终端",
                  count: 0,
                },
                {
                  id: "browser" as const,
                  icon: GlobeIcon,
                  title: "浏览器",
                  count: 0,
                },
                {
                  id: "canvas" as const,
                  icon: ShapesIcon,
                  title: "画布",
                  count: 0,
                },
                {
                  id: "diffs" as const,
                  icon: FileDiffIcon,
                  title: "变更审查",
                  count: fileChanges.length,
                },
                ...(terminalList.length > 0
                  ? [{
                      id: "output" as const,
                      icon: LogsIcon,
                      title: "命令输出",
                      count: terminalList.length,
                    }]
                  : []),
                ...(pendingPermissions.length > 0
                  ? [
                      {
                        id: "permissions" as const,
                        icon: ShieldAlertIcon,
                        title: "权限队列",
                        count: pendingPermissions.length,
                      },
                    ]
                  : []),
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    className="group flex h-[86px] w-[116px] cursor-pointer flex-col items-start justify-between rounded-[14px] border border-oreo-border-subtle bg-oreo-elevated p-3.5 text-left transition-colors hover:border-oreo-border hover:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                    key={card.id}
                    onClick={() => onSelectView(card.id)}
                    type="button"
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon
                        className="size-4 text-oreo-secondary transition-colors group-hover:text-foreground"
                        strokeWidth={1.75}
                      />
                      {card.count > 0 ? (
                        <span className="tabular-nums font-mono text-[10.5px] text-oreo-tertiary">
                          {card.count}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[13px] font-medium text-foreground">
                      {card.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : tab === "canvas" ? (
        <Suspense fallback={<div className="p-4 text-xs text-oreo-secondary">正在打开画布…</div>}>
          <CanvasPane
            projects={projects}
            onProject={onProject}
            key={activeWorkspaceId ?? "standalone"}
            active={active}
            sessionId={canvasSessionId}
            workspaceId={activeWorkspaceId}
            onInsertIntoChat={onInsertIntoChat}
          />
        </Suspense>
      ) : tab === "diffs" ? (
        <div className="flex flex-col gap-3 p-4">
          {fileChanges.length === 0 ? (
            <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
              当前会话尚无文件变更快照。点击主对话区中的文件变更条「在右栏查看变更」，将在此处定位并展开完整 Unified Diff。
            </div>
          ) : (
            <>
              <div className="tabular-nums flex items-center justify-between px-0.5 text-xs text-oreo-secondary">
                <span>
                  本轮涉及 {filteredFileChanges.length} 个文件变更
                </span>
                <span className="font-mono">
                  <span className="text-status-success">
                    +{totalAdditions}
                  </span>{" "}
                  /{" "}
                  <span className="text-status-error">-{totalDeletions}</span>
                </span>
              </div>

              {filteredFileChanges.map((change, idx) => (
                <UnifiedDiffViewer
                  change={change}
                  defaultExpanded={
                    change.id === focusId || idx === 0
                  }
                  focused={change.id === focusId}
                  key={change.id}
                  onRollback={onRollbackChange}
                  rollingBack={Boolean(rollingBackIds[change.id])}
                />
              ))}
            </>
          )}
        </div>
      ) : tab === "terminal" ? (
        <Suspense fallback={<div className="p-4 text-xs text-oreo-secondary">正在加载终端…</div>}>
          <TerminalPane active={active} workspaceId={item.workspaceId ?? null} />
        </Suspense>
      ) : tab === "output" ? (
        <div className="flex flex-col gap-3 p-4">
          {terminalList.length === 0 ? (
            <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
              当前会话尚无运行或已完成的命令终端流。
            </div>
          ) : (
            terminalList.map((term) => {
              const isFocused = term.terminalId === focusId;
              const exitCode = term.exitStatus?.exitCode;
              return (
                <div
                  className={cn(
                    "overflow-hidden rounded-oreo-card-md border border-oreo-border-subtle bg-oreo-elevated p-1",
                    isFocused && "sl-diff-focused",
                  )}
                  key={term.terminalId}
                >
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                    <code className="truncate font-mono text-xs font-medium text-foreground">
                      $ {term.command}
                    </code>
                    <Badge
                      className="h-[18px] px-1.5 font-mono text-[10px]"
                      variant={
                        exitCode === 0
                          ? "mint"
                          : exitCode === undefined || exitCode === null
                            ? "progress"
                            : "destructive"
                      }
                    >
                      {exitCode !== undefined && exitCode !== null
                        ? `exit ${exitCode}`
                        : "running"}
                    </Badge>
                  </div>
                  <pre className="sl-code-scroll m-0 max-h-[420px] overflow-auto rounded-oreo-card-sm border border-oreo-border-subtle bg-[#141416] p-3 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap text-zinc-200">
                    {term.output}
                  </pre>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4">
          {pendingPermissions.length === 0 ? (
            <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
              当前没有待处理的权限审批请求。
            </div>
          ) : (
            pendingPermissions.map((req) => (
              <PermissionApprovalCard
                compact
                key={req.approvalId}
                onSelectOption={onResolvePermission}
                request={req}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
