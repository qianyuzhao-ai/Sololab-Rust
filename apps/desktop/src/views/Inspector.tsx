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
  ShapesIcon,
  ShieldAlertIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import {
  Badge,
  Button,
  NativeSelect,
  SearchField,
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
        "sl-inspector relative h-full min-w-80 flex-col bg-surface-base",
        !fullscreen && "border-l border-line-subtle",
      )}
    >
      {!fullscreen && handle}
      {/* Extension Tab Bar (Figma: 02 · 基础框架 三栏扩展工作台) */}
      <div
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line-subtle px-3 pb-1"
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
                    "inline-flex h-7 shrink-0 items-center rounded-control border pr-1 text-caption font-medium transition-colors",
                    active
                      ? "border-focus/15 bg-selected text-selected-content"
                      : "border-transparent text-content-secondary hover:bg-hover hover:text-content-primary",
                  )}
                >
                  <Button
                    variant="ghost"
                    size="xs"
                    title={label}
                    aria-pressed={active}
                    onClick={() => onSelectTab(id)}
                    type="button"
                  >
                    {Icon && (
                      <Icon
                        className={cn("size-3.25", view === "permissions" && badge > 0 && "text-status-warning")}
                        strokeWidth={1.75}
                      />
                    )}
                    <span className="max-w-36 truncate">{label}</span>
                    {badge > 0 && (
                      <span className="font-mono text-meta text-content-tertiary">{badge}</span>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`关闭${label}`}
                    onClick={() => handleCloseTab(id)}
                    type="button"
                  >
                    <XIcon className="size-3" />
                  </Button>
                </div>
              );
            })}
          </div>
          {overflow && (
            <label title="所有标签页" className="relative grid has-focus-visible:outline-2 has-focus-visible:outline-focus size-7 shrink-0 place-items-center rounded-control text-content-secondary hover:bg-surface-muted">
              <ChevronDownIcon className="size-4" />
              <NativeSelect
                variant="overlay"
                aria-label="所有标签页"
                value={activeTabId}
                onChange={(event) => onSelectTab(Number(event.target.value))}
              >
                {tabs.map((tab, index) => (
                  <option key={tab.id} value={tab.id}>
                    {index + 1}. {tab.browserTitle || views[tab.view].label}
                    {tab.browserUrl ? ` · ${tab.browserUrl}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <Button
            aria-label="打开新标签页"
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
          onClick={() => setFullscreen((v) => !v)}
          size="icon-xs"
          title={fullscreen ? "退出右栏全屏" : "右栏全屏"}
          type="button"
          variant="ghost"
        >
          {fullscreen ? (
            <Minimize2Icon className="size-3.25" strokeWidth={1.75} />
          ) : (
            <Maximize2Icon className="size-3.25" strokeWidth={1.75} />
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
        <div className="flex flex-1 flex-col gap-7 px-9 pt-28 pb-12">
          <form onSubmit={handleOmniboxSubmit}>
            <SearchField
              aria-label={`在 ${readSearchEngine()} 中搜索或输入网址`}
              fieldSize="lg"
              placeholder={`在 ${readSearchEngine()} 中搜索或输入网址`}
              value={launcherQuery}
              onValueChange={setLauncherQuery}
            />
          </form>

          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-ui font-medium text-content-secondary">
                打开
              </span>
              <MoreHorizontalIcon className="size-3.5 text-content-tertiary" />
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
                  <Button
                    variant="secondary"
                    size="tile"
                    key={card.id}
                    onClick={() => onSelectView(card.id)}
                    type="button"
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon
                        className="size-4 text-content-secondary transition-colors group-hover:text-content-primary"
                        strokeWidth={1.75}
                      />
                      {card.count > 0 ? (
                        <span className="tabular-nums font-mono text-meta text-content-tertiary">
                          {card.count}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-ui font-medium text-content-primary">
                      {card.title}
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>
        </div>
      ) : tab === "canvas" ? (
        <Suspense fallback={<div className="p-4 text-caption text-content-secondary">正在打开画布…</div>}>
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
            <div className="rounded-card border border-dashed border-line p-4 text-caption leading-relaxed text-content-secondary">
              当前会话尚无文件变更快照。点击主对话区中的文件变更条「在右栏查看变更」，将在此处定位并展开完整 Unified Diff。
            </div>
          ) : (
            <>
              <div className="tabular-nums flex items-center justify-between px-0.5 text-caption text-content-secondary">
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
        <Suspense fallback={<div className="p-4 text-caption text-content-secondary">正在加载终端…</div>}>
          <TerminalPane active={active} workspaceId={item.workspaceId ?? null} />
        </Suspense>
      ) : tab === "output" ? (
        <div className="flex flex-col gap-3 p-4">
          {terminalList.length === 0 ? (
            <div className="rounded-card border border-dashed border-line p-4 text-caption leading-relaxed text-content-secondary">
              当前会话尚无运行或已完成的命令终端流。
            </div>
          ) : (
            terminalList.map((term) => {
              const isFocused = term.terminalId === focusId;
              const exitCode = term.exitStatus?.exitCode;
              return (
                <div
                  className={cn(
                    "overflow-hidden rounded-panel border border-line-subtle bg-surface-panel p-1",
                    isFocused && "sl-diff-focused",
                  )}
                  key={term.terminalId}
                >
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                    <code className="truncate font-mono text-caption font-medium text-content-primary">
                      $ {term.command}
                    </code>
                    <Badge
                      size="sm"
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
                  <pre className="sl-code-scroll m-0 max-h-105 overflow-auto rounded-card border border-line-subtle bg-surface-terminal p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap text-content-terminal">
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
            <div className="rounded-card border border-dashed border-line p-4 text-caption leading-relaxed text-content-secondary">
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
