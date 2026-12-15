import { useState, type FormEvent } from "react";
import {
  FolderGit2,
  FolderPlus,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { CliBrandLogo } from "@sololab/ui";
import type {
  AgentHealthStatus,
  ThemePreference,
  WorkspaceProject,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";
import { MOCK_SHOWCASE_SESSION_ID } from "../mocks/streamingShowcase";

export interface SidebarProps {
  workspaces: WorkspaceProject[];
  activeWorkspaceId: string | null;
  sessions: SessionViewModel[];
  activeSessionId: string | null;
  agents: AgentHealthStatus[];
  theme: ThemePreference;
  onCycleTheme: () => void;
  onPickWorkspace: () => void;
  onAddWorkspacePath: (path: string) => Promise<unknown>;
  onSelectWorkspace: (workspaceId: string) => void;
  onRemoveWorkspace: (workspaceId: string) => void;
  onCreateSession: (workspaceId: string) => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenDoctor: () => void;
}

export function Sidebar({
  workspaces,
  activeWorkspaceId,
  sessions,
  activeSessionId,
  agents,
  theme,
  onCycleTheme,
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

  const readyCount = agents.filter((a) => a.acpReady).length;
  const mockSession = sessions.find((s) => s.id === MOCK_SHOWCASE_SESSION_ID);
  const realSessions = sessions.filter((s) => s.id !== MOCK_SHOWCASE_SESSION_ID);

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualPath.trim()) return;
    const added = await onAddWorkspacePath(manualPath);
    if (added) {
      setManualPath("");
      setShowPathInput(false);
    }
  };

  const ThemeIcon =
    theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  const themeLabel =
    theme === "dark"
      ? "深色外观"
      : theme === "light"
        ? "浅色外观"
        : "跟随系统外观";

  const isMockActive = activeSessionId === MOCK_SHOWCASE_SESSION_ID;

  return (
    <aside
      style={{
        width: "248px",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-sidebar)",
        borderRight: "1px solid var(--color-border-subtle)",
        userSelect: "none",
      }}
    >
      {/* Clean macOS Overlay Traffic-Light Bar (no redundant brand header per Figma edit) */}
      <div
        data-tauri-drag-region
        style={{
          height: "48px",
          paddingLeft: "82px",
          paddingRight: "10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: "4px",
        }}
      >
        <button
          type="button"
          className="sl-icon-btn"
          onClick={onCycleTheme}
          aria-label={themeLabel}
          title={themeLabel}
        >
          <ThemeIcon size={14} strokeWidth={1.75} />
        </button>
      </div>

      {/* Pinned UI Mock Playground Entry */}
      <div style={{ padding: "2px 8px 8px" }}>
        <button
          type="button"
          onClick={() => onSelectSession(MOCK_SHOWCASE_SESSION_ID)}
          style={{
            width: "100%",
            padding: "7px 10px",
            borderRadius: "8px",
            border: "none",
            background: isMockActive
              ? "var(--color-bg-selected)"
              : "transparent",
            color: isMockActive
              ? "var(--color-text-primary)"
              : "var(--color-text-secondary)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            fontSize: "12.5px",
            fontWeight: isMockActive ? 600 : 500,
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              minWidth: 0,
            }}
          >
            <Sparkles
              size={14}
              strokeWidth={1.75}
              color="var(--color-text-code-accent)"
              style={{ flexShrink: 0 }}
            />
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              流式 UI 全场景预览
            </span>
          </span>

          {mockSession?.runningTurn ? (
            <span className="sl-streaming-dot" />
          ) : (
            <span
              style={{
                padding: "1px 5px",
                borderRadius: "4px",
                background: "var(--color-bg-subtle)",
                fontFamily: "var(--font-mono)",
                fontSize: "10px",
                color: "var(--color-text-muted)",
              }}
            >
              Mock
            </span>
          )}
        </button>
      </div>

      {/* Workspaces Header */}
      <div
        style={{
          padding: "8px 12px 6px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <span
          style={{
            fontSize: "11px",
            fontWeight: 600,
            letterSpacing: "0.04em",
            color: "var(--color-text-muted)",
          }}
        >
          项目聊天
        </span>

        <div style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
          <button
            type="button"
            className="sl-icon-btn"
            onClick={() => setShowPathInput((v) => !v)}
            aria-label="手动输入目录路径"
            title="手动粘贴目录路径"
            style={{ width: "24px", height: "24px" }}
          >
            <Plus size={13.5} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="sl-icon-btn"
            onClick={onPickWorkspace}
            aria-label="通过访达选择工作区文件夹"
            title="打开项目文件夹"
            style={{ width: "24px", height: "24px" }}
          >
            <FolderPlus size={13.5} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {showPathInput ? (
        <form
          onSubmit={handleManualSubmit}
          style={{
            padding: "4px 10px 8px",
            display: "flex",
            gap: "6px",
          }}
        >
          <input
            type="text"
            className="sl-input"
            aria-label="本地仓库绝对路径"
            placeholder="/Users/.../repo"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            style={{ flex: 1, minWidth: 0, height: "28px", fontSize: "12px" }}
          />
          <button
            type="submit"
            className="sl-btn sl-btn-primary"
            style={{ minHeight: "28px", padding: "0 9px", fontSize: "12px" }}
          >
            添加
          </button>
        </form>
      ) : null}

      {/* Workspace & Real Session Tree */}
      <div
        style={{
          flex: 1,
          padding: "2px 8px 12px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          overflowY: "auto",
        }}
      >
        {workspaces.length === 0 ? (
          <div
            style={{
              margin: "4px",
              padding: "12px",
              borderRadius: "10px",
              border: "1px dashed var(--color-border-strong)",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div
              style={{
                fontSize: "12px",
                lineHeight: 1.5,
                color: "var(--color-text-muted)",
              }}
            >
              添加本地仓库后可发起真实 ACP CLI 会话。
            </div>
            <button
              type="button"
              className="sl-btn"
              onClick={onPickWorkspace}
              style={{ width: "100%" }}
            >
              <FolderPlus size={13.5} strokeWidth={1.75} />
              <span>打开项目文件夹…</span>
            </button>
          </div>
        ) : (
          workspaces.map((ws) => {
            const isWsActive =
              ws.id === activeWorkspaceId && !isMockActive;
            const wsSessions = realSessions.filter(
              (s) => s.workspaceId === ws.id,
            );

            return (
              <div
                key={ws.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "4px",
                    padding: "4px 6px",
                    borderRadius: "7px",
                    background: isWsActive
                      ? "var(--color-bg-hover)"
                      : "transparent",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelectWorkspace(ws.id)}
                    title={ws.rootPath}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "7px",
                      minWidth: 0,
                      flex: 1,
                      padding: "2px 0",
                      border: "none",
                      background: "transparent",
                      color: isWsActive
                        ? "var(--color-text-primary)"
                        : "var(--color-text-secondary)",
                      fontSize: "12.5px",
                      fontWeight: 500,
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <FolderGit2
                      size={14}
                      strokeWidth={1.75}
                      style={{ flexShrink: 0 }}
                    />
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {ws.name}
                    </span>
                  </button>

                  <div style={{ display: "inline-flex", alignItems: "center" }}>
                    <button
                      type="button"
                      className="sl-icon-btn"
                      onClick={() => onCreateSession(ws.id)}
                      aria-label={`在 ${ws.name} 中新建会话`}
                      title="新建 ACP 会话"
                      style={{ width: "24px", height: "24px" }}
                    >
                      <Plus size={13} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="sl-icon-btn"
                      onClick={() => onRemoveWorkspace(ws.id)}
                      aria-label={`移除工作区 ${ws.name}`}
                      title="移除工作区"
                      style={{ width: "24px", height: "24px" }}
                    >
                      <Trash2 size={12} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {wsSessions.length > 0 ? (
                  <div
                    style={{
                      paddingLeft: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    {wsSessions.map((sess) => {
                      const selected = sess.id === activeSessionId;
                      const waitingApproval =
                        sess.pendingPermissions.length > 0;

                      return (
                        <div
                          key={sess.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "4px",
                            padding: "4px 7px",
                            borderRadius: "7px",
                            background: selected
                              ? "var(--color-bg-selected)"
                              : "transparent",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectSession(sess.id)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "7px",
                              minWidth: 0,
                              flex: 1,
                              padding: "2px 0",
                              border: "none",
                              background: "transparent",
                              color: selected
                                ? "var(--color-text-primary)"
                                : "var(--color-text-secondary)",
                              fontSize: "12.5px",
                              fontWeight: selected ? 500 : 400,
                              cursor: "pointer",
                              textAlign: "left",
                            }}
                          >
                            <CliBrandLogo provider={sess.provider} size={14} />
                            <span
                              style={{
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                flex: 1,
                              }}
                            >
                              {sess.title}
                            </span>

                            {waitingApproval ? (
                              <span
                                title="等待权限审批"
                                style={{
                                  width: "6px",
                                  height: "6px",
                                  borderRadius: "999px",
                                  background: "var(--color-status-warn)",
                                  flexShrink: 0,
                                }}
                              />
                            ) : sess.runningTurn ? (
                              <span className="sl-streaming-dot" />
                            ) : sess.live ? (
                              <span
                                title="ACP 进程在线"
                                style={{
                                  width: "6px",
                                  height: "6px",
                                  borderRadius: "999px",
                                  background: "var(--color-status-ready)",
                                  flexShrink: 0,
                                }}
                              />
                            ) : null}
                          </button>

                          {selected ? (
                            <button
                              type="button"
                              className="sl-icon-btn"
                              onClick={() => onDeleteSession(sess.id)}
                              aria-label="关闭并移除会话"
                              title="关闭会话"
                              style={{ width: "22px", height: "22px" }}
                            >
                              <Trash2 size={11.5} strokeWidth={1.75} />
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Footer: CLI & ACP Health Center */}
      <div
        style={{
          padding: "10px",
          borderTop: "1px solid var(--color-border-subtle)",
        }}
      >
        <button
          type="button"
          className="sl-btn"
          onClick={onOpenDoctor}
          style={{
            width: "100%",
            minHeight: "33px",
            justifyContent: "space-between",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
            <ShieldCheck size={14.5} strokeWidth={1.75} />
            <span>CLI 与 ACP 环境中心</span>
          </span>
          <span
            className="tabular-nums"
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              color:
                readyCount > 0
                  ? "var(--color-status-ready)"
                  : "var(--color-text-muted)",
            }}
          >
            {agents.length > 0 ? `${readyCount}/${agents.length} 就绪` : "管理"}
          </span>
        </button>
      </div>
    </aside>
  );
}
