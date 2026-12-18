import { usePaneWidth } from "./usePaneWidth";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArchiveIcon,
  ChevronRightIcon,
  ScissorsIcon,
  SettingsIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  MoreHorizontalIcon,
  NotebookPenIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PinIcon,
  PinOffIcon,
  TextCursorInputIcon,
  ShapesIcon,
  SquarePenIcon,
  XIcon,
  RefreshCwIcon,
  CopyIcon,
  EyeIcon,
  ListIcon,
  Trash2Icon,
} from "lucide-react";
import {
  binding,
  Button,
  CliBrandLogo,
  DropdownMenu,
  DropdownMenuContent,
  ActionMenu,
  formatKeys,
  getKeys,
  MenuItems,
  NativeMenuContext,
  subscribeKeys,
  type MenuEntry,
  DropdownMenuTrigger,
  Input,
  ScrollShadow,
  cn,
} from "@sololab/ui";
import type { WorkspaceProject } from "@sololab/shared-types";
import { canArchive, sessionKey } from "../stores/sessionArchive";
import type { SessionViewModel } from "../stores/workbenchStore";

export interface SidebarProps {
  open: boolean;
  inspectorOpen: boolean;
  onToggleOpen: () => void;
  workspaces: WorkspaceProject[];
  sessions: SessionViewModel[];
  archivedSessions: SessionViewModel[];
  archiveBusy: boolean;
  onArchive: (ids: string[]) => void;
  activeSessionId: string | null;
  onStartNewChat: () => void;
  notesNav?: ReactNode;
  onOpenNotes: () => void;
  onOpenBrowser: () => void;
  onPickWorkspace: () => void;
  onAddWorkspacePath: (path: string) => Promise<unknown>;
  onRequestArchiveWorkspace: (workspace: WorkspaceProject) => void;
  onRequestRemoveWorkspace: (workspace: WorkspaceProject) => void;
  onCreateSession: (workspaceId: string) => void;
  onRenameSession: (session: SessionViewModel) => void;
  onSelectSession: (sessionId: string | null) => void;
  onRefresh: () => void;
  syncing: boolean;
  syncError: string;
  onSettings: () => void;
  onScreenshot?: () => void;
  settingsNav?: ReactNode;
}

const PINS_KEY = "sololab-sidebar-pins";

function sessionPinKey(session: SessionViewModel) {
  return sessionKey(session.provider, session.acpSessionId);
}

function readPins(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]");
    if (Array.isArray(saved))
      return new Set(saved.filter((id) => typeof id === "string"));
  } catch {
    // Ignore invalid sidebar preferences.
  }
  return new Set();
}

