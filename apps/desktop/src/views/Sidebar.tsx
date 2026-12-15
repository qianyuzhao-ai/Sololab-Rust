import { FolderGit2, ShieldCheck } from "lucide-react";
import type { WorkspaceProject } from "@sololab/shared-types";

export interface SidebarProps {
  workspaces: WorkspaceProject[];
  onOpenDoctor: () => void;
}

export function Sidebar({ workspaces, onOpenDoctor }: SidebarProps) {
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
      {/* macOS Overlay Traffic-Light Drag Region */}
      <div
        data-tauri-drag-region
        style={{
          height: "48px",
          paddingLeft: "84px",
          paddingRight: "14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <span
          data-tauri-drag-region
          style={{
            fontSize: "13px",
            fontWeight: 600,
            letterSpacing: "-0.01em",
            color: "var(--color-text-primary)",
          }}
        >
          Sololab
        </span>
      </div>

      <div
        style={{
          flex: 1,
          padding: "14px 10px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          overflowY: "auto",
        }}
      >
        <div
          style={{
            padding: "0 6px",
            fontSize: "11px",
            fontWeight: 600,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: "var(--color-text-muted)",
          }}
        >
          工作区
        </div>

        {workspaces.length === 0 ? (
          <div
            style={{
              padding: "12px",
              borderRadius: "var(--radius-md)",
              border: "1px dashed var(--color-border-strong)",
              fontSize: "12.5px",
              lineHeight: 1.5,
              color: "var(--color-text-secondary)",
            }}
          >
            尚未添加本地仓库。阶段二将接入工作区目录持久化与会话树。
          </div>
        ) : (
          workspaces.map((ws) => (
            <div
              key={ws.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 10px",
                borderRadius: "var(--radius-sm)",
                fontSize: "13px",
                color: "var(--color-text-primary)",
              }}
            >
              <FolderGit2 size={15} strokeWidth={1.75} />
              <span>{ws.name}</span>
            </div>
          ))
        )}
      </div>

      <div
        style={{
          padding: "10px",
          borderTop: "1px solid var(--color-border-subtle)",
        }}
      >
        <button
          type="button"
          onClick={onOpenDoctor}
          style={{
            width: "100%",
            minHeight: "36px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "8px 10px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--color-border-subtle)",
            background: "var(--color-bg-elevated)",
            color: "var(--color-text-primary)",
            fontSize: "12.5px",
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          <ShieldCheck size={15} strokeWidth={1.75} />
          <span>CLI 与 ACP 环境中心</span>
        </button>
      </div>
    </aside>
  );
}
