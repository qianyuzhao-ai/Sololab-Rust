import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import {
  ChevronRightIcon,
  SettingsIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MoreHorizontalIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  TextCursorInputIcon,
  SquarePenIcon,
  FolderMinusIcon,
  RefreshCwIcon,
  UnplugIcon,
} from "lucide-react";
import {
  Button,
  CliBrandLogo,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  cn,
} from "@sololab/ui";
import type { WorkspaceProject } from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

export interface SidebarProps {
  open: boolean;
  inspectorOpen: boolean;
  onToggleOpen: () => void;
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: SessionViewModel[];
  activeSessionId: string | null;
  onStartNewChat: () => void;
  onPickWorkspace: () => void;
  onAddWorkspacePath: (path: string) => Promise<unknown>;
  onRemoveWorkspace: (workspaceId: string) => void;
  onCreateSession: (workspaceId: string) => void;
  onSelectSession: (sessionId: string | null) => void;
  onRefresh: () => void;
  syncing: boolean;
  syncError: string;
  onDisconnectSession: (sessionId: string) => void;
  onSettings: () => void;
}

const WIDTH_KEY = "sololab-sidebar-width";
const DEFAULT_WIDTH = 248;
const MIN_WIDTH = 200;
const MAX_WIDTH = 420;

function useSidebarWidth(inspectorOpen: boolean) {
  const [preferred, setPreferred] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : DEFAULT_WIDTH;
  });
  const [viewport, setViewport] = useState(window.innerWidth);
  const [drag, setDrag] = useState<{ pointer: number; offset: number } | null>(
    null,
  );
  useEffect(() => {
    const update = () => setViewport(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Reserve room for the composer and the inspector without losing the saved width.
  const available = viewport - 380 - (inspectorOpen ? 320 : 0);
  const max = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, available));
  const width = Math.min(preferred, max);
  function resize(value: number, persist: boolean) {
    const next = Math.max(MIN_WIDTH, Math.min(max, Math.round(value)));
    setPreferred(next);
    if (persist) localStorage.setItem(WIDTH_KEY, String(next));
  }

  const handle = (
    <div
      role="separator"
      aria-label="调整左侧栏宽度"
      aria-orientation="vertical"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} 像素`}
      tabIndex={0}
      title="拖动调整宽度，双击恢复默认宽度"
      className="sl-sidebar-resizer"
      data-dragging={!!drag}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ pointer: event.pointerId, offset: event.clientX - width });
      }}
      onPointerMove={(event) => {
        if (drag?.pointer === event.pointerId)
          resize(event.clientX - drag.offset, false);
      }}
      onPointerUp={(event) => {
        if (drag?.pointer === event.pointerId) {
          resize(event.clientX - drag.offset, true);
          setDrag(null);
        }
      }}
      onLostPointerCapture={() => setDrag(null)}
      onDoubleClick={() => resize(DEFAULT_WIDTH, true)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 8;
        const targets: Record<string, number> = {
          ArrowLeft: width - step,
          ArrowRight: width + step,
          Home: MIN_WIDTH,
          End: max,
          Enter: DEFAULT_WIDTH,
        };
        const next = targets[event.key];
        if (next === undefined) return;
        event.preventDefault();
        resize(next, true);
      }}
    />
  );
  return { width, handle };
}

function GroupToggle({
  label,
  expanded,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <h2 className="h-full flex-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex h-full w-full cursor-pointer items-center gap-1 rounded-md pl-2.5 text-xs font-medium text-oreo-tertiary hover:text-foreground"
      >
        {label}
        {!expanded && (
          <ChevronRightIcon
            aria-hidden="true"
            className="size-3"
            strokeWidth={1.75}
          />
        )}
      </button>
    </h2>
  );
}

export function Sidebar({
  open,
  inspectorOpen,
  onToggleOpen,
  workspaces,
  activeWorkspaceId,
  sessions,
  activeSessionId,
  onStartNewChat,
  onPickWorkspace,
  onAddWorkspacePath,
  onRemoveWorkspace,
  onCreateSession,
  onSelectSession,
  onDisconnectSession,
  onRefresh,
  syncing,
  syncError,
  onSettings,
}: SidebarProps) {
  const [showPathInput, setShowPathInput] = useState(false);
  const [manualPath, setManualPath] = useState("");

  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const { width, handle } = useSidebarWidth(inspectorOpen);
  const ToggleIcon = open ? PanelLeftCloseIcon : PanelLeftOpenIcon;
  const recent = sessions.filter((session) => session.workspaceId === null);
  const isNewChatActive = !activeSessionId && !activeWorkspaceId;
  function renderSession(session: SessionViewModel) {
    const selected = session.id === activeSessionId;
    const waiting = session.pendingPermissions.length > 0;
    return (
      <div
        key={session.id}
        className={cn(
          "group/session relative rounded-lg",
          selected ? "bg-oreo-subtle" : "hover:bg-oreo-hover",
        )}
      >
        <button
          type="button"
          aria-label={session.title}
          aria-current={selected || undefined}
          title={session.title + "\n" + session.cwd}
          onClick={() => onSelectSession(session.id)}
          className={cn(
            "flex h-[31px] w-full cursor-pointer items-center gap-[9px] pr-8 text-left text-[12.5px]",
            session.workspaceId ? "pl-[33px]" : "pl-3",
            selected
              ? "font-medium text-foreground"
              : "text-oreo-secondary hover:text-foreground",
          )}
        >
          <CliBrandLogo provider={session.provider} size={14} />
          <span className="truncate">{session.title}</span>
          {(waiting || session.runningTurn || session.live) && (
            <span
              title={
                waiting
                  ? "等待权限审批"
                  : session.runningTurn
                    ? "执行中"
                    : "ACP 在线"
              }
              className={cn(
                "absolute right-[13px] size-1.5 rounded-full group-hover/session:hidden group-focus-within/session:hidden",
                waiting
                  ? "bg-status-warning"
                  : session.runningTurn
                    ? "bg-status-progress"
                    : "bg-status-success",
              )}
            />
          )}
        </button>
        {session.live &&
          !session.runningTurn &&
          !waiting &&
          typeof session.provider === "string" && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`断开会话 ${session.title}`}
              title="断开连接，保留 CLI 中的历史"
              className="absolute top-1 right-1 size-6 opacity-0 group-hover/session:opacity-100 group-focus-within/session:opacity-100"
              onClick={() => onDisconnectSession(session.id)}
            >
              <UnplugIcon className="size-3" />
            </Button>
          )}
      </div>
    );
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualPath.trim()) return;
    const added = await onAddWorkspacePath(manualPath);
    if (added) {
      setManualPath("");
      setShowPathInput(false);
    }
  };

  return (
    <>
      <Button
        aria-label={open ? "收起左侧栏" : "展开左侧栏"}
        aria-expanded={open}
        aria-controls="workspace-sidebar"
        className="sl-sidebar-toggle absolute top-2 z-20 size-7 rounded-[7px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
        onClick={onToggleOpen}
        size="icon-sm"
        title={open ? "收起侧栏" : "展开侧栏"}
        type="button"
        variant="ghost"
      >
        <ToggleIcon className="size-[15px]" strokeWidth={1.75} />
      </Button>
      <aside
        id="workspace-sidebar"
        inert={!open}
        style={{ "--sidebar-width": `${width}px` } as CSSProperties}
        className="sl-sidebar relative flex h-full shrink-0 flex-col justify-between border-r border-oreo-border-subtle bg-oreo-elevated px-3 pt-2 pb-3 select-none"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
          <div className="mb-1 h-7 shrink-0" data-tauri-drag-region />
          <nav aria-label="主导航" className="flex shrink-0 flex-col gap-[3px]">
            <button
              className={cn(
                "flex h-[34px] w-full cursor-pointer items-center justify-between rounded-oreo-control px-2.5 text-[13px] transition-colors",
                isNewChatActive
                  ? "bg-oreo-subtle font-medium text-foreground"
                  : "font-medium text-foreground hover:bg-oreo-hover hover:text-foreground",
              )}
              onClick={onStartNewChat}
              type="button"
            >
              <span className="inline-flex items-center gap-[9px]">
                <SquarePenIcon className="size-[15px]" strokeWidth={1.75} />
                <span>新聊天</span>
              </span>
            </button>
          </nav>

          {/* Scrollable Projects & Recent Sections */}
          <div className="sl-code-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            {/* Projects Section (Figma: 项目 +) */}
            <section className="flex flex-col gap-0.5">
              <div className="flex h-7 items-center pr-2.5">
                <GroupToggle
                  label="项目"
                  expanded={projectsOpen}
                  onToggle={() => setProjectsOpen(!projectsOpen)}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      aria-label="添加本地项目"
                      className="size-5 rounded-[5px] text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
                      size="icon-xs"
                      title="添加本地项目"
                      type="button"
                      variant="ghost"
                    >
                      <FolderPlusIcon className="size-4" strokeWidth={1.75} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-48">
                    <DropdownMenuItem
                      onClick={() => {
                        setProjectsOpen(true);
                        onPickWorkspace();
                      }}
                    >
                      <FolderOpenIcon className="size-4" />
                      <span>打开项目文件夹…</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setProjectsOpen(true);
                        setShowPathInput(!projectsOpen || !showPathInput);
                      }}
                    >
                      <TextCursorInputIcon className="size-4" />
                      <span>手动输入路径</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {projectsOpen && showPathInput ? (
                <form
                  className="flex items-center gap-1.5 py-1"
                  onSubmit={handleManualSubmit}
                >
                  <Input
                    aria-label="本地仓库绝对路径"
                    className="h-7 flex-1 text-xs"
                    onChange={(e) => setManualPath(e.target.value)}
                    placeholder="/Users/.../repo"
                    value={manualPath}
                  />
                  <Button
                    className="h-7 px-2.5 text-xs"
                    size="sm"
                    type="submit"
                  >
                    添加
                  </Button>
                </form>
              ) : null}

              {projectsOpen && !workspaces.length && (
                <button
                  className="h-11 cursor-pointer rounded-lg border border-dashed border-oreo-border text-[13px] text-oreo-secondary hover:bg-oreo-hover"
                  onClick={onPickWorkspace}
                >
                  ＋ 添加本地项目
                </button>
              )}
              {projectsOpen &&
                workspaces.map((ws) => (
                  <div key={ws.id} className="flex flex-col gap-0.5">
                    <div className="group flex h-[34px] items-center gap-1 rounded-lg pr-1.5 pl-2.5 hover:bg-oreo-subtle focus-within:bg-oreo-subtle">
                      <button
                        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-[13px] font-medium"
                        title={ws.rootPath}
                        aria-expanded={!collapsed[ws.id]}
                        onClick={() => {
                          if (collapsed[ws.id]) onRefresh();
                          setCollapsed((prev) => ({
                            ...prev,
                            [ws.id]: !prev[ws.id],
                          }));
                        }}
                      >
                        {collapsed[ws.id] ? (
                          <FolderIcon
                            className="size-[15px] shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <FolderOpenIcon
                            className="size-[15px] shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{ws.name}</span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            aria-label={`项目 ${ws.name} 操作`}
                            className="size-[22px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100"
                            variant="ghost"
                            size="icon-xs"
                          >
                            <MoreHorizontalIcon />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                              if (
                                window.confirm(
                                  `移除「${ws.name}」？会话将移至最近，CLI 历史和本地文件都会保留。`,
                                )
                              )
                                onRemoveWorkspace(ws.id);
                            }}
                          >
                            <FolderMinusIcon />
                            移除工作区
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button
                        aria-label={`在 ${ws.name} 中新聊天`}
                        title="新聊天"
                        className="size-[23px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-oreo-surface"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => {
                          setCollapsed((prev) => ({ ...prev, [ws.id]: false }));
                          onCreateSession(ws.id);
                        }}
                      >
                        <SquarePenIcon strokeWidth={1.75} />
                      </Button>
                    </div>
                    {!collapsed[ws.id] &&
                      sessions
                        .filter((s) => s.workspaceId === ws.id)
                        .map(renderSession)}
                  </div>
                ))}
            </section>
            <section className="flex flex-col gap-0.5">
              <div className="flex h-7 items-center pr-2.5 text-oreo-tertiary">
                <GroupToggle
                  label="最近"
                  expanded={recentOpen}
                  onToggle={() => setRecentOpen(!recentOpen)}
                />
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="ml-auto"
                  aria-label="同步 CLI 会话"
                  title={syncError || "同步 CLI 会话"}
                  disabled={syncing}
                  onClick={onRefresh}
                >
                  <RefreshCwIcon
                    className={cn(
                      "size-3.5",
                      syncing && "motion-safe:animate-spin",
                      syncError && "text-status-warning",
                    )}
                  />
                </Button>
              </div>
              {recentOpen && syncError && (
                <button
                  className="px-3 py-1 text-left text-xs text-status-warning"
                  title={syncError}
                  onClick={onRefresh}
                >
                  部分 CLI 同步失败，点击重试
                </button>
              )}
              {recentOpen &&
                (recent.length ? (
                  recent.map(renderSession)
                ) : (
                  <span className="px-3 py-1 text-xs text-oreo-tertiary">
                    {syncing ? "正在同步…" : "暂无会话"}
                  </span>
                ))}
            </section>
          </div>
        </div>
        <button
          onClick={onSettings}
          className="mt-3 flex h-[34px] shrink-0 cursor-pointer items-center gap-[9px] rounded-lg px-2.5 text-[13px] font-medium hover:bg-oreo-subtle"
        >
          <SettingsIcon
            className="size-4 text-oreo-secondary"
            strokeWidth={1.75}
          />
          设置
        </button>
        {handle}
      </aside>
    </>
  );
}
