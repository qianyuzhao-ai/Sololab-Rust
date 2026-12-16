import { useState, type FormEvent } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
  MonitorIcon,
  MoonIcon,
  MoreHorizontalIcon,
  PanelLeftCloseIcon,
  PlusIcon,
  ShieldCheckIcon,
  SquarePenIcon,
  SunIcon,
  Trash2Icon,
} from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  Button,
  CliBrandLogo,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  cn,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  ThemePreference,
  WorkspaceProject,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

export interface SidebarProps {
  open: boolean;
  onToggleOpen: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: SessionViewModel[];
  activeSessionId: string | null;
  agents: AgentHealthStatus[];
  theme: ThemePreference;
  onCycleTheme: () => void;
  onStartNewChat: () => void;
  onPickWorkspace: () => void;
  onAddWorkspacePath: (path: string) => Promise<unknown>;
  onSelectWorkspace: (workspaceId: string) => void;
  onRemoveWorkspace: (workspaceId: string) => void;
  onCreateSession: (workspaceId: string) => void;
  onSelectSession: (sessionId: string | null) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenDoctor: () => void;
}

const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function Sidebar({
  open,
  onToggleOpen,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  workspaces,
  activeWorkspaceId,
  sessions,
  activeSessionId,
  agents,
  theme,
  onCycleTheme,
  onStartNewChat,
  onPickWorkspace,
  onAddWorkspacePath,
  onSelectWorkspace,
  onRemoveWorkspace,
  onCreateSession,
  onSelectSession,
  onDeleteSession,
  onOpenDoctor,
}: SidebarProps) {
  const [showPathInput, setShowPathInput] = useState(false);
  const [manualPath, setManualPath] = useState("");

  if (!open) return null;

  const readyCount = agents.filter((a) => a.acpReady).length;
  const cliCountLabel = agents.length
    ? `${readyCount}/${agents.length} CLI`
    : "未检测";

  const isNewChatActive = activeSessionId === null;

  const ThemeIcon =
    theme === "dark" ? MoonIcon : theme === "light" ? SunIcon : MonitorIcon;
  const themeLabel =
    theme === "dark"
      ? "当前：Dark Oreo 深色（点击切换）"
      : theme === "light"
        ? "当前：Oreo 浅色（点击切换）"
        : "当前：跟随系统外观（点击切换）";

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
    <aside className="flex h-full w-[248px] shrink-0 flex-col justify-between border-r border-oreo-border-subtle bg-oreo-elevated p-3 select-none">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        {/* Window Traffic-Light Safe Bar + Sidebar Toggle + History Nav */}
        <div
          className={cn(
            "flex h-7 shrink-0 items-center justify-between",
            isTauriRuntime ? "pl-[68px]" : "pl-1",
          )}
          data-tauri-drag-region
        >
          <Button
            aria-label="收起左侧栏"
            className="size-7 rounded-[7px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
            onClick={onToggleOpen}
            size="icon-sm"
            title="收起侧栏"
            type="button"
            variant="ghost"
          >
            <PanelLeftCloseIcon className="size-[15px]" strokeWidth={1.75} />
          </Button>

          <div className="flex items-center gap-0.5">
            <Button
              aria-label="后退"
              className="size-6 rounded-[6px] text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground disabled:opacity-35"
              disabled={!canGoBack}
              onClick={onGoBack}
              size="icon-xs"
              title="上一个视图"
              type="button"
              variant="ghost"
            >
              <ChevronLeftIcon className="size-3.5" strokeWidth={1.75} />
            </Button>
            <Button
              aria-label="前进"
              className="size-6 rounded-[6px] text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground disabled:opacity-35"
              disabled={!canGoForward}
              onClick={onGoForward}
              size="icon-xs"
              title="下一个视图"
              type="button"
              variant="ghost"
            >
              <ChevronRightIcon className="size-3.5" strokeWidth={1.75} />
            </Button>
          </div>
        </div>

        {/* Primary Navigation (Figma: 新聊天 / 环境健康) */}
        <nav aria-label="主导航" className="flex shrink-0 flex-col gap-[3px]">
          <button
            className={cn(
              "flex h-[30px] w-full cursor-pointer items-center justify-between rounded-oreo-control px-2.5 text-[13px] transition-colors",
              isNewChatActive
                ? "bg-oreo-subtle font-medium text-foreground"
                : "font-normal text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
            )}
            onClick={onStartNewChat}
            type="button"
          >
            <span className="inline-flex items-center gap-[9px]">
              <SquarePenIcon className="size-[15px]" strokeWidth={1.75} />
              <span>新聊天</span>
            </span>
          </button>

          <button
            className="flex h-[30px] w-full cursor-pointer items-center justify-between rounded-oreo-control px-2.5 text-[13px] font-normal text-oreo-secondary transition-colors hover:bg-oreo-hover hover:text-foreground"
            onClick={onOpenDoctor}
            type="button"
          >
            <span className="inline-flex items-center gap-[9px]">
              <ShieldCheckIcon className="size-[15px]" strokeWidth={1.75} />
              <span>环境健康</span>
            </span>
            <span className="tabular-nums font-mono text-[11px] text-oreo-tertiary">
              {cliCountLabel}
            </span>
          </button>
        </nav>

        {/* Scrollable Projects & Recent Sections */}
        <div className="sl-code-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-0.5">
          {/* Projects Section (Figma: 项目 +) */}
          <section className="flex flex-col gap-1.5 px-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-oreo-tertiary">
                项目
              </span>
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
                    <PlusIcon className="size-[13px]" strokeWidth={1.75} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuItem onClick={onPickWorkspace}>
                    <FolderPlusIcon className="size-4" />
                    <span>打开项目文件夹…</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setShowPathInput((v) => !v)}>
                    <PlusIcon className="size-4" />
                    <span>手动输入路径</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {showPathInput ? (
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
                <Button className="h-7 px-2.5 text-xs" size="sm" type="submit">
                  添加
                </Button>
              </form>
            ) : null}

            {workspaces.length === 0 ? (
              <span className="px-1.5 text-xs text-oreo-tertiary">
                暂无项目
              </span>
            ) : (
              <div className="flex flex-col gap-1.5">
                {workspaces.map((ws) => {
                  const isWsActive = ws.id === activeWorkspaceId;
                  const wsSessions = sessions.filter(
                    (s) => s.workspaceId === ws.id,
                  );

                  return (
                    <div className="flex flex-col gap-0.5" key={ws.id}>
                      <div
                        className={cn(
                          "group flex h-[28px] items-center justify-between gap-1 rounded-[6px] px-1.5 transition-colors",
                          isWsActive ? "bg-oreo-hover" : "hover:bg-oreo-hover",
                        )}
                      >
                        <button
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 text-left text-[13px] text-foreground outline-none"
                          onClick={() => onSelectWorkspace(ws.id)}
                          title={ws.rootPath}
                          type="button"
                        >
                          <FolderIcon
                            className="size-3.5 shrink-0 text-oreo-secondary"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{ws.name}</span>
                        </button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              aria-label={`项目 ${ws.name} 操作`}
                              className="size-5 rounded-[5px] text-oreo-tertiary opacity-0 transition-opacity group-hover:opacity-100 hover:bg-oreo-subtle hover:text-foreground data-[state=open]:opacity-100"
                              size="icon-xs"
                              type="button"
                              variant="ghost"
                            >
                              <MoreHorizontalIcon className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem
                              onClick={() => onCreateSession(ws.id)}
                            >
                              <PlusIcon className="size-4" />
                              <span>新建 ACP 会话</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => onRemoveWorkspace(ws.id)}
                              variant="destructive"
                            >
                              <Trash2Icon className="size-4" />
                              <span>移除工作区</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      {wsSessions.length > 0 ? (
                        <div className="flex flex-col gap-0.5 pl-3">
                          {wsSessions.map((sess) => {
                            const selected = sess.id === activeSessionId;
                            const waitingApproval =
                              sess.pendingPermissions.length > 0;

                            return (
                              <div
                                className={cn(
                                  "group/sess flex h-[28px] items-center justify-between gap-1 rounded-[7px] px-2 transition-colors",
                                  selected
                                    ? "bg-oreo-subtle"
                                    : "hover:bg-oreo-hover",
                                )}
                                key={sess.id}
                              >
                                <button
                                  className={cn(
                                    "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-left text-[12.5px] outline-none",
                                    selected
                                      ? "font-medium text-foreground"
                                      : "text-oreo-secondary hover:text-foreground",
                                  )}
                                  onClick={() => onSelectSession(sess.id)}
                                  type="button"
                                >
                                  <CliBrandLogo
                                    provider={sess.provider}
                                    size={13}
                                  />
                                  <span className="flex-1 truncate">
                                    {sess.title}
                                  </span>
                                  {waitingApproval ? (
                                    <span
                                      className="size-1.5 shrink-0 rounded-full bg-status-warning"
                                      title="等待权限审批"
                                    />
                                  ) : sess.runningTurn ? (
                                    <span className="sl-streaming-dot" />
                                  ) : sess.live ? (
                                    <span
                                      className="size-1.5 shrink-0 rounded-full bg-status-success"
                                      title="ACP 进程在线"
                                    />
                                  ) : null}
                                </button>

                                <Button
                                  aria-label="关闭会话"
                                  className="size-5 rounded-[5px] text-oreo-tertiary opacity-0 transition-opacity group-hover/sess:opacity-100 hover:bg-oreo-subtle hover:text-status-error"
                                  onClick={() => onDeleteSession(sess.id)}
                                  size="icon-xs"
                                  title="关闭并移除会话"
                                  type="button"
                                  variant="ghost"
                                >
                                  <Trash2Icon className="size-3" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Section (Figma: 最近) */}
          <section className="flex flex-col gap-1 px-1">
            <span className="px-1 text-xs font-medium text-oreo-tertiary">
              最近
            </span>
            {sessions.length > 0 ? (
              sessions.slice(0, 5).map((sess) => {
                const selected = sess.id === activeSessionId;
                return (
                  <button
                    className={cn(
                      "flex h-[26px] w-full cursor-pointer items-center rounded-[6px] px-1.5 text-left text-[12.5px] transition-colors",
                      selected
                        ? "bg-oreo-subtle font-medium text-foreground"
                        : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                    )}
                    key={`recent-${sess.id}`}
                    onClick={() => onSelectSession(sess.id)}
                    type="button"
                  >
                    <span className="truncate">{sess.title}</span>
                  </button>
                );
              })
            ) : (
              <span className="px-1.5 text-xs text-oreo-tertiary">
                暂无会话
              </span>
            )}
          </section>
        </div>
      </div>

      <div className="mt-2 flex shrink-0 items-center justify-between gap-2 px-1.5 pt-1">
        <div className="flex min-w-0 items-center gap-[9px]">
          <Avatar className="size-[22px] shrink-0">
            <AvatarFallback className="bg-[#2b3b4e] text-[10px] font-bold text-white">
              SL
            </AvatarFallback>
          </Avatar>
          <span className="truncate text-[12.5px] text-oreo-secondary">
            SoloLab · ACP 本地
          </span>
        </div>

        <Button
          aria-label={themeLabel}
          className="size-7 shrink-0 rounded-[7px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
          onClick={onCycleTheme}
          size="icon-sm"
          title={themeLabel}
          type="button"
          variant="ghost"
        >
          <ThemeIcon className="size-3.5" strokeWidth={1.75} />
        </Button>
      </div>
    </aside>
  );
}
