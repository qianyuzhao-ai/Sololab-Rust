import { useState } from "react";
import {
  FileDiff,
  Globe,
  Plus,
  Search,
  ShieldAlert,
  TerminalSquare,
  X,
} from "lucide-react";
import {
  PermissionApprovalCard,
  UnifiedDiffViewer,
  type TerminalLiveOutput,
} from "@sololab/ui";
import type {
  FileChangeRecord,
  PendingPermissionRequest,
} from "@sololab/shared-types";
import type { InspectorTab } from "../stores/workbenchStore";

export interface InspectorProps {
  open: boolean;
  tab: InspectorTab;
  focusedDiffChangeId: string | null;
  focusedTerminalId: string | null;
  onSelectTab: (tab: InspectorTab) => void;
  onClose: () => void;
  pendingPermissions: PendingPermissionRequest[];
  fileChanges: FileChangeRecord[];
  terminals: Record<string, TerminalLiveOutput>;
  rollingBackIds: Record<string, boolean>;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onRollbackChange: (sessionId: string, changeId: string) => void;
}

export function Inspector({
  open,
  tab,
  focusedDiffChangeId,
  focusedTerminalId,
  onSelectTab,
  onClose,
  pendingPermissions,
  fileChanges,
  terminals,
  rollingBackIds,
  onResolvePermission,
  onRollbackChange,
}: InspectorProps) {
  const [launcherQuery, setLauncherQuery] = useState("");

  if (!open) return null;

  const terminalList = Object.values(terminals);
  const totalAdditions = fileChanges.reduce((acc, c) => acc + c.additions, 0);
  const totalDeletions = fileChanges.reduce((acc, c) => acc + c.deletions, 0);

  return (
    <aside
      style={{
        width: "436px",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-sidebar)",
        borderLeft: "1px solid var(--color-border-subtle)",
      }}
    >
      {/* Multi-Tab Workbench Header (matching Figma 02 · 三栏扩展工作台) */}
      <div
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "4px",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "3px",
            minWidth: 0,
            overflowX: "auto",
          }}
        >
          <button
            type="button"
            onClick={() => onSelectTab("diffs")}
            style={{
              height: "30px",
              padding: "0 10px",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              borderRadius: "7px",
              border: "none",
              background:
                tab === "diffs" ? "var(--color-bg-selected)" : "transparent",
              color:
                tab === "diffs"
                  ? "var(--color-text-primary)"
                  : "var(--color-text-secondary)",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <FileDiff size={13.5} strokeWidth={1.75} />
            <span className="tabular-nums">变更审查 ({fileChanges.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("terminals")}
            style={{
              height: "30px",
              padding: "0 10px",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              borderRadius: "7px",
              border: "none",
              background:
                tab === "terminals" ? "var(--color-bg-selected)" : "transparent",
              color:
                tab === "terminals"
                  ? "var(--color-text-primary)"
                  : "var(--color-text-secondary)",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <TerminalSquare size={13.5} strokeWidth={1.75} />
            <span className="tabular-nums">终端 ({terminalList.length})</span>
          </button>

          {pendingPermissions.length > 0 || tab === "permissions" ? (
            <button
              type="button"
              onClick={() => onSelectTab("permissions")}
              style={{
                height: "30px",
                padding: "0 10px",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                borderRadius: "7px",
                border: "none",
                background:
                  tab === "permissions"
                    ? "var(--color-bg-selected)"
                    : "transparent",
                color:
                  tab === "permissions"
                    ? "var(--color-text-primary)"
                    : pendingPermissions.length > 0
                      ? "var(--color-status-warn)"
                      : "var(--color-text-secondary)",
                fontSize: "12px",
                fontWeight: 500,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              <ShieldAlert size={13.5} strokeWidth={1.75} />
              <span className="tabular-nums">
                审批 ({pendingPermissions.length})
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className="sl-icon-btn"
            onClick={() => onSelectTab("launcher")}
            aria-label="打开新扩展标签页"
            title="新标签页（终端 / 浏览器 / 变更审查）"
            style={{
              width: "28px",
              height: "28px",
              background:
                tab === "launcher" ? "var(--color-bg-selected)" : "transparent",
            }}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </div>

        <button
          type="button"
          className="sl-icon-btn"
          onClick={onClose}
          aria-label="收起右侧扩展栏"
          title="关闭右栏"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      {/* Tab Body */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "14px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        {tab === "diffs" ? (
          fileChanges.length === 0 ? (
            <div
              style={{
                padding: "16px 14px",
                borderRadius: "10px",
                border: "1px dashed var(--color-border-strong)",
                fontSize: "12.5px",
                lineHeight: 1.55,
                color: "var(--color-text-secondary)",
              }}
            >
              当前会话尚无文件变更快照。点击主对话区中的文件变更卡片「在右栏查看变更」，将在此处定位并展开完整 Unified Diff。
            </div>
          ) : (
            <>
              <div
                className="tabular-nums"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "0 2px",
                  fontSize: "11.5px",
                  color: "var(--color-text-secondary)",
                }}
              >
                <span>本轮涉及 {fileChanges.length} 个文件变更</span>
                <span style={{ fontFamily: "var(--font-mono)" }}>
                  <span style={{ color: "var(--color-status-ready)" }}>
                    +{totalAdditions}
                  </span>{" "}
                  /{" "}
                  <span style={{ color: "var(--color-status-danger)" }}>
                    -{totalDeletions}
                  </span>
                </span>
              </div>

              {fileChanges.map((change, idx) => (
                <UnifiedDiffViewer
                  key={change.id}
                  change={change}
                  focused={change.id === focusedDiffChangeId}
                  defaultExpanded={
                    change.id === focusedDiffChangeId || idx === 0
                  }
                  rollingBack={Boolean(rollingBackIds[change.id])}
                  onRollback={onRollbackChange}
                />
              ))}
            </>
          )
        ) : tab === "terminals" ? (
          terminalList.length === 0 ? (
            <div
              style={{
                padding: "16px 14px",
                borderRadius: "10px",
                border: "1px dashed var(--color-border-strong)",
                fontSize: "12.5px",
                lineHeight: 1.55,
                color: "var(--color-text-secondary)",
              }}
            >
              当前会话尚无运行或已完成的命令终端流。
            </div>
          ) : (
            terminalList.map((term) => {
              const isFocused = term.terminalId === focusedTerminalId;
              return (
                <div
                  key={term.terminalId}
                  className={isFocused ? "sl-diff-focused" : undefined}
                  style={{
                    borderRadius: "10px",
                    border: "1px solid var(--color-border-subtle)",
                    background: "var(--color-bg-code)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      padding: "8px 11px",
                      background: "var(--color-bg-card)",
                      borderBottom: "1px solid var(--color-border-subtle)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                    }}
                  >
                    <code
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "12px",
                        fontWeight: 500,
                        color: "var(--color-text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      $ {term.command}
                    </code>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "11px",
                        color:
                          term.exitStatus?.exitCode === 0
                            ? "var(--color-status-ready)"
                            : "var(--color-text-muted)",
                      }}
                    >
                      {term.exitStatus?.exitCode !== undefined &&
                      term.exitStatus?.exitCode !== null
                        ? `exit ${term.exitStatus.exitCode}`
                        : "running"}
                    </span>
                  </div>
                  <pre
                    className="sl-code-scroll"
                    style={{
                      margin: 0,
                      padding: "10px 12px",
                      maxHeight: "420px",
                      overflow: "auto",
                      fontFamily: "var(--font-mono)",
                      fontSize: "11.5px",
                      lineHeight: 1.55,
                      color: "var(--color-text-secondary)",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {term.output}
                  </pre>
                </div>
              );
            })
          )
        ) : tab === "permissions" ? (
          pendingPermissions.length === 0 ? (
            <div
              style={{
                padding: "16px 14px",
                borderRadius: "10px",
                border: "1px dashed var(--color-border-strong)",
                fontSize: "12.5px",
                lineHeight: 1.55,
                color: "var(--color-text-secondary)",
              }}
            >
              当前没有待处理的权限审批请求。
            </div>
          ) : (
            pendingPermissions.map((req) => (
              <PermissionApprovalCard
                key={req.approvalId}
                request={req}
                onSelectOption={onResolvePermission}
                compact
              />
            ))
          )
        ) : (
          /* New Tab Extension Launcher (matching Figma 02 · 三栏扩展工作台) */
          <div
            style={{
              marginTop: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                strokeWidth={1.75}
                color="var(--color-text-muted)"
                style={{
                  position: "absolute",
                  left: "11px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="text"
                className="sl-input"
                value={launcherQuery}
                onChange={(e) => setLauncherQuery(e.target.value)}
                placeholder="输入本地预览 URL（如 localhost:1420）或检索扩展面板…"
                aria-label="新标签页地址或功能检索"
                style={{
                  width: "100%",
                  height: "36px",
                  paddingLeft: "34px",
                  borderRadius: "9px",
                }}
              />
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "10px",
              }}
            >
              {[
                {
                  icon: FileDiff,
                  title: "变更审查",
                  desc: `查看本轮 ${fileChanges.length} 个文件的 Unified Diff 与回滚快照`,
                  onClick: () => onSelectTab("diffs"),
                },
                {
                  icon: TerminalSquare,
                  title: "会话终端",
                  desc: `镜像查看 CLI 执行的 ${terminalList.length} 个命令实时输出`,
                  onClick: () => onSelectTab("terminals"),
                },
                {
                  icon: Globe,
                  title: "本地预览浏览器",
                  desc: "连接开发服务器预览前端页面（即将推出）",
                  onClick: () => {},
                },
                {
                  icon: ShieldAlert,
                  title: "权限队列",
                  desc: `集中管理挂起的工具授权请求 (${pendingPermissions.length})`,
                  onClick: () => onSelectTab("permissions"),
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    type="button"
                    onClick={card.onClick}
                    style={{
                      padding: "12px",
                      borderRadius: "10px",
                      border: "1px solid var(--color-border-subtle)",
                      background: "var(--color-bg-card)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: "6px",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <Icon
                      size={16}
                      strokeWidth={1.75}
                      color="var(--color-text-code-accent)"
                    />
                    <span
                      style={{
                        fontSize: "12.5px",
                        fontWeight: 600,
                        color: "var(--color-text-primary)",
                      }}
                    >
                      {card.title}
                    </span>
                    <span
                      style={{
                        fontSize: "11.5px",
                        lineHeight: 1.45,
                        color: "var(--color-text-muted)",
                      }}
                    >
                      {card.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