function useSidebarWidth(inspectorOpen: boolean) {
  const [viewport, setViewport] = useState(window.innerWidth);
  useEffect(() => {
    const update = () => setViewport(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return usePaneWidth("left", viewport - 380 - (inspectorOpen ? 320 : 0));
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
  sessions,
  archivedSessions,
  archiveBusy,
  onArchive,
  activeSessionId,
  onStartNewChat,
  notesNav,
  onOpenNotes,
  onOpenBrowser,
  onPickWorkspace,
  onAddWorkspacePath,
  onRequestArchiveWorkspace,
  onRequestRemoveWorkspace,
  onCreateSession,
  onSelectSession,
  onRenameSession,
  onRefresh,
  syncing,
  syncError,
  onSettings,
  onScreenshot,
  settingsNav,
}: SidebarProps) {
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const [showPathInput, setShowPathInput] = useState(false);
  const [manualPath, setManualPath] = useState("");

  const [pins, setPins] = useState(readPins);
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [context, setContext] = useState<{
    kind: "project" | "session";
    id: string;
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => {
    const dismiss = () => setContext(null);
    window.addEventListener("contextmenu", dismiss, true);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("contextmenu", dismiss, true);
      window.removeEventListener("blur", dismiss);
    };
  }, []);

  const inSettings = Boolean(settingsNav);
  useEffect(() => {
    if (inSettings) setContext(null);
  }, [inSettings]);

  const contextProject =
    context?.kind === "project" &&
    workspaces.find((ws) => ws.id === context.id);
  const contextSession =
    context?.kind === "session" && sessions.find((s) => s.id === context.id);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const { width, handle } = useSidebarWidth(inspectorOpen);
  const ToggleIcon = open ? PanelLeftCloseIcon : PanelLeftOpenIcon;
  const pinnedProjects = workspaces.filter((ws) => pins.has(ws.id));
  const projects = workspaces.filter((ws) => !pins.has(ws.id));
  const pinnedSessions = sessions.filter((s) => pins.has(sessionPinKey(s)));
  const unpinned = sessions.filter((s) => !pins.has(sessionPinKey(s)));
  const recent = unpinned.filter((session) => session.workspaceId === null);

  function togglePin(key: string) {
    const next = new Set(pins);
    if (!next.delete(key)) {
      next.add(key);
      setPinnedOpen(true);
    }
    savePins(next);
  }

  const seenWorkspaces = useRef(new Set<string>());
  useEffect(() => {
    const current = new Set(workspaces.map((ws) => ws.id));
    if (pins.size && seenWorkspaces.current.size) {
      const next = new Set(pins);
      for (const id of seenWorkspaces.current) {
        if (!current.has(id)) next.delete(id);
      }
      if (next.size !== pins.size) savePins(next);
    }
    seenWorkspaces.current = current;
  }, [workspaces, pins]);

  useEffect(() => {
    if (!pins.size) return;
    const next = new Set(pins);
    for (const session of archivedSessions) next.delete(sessionPinKey(session));
    if (next.size !== pins.size) savePins(next);
  }, [archivedSessions, pins]);

  function savePins(next: Set<string>) {
    setPins(next);
    try {
      localStorage.setItem(PINS_KEY, JSON.stringify([...next]));
    } catch {
      // Keep the in-memory selection if storage is unavailable.
    }
  }

  function pinMenuItem(key: string) {
    const pinned = pins.has(key);
    return {
      label: pinned ? "取消置顶" : "置顶",
      icon: pinned ? PinOffIcon : PinIcon,
      action: () => togglePin(key),
    };
  }

  const showNativeMenu = useContext(NativeMenuContext);

  function openRowMenu(
    event: React.MouseEvent<HTMLDivElement>,
    kind: "project" | "session",
    id: string,
  ) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    const target = { kind, id, x: event.clientX, y: event.clientY };
    if (showNativeMenu) {
      const ws =
        kind === "project" && workspaces.find((item) => item.id === id);
      const session =
        kind === "session" && sessions.find((item) => item.id === id);
      const items = ws
        ? projectActions(ws)
        : session
          ? sessionActions(session)
          : null;
      if (!items) return;
      void showNativeMenu(items, target.x, target.y).catch((error) => {
        console.warn("系统菜单不可用，使用应用菜单", error);
        setContext(target);
      });
      return;
    }
    setContext(target);
  }

  function archiveSessionItem(session: SessionViewModel) {
    return {
      label: "归档",
      icon: ArchiveIcon,
      action:
        !archiveBusy && canArchive(session)
          ? () => onArchive([session.id])
          : undefined,
    };
  }

  function sessionActions(session: SessionViewModel): MenuEntry[] {
    const destinations = workspaces.filter(
      (ws) => ws.id !== session.workspaceId,
    );
    return [
      pinMenuItem(sessionPinKey(session)),
      {
        label: "重命名",
        icon: TextCursorInputIcon,
        action: session.acpSessionId ? () => onRenameSession(session) : undefined,
      },
      { label: "标记为未读", icon: EyeIcon },
      {
        label: "移至分区",
        icon: ListIcon,
        children: destinations.length
          ? destinations.map((ws) => ({ label: ws.name, icon: FolderIcon }))
          : [{ label: "暂无其他项目", icon: FolderIcon }],
      },
      null,
      {
        label: "复制",
        icon: CopyIcon,
        children: ["复制深度链接", "复制为 Markdown", "复制工作目录"].map(
          (label) => ({ label, icon: CopyIcon }),
        ),
      },
      null,
      archiveSessionItem(session),
      { label: "永久删除", icon: Trash2Icon, destructive: true },
    ];
  }

  function projectActions(ws: WorkspaceProject): MenuEntry[] {
    const rows = sessions.filter((s) => s.workspaceId === ws.id);
    const eligible = rows.filter(canArchive);
    const nativeSeparator = showNativeMenu ? [null] : [];
    return [
      pinMenuItem(ws.id),
      ...nativeSeparator,
      { label: "在 Finder 中显示", icon: FolderOpenIcon },
      ...nativeSeparator,
      {
        label: "归档项目下的所有聊天",
        icon: ArchiveIcon,
        action:
          !archiveBusy && eligible.length
            ? () => onRequestArchiveWorkspace(ws)
            : undefined,
      },
      null,
      {
        label: "移除项目",
        icon: XIcon,
        title: rows.length
          ? `需先归档该项目下的 ${rows.length} 个对话`
          : undefined,
        action: () => onRequestRemoveWorkspace(ws),
      },
    ];
  }

  function renderSession(session: SessionViewModel) {
    const pinKey = sessionPinKey(session);
    const actions = [pinMenuItem(pinKey), archiveSessionItem(session)];
    const selected = session.id === activeSessionId;
    const menuOpen = contextSession === session;
    const waiting =
      session.pendingPermissions.length > 0 ||
      session.pendingElicitations.length > 0;
    return (
      <div
        key={session.id}
        onContextMenu={(event) => openRowMenu(event, "session", session.id)}
        className={cn(
          "group/session relative rounded-lg",
          selected ? "bg-oreo-subtle" : "hover:bg-oreo-hover",
          menuOpen && !selected && "bg-oreo-hover",
        )}
      >
        <button
          type="button"
          aria-label={session.title}
          aria-current={selected || undefined}
          title={session.title + "\n" + session.cwd}
          onClick={() => onSelectSession(session.id)}
          className={cn(
            "flex h-[31px] w-full cursor-pointer items-center gap-[9px] pr-8 text-left text-[12.5px] group-hover/session:pr-14 group-focus-within/session:pr-14",
            session.workspaceId && !pins.has(pinKey) ? "pl-[33px]" : "pl-3",
            selected && "font-medium",
            selected || menuOpen
              ? "text-foreground"
              : "text-oreo-secondary hover:text-foreground",
          )}
        >
          <CliBrandLogo provider={session.provider} size={14} />
          <span className="truncate">{session.title}</span>
          {(waiting || session.runningTurn) && (
            <span
              title={waiting ? "等待权限审批" : "执行中"}
              className={cn(
                "absolute right-[13px] size-1.5 rounded-full group-hover/session:hidden group-focus-within/session:hidden",
                waiting ? "bg-status-warning" : "bg-status-progress",
              )}
            />
          )}
        </button>
        <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 group-hover/session:pointer-events-auto group-hover/session:opacity-100 group-focus-within/session:pointer-events-auto group-focus-within/session:opacity-100">
          {actions.map(({ label, icon: Icon, action }) => (
            <Button
              key={label}
              type="button"
              size="icon-xs"
              variant="ghost"
              className="size-[22px]"
              aria-label={`${label} ${session.title}`}
              title={label}
              disabled={!action}
              onClick={action}
            >
              <Icon className="size-[14px]" strokeWidth={1.75} />
            </Button>
          ))}
        </div>
      </div>
    );
  }

  function renderProject(ws: WorkspaceProject) {
    const expanded = expandedProjects[ws.id] ?? false;
    return (
      <div key={ws.id} className="flex flex-col gap-0.5">
        <div
          onContextMenu={(event) => openRowMenu(event, "project", ws.id)}
          className={cn(
            "group flex h-[34px] items-center gap-1 rounded-lg pr-1.5 pl-2.5 hover:bg-oreo-subtle has-[[data-state=open]]:bg-oreo-subtle",
            contextProject === ws && "bg-oreo-subtle",
          )}
        >
          <button
            className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-[13px] font-medium"
            title={ws.rootPath}
            aria-expanded={expanded}
            onClick={() => {
              if (!expanded) onRefresh();
              setExpandedProjects((prev) => ({
                ...prev,
                [ws.id]: !prev[ws.id],
              }));
            }}
          >
            {!expanded ? (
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
            <span className="truncate text-oreo-secondary group-hover:text-foreground">{ws.name}</span>
          </button>
          <ActionMenu align="end" items={projectActions(ws)}>
            <Button
              aria-label={`项目 ${ws.name} 操作`}
              className="size-[22px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100"
              variant="ghost"
              size="icon-xs"
            >
              <MoreHorizontalIcon />
            </Button>
          </ActionMenu>
          <Button
            aria-label={`在 ${ws.name} 中新聊天`}
            title="新聊天"
            className="size-[23px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-oreo-surface"
            size="icon-xs"
            variant="ghost"
            onClick={() => {
              setExpandedProjects((prev) => ({ ...prev, [ws.id]: true }));
              onCreateSession(ws.id);
            }}
          >
            <SquarePenIcon strokeWidth={1.75} />
          </Button>
        </div>
        {expanded &&
          unpinned.filter((s) => s.workspaceId === ws.id).map(renderSession)}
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
      {!inSettings && (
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
      )}
      <aside
        id="workspace-sidebar"
        inert={!open}
        style={{ "--sidebar-width": `${width}px` } as CSSProperties}
        className="sl-sidebar relative flex h-full shrink-0 flex-col justify-between border-r border-oreo-border-subtle bg-oreo-elevated px-3 pt-2 pb-3 select-none"
      >
        {settingsNav}
        <div
          hidden={inSettings}
          inert={inSettings}
          className={cn(
            "-mr-3 min-h-0 flex-1 flex-col gap-4 overflow-hidden",
            inSettings ? "hidden" : "flex",
          )}
        >
          <div className="mb-1 h-7 shrink-0" data-tauri-drag-region />
          <nav
            aria-label="主导航"
            className="mr-3 flex shrink-0 flex-col gap-[3px]"
          >
            <button
              className="flex h-[34px] w-full cursor-pointer items-center justify-between rounded-oreo-control px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-oreo-hover focus-visible:bg-oreo-hover"
              onClick={onStartNewChat}
              type="button"
            >
              <span className="inline-flex items-center gap-[9px]">
                <SquarePenIcon className="size-[15px]" strokeWidth={1.75} />
                <span>新聊天</span>
              </span>
            </button>
            <button
              type="button"
              aria-current={notesNav ? "page" : undefined}
              onClick={onOpenNotes}
              className={cn(
                "flex h-[34px] w-full cursor-pointer items-center gap-[9px] rounded-oreo-control px-2.5 text-[13px] font-medium hover:bg-oreo-hover focus-visible:bg-oreo-hover",
                notesNav && "bg-oreo-subtle",
              )}
            >
              <NotebookPenIcon className="size-[15px]" strokeWidth={1.75} />
              笔记
            </button>
            <button
              type="button"
              disabled
              className="flex h-[34px] w-full cursor-default items-center gap-[9px] px-2.5 text-[13px] font-medium text-oreo-tertiary"
            >
              <ShapesIcon className="size-[15px]" strokeWidth={1.75} />
              画布
            </button>
            <button
              className="flex h-[34px] w-full cursor-pointer items-center justify-between rounded-oreo-control px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-oreo-hover focus-visible:bg-oreo-hover"
              onClick={onOpenBrowser}
              type="button"
            >
              <span className="inline-flex items-center gap-[9px]">
                <GlobeIcon className="size-[15px]" strokeWidth={1.75} />
                <span>浏览器</span>
              </span>
            </button>
          </nav>

          {notesNav ?? <ScrollShadow
            className="sl-code-scroll flex-1 pr-3"
            contentClassName="flex flex-col gap-4"
          >
            {(pinnedProjects.length > 0 || pinnedSessions.length > 0) && (
              <section className="flex flex-col gap-0.5">
                <div className="flex h-7 items-center pr-2.5">
                  <GroupToggle
                    label="置顶"
                    expanded={pinnedOpen}
                    onToggle={() => setPinnedOpen(!pinnedOpen)}
                  />
                </div>
                {pinnedOpen && pinnedProjects.map(renderProject)}
                {pinnedOpen && pinnedSessions.map(renderSession)}
              </section>
            )}
            <section className="flex flex-col gap-0.5">
              <div className="group/header flex h-7 items-center pr-2.5">
                <GroupToggle
                  label="项目"
                  expanded={projectsOpen}
                  onToggle={() => setProjectsOpen(!projectsOpen)}
                />
                <ActionMenu
                  align="start"
                  className="w-48"
                  items={[
                    {
                      label: "打开项目文件夹…",
                      icon: FolderOpenIcon,
                      action: () => {
                        setProjectsOpen(true);
                        onPickWorkspace();
                      },
                    },
                    {
                      label: "手动输入路径",
                      icon: TextCursorInputIcon,
                      action: () => {
                        setProjectsOpen(true);
                        setShowPathInput(!projectsOpen || !showPathInput);
                      },
                    },
                  ]}
                >
                  <Button
                    aria-label="添加本地项目"
                    className="size-5 rounded-[5px] text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100"
                    size="icon-xs"
                    title="添加本地项目"
                    type="button"
                    variant="ghost"
                  >
                    <FolderPlusIcon className="size-4" strokeWidth={1.75} />
                  </Button>
                </ActionMenu>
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

              {projectsOpen && !projects.length && (
                <button
                  className="h-11 cursor-pointer rounded-lg border border-dashed border-oreo-border text-[13px] text-oreo-secondary hover:bg-oreo-hover"
                  onClick={onPickWorkspace}
                >
                  ＋ 添加本地项目
                </button>
              )}
              {projectsOpen && projects.map(renderProject)}
            </section>
            <section className="flex flex-col gap-0.5">
              <div className="group/header flex h-7 items-center pr-2.5 text-oreo-tertiary">
                <GroupToggle
                  label="最近"
                  expanded={recentOpen}
                  onToggle={() => setRecentOpen(!recentOpen)}
                />
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="ml-auto opacity-0 disabled:opacity-0 group-hover/header:opacity-100 group-hover/header:disabled:opacity-45 focus-visible:opacity-100"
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
          </ScrollShadow>}
        </div>
        {!inSettings && (
          <div className="mt-3 flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 rounded-lg text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
              aria-label="设置"
              title="设置"
              onClick={onSettings}
            >
              <SettingsIcon className="size-4" strokeWidth={1.75} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 rounded-lg text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
              aria-label="截屏"
              title={
                onScreenshot
                  ? `截屏 (${formatKeys(binding("screenshot", shortcutKeys))})`
                  : "当前平台暂不支持截屏"
              }
              disabled={!onScreenshot}
              onClick={onScreenshot}
            >
              <ScissorsIcon className="size-4" strokeWidth={1.75} />
            </Button>
          </div>
        )}
        {handle}
      </aside>
      {open && !inSettings && context && (contextProject || contextSession) && (
        <DropdownMenu
          key={context.kind + context.id}
          modal={false}
          open
          onOpenChange={(visible) => {
            if (!visible) setContext(null);
          }}
        >
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              tabIndex={-1}
              className="pointer-events-none fixed size-0"
              style={{ left: context.x, top: context.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            sideOffset={2}
            collisionPadding={6}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            {contextProject && (
              <MenuItems items={projectActions(contextProject)} />
            )}
            {contextSession && (
              <MenuItems items={sessionActions(contextSession)} />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
