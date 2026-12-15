import { FileDiff, ShieldAlert } from "lucide-react";
import { PermissionApprovalCard, UnifiedDiffViewer } from "@sololab/ui";
import type {
  FileChangeRecord,
  PendingPermissionRequest,
} from "@sololab/shared-types";
import type { InspectorTab } from "../stores/workbenchStore";

export interface InspectorProps {
  open: boolean;
  tab: InspectorTab;
  onSelectTab: (tab: InspectorTab) => void;
  pendingPermissions: PendingPermissionRequest[];
  fileChanges: FileChangeRecord[];
  rollingBackIds: Record<string, boolean>;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onRollbackChange: (sessionId: string, changeId: string) => void;
}

export function Inspector({
  open,
  tab,
  onSelectTab,
  pendingPermissions,
  fileChanges,
  rollingBackIds,
  onResolvePermission,
  onRollbackChange,
}: InspectorProps) {
  if (!open) return null;

  const totalAdditions = fileChanges.reduce((acc, c) => acc + c.additions, 0);
  const totalDeletions = fileChanges.reduce((acc, c) => acc + c.deletions, 0);

  return (
    <aside
      style={{
        width: "328px",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-sidebar)",
        borderLeft: "1px solid var(--color-border-subtle)",
      }}
    >
      {/* Header Tabs */}
      <div
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          gap: "4px",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <button
          type="button"
          onClick={() => onSelectTab("diffs")}
          style={{
            flex: 1,
            height: "30px",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            borderRadius: "var(--radius-sm)",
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
          }}
        >
          <FileDiff size={13.5} strokeWidth={1.75} />
          <span className="tabular-nums">文件变更 ({fileChanges.length})</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab("permissions")}
          style={{
            flex: 1,
            height: "30px",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            borderRadius: "var(--radius-sm)",
            border: "none",
            background:
              tab === "permissions" ? "var(--color-bg-selected)" : "transparent",
            color:
              tab === "permissions"
                ? "var(--color-text-primary)"
                : pendingPermissions.length > 0
                  ? "var(--color-status-warn)"
                  : "var(--color-text-secondary)",
            fontSize: "12px",
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          <ShieldAlert size={13.5} strokeWidth={1.75} />
          <span className="tabular-nums">
            待审批 ({pendingPermissions.length})
          </span>
        </button>
      </div>

      {/* Content Body */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        {tab === "permissions" ? (
          pendingPermissions.length === 0 ? (
            <div
              style={{
                padding: "14px 12px",
                borderRadius: "var(--radius-md)",
                border: "1px dashed var(--color-border-strong)",
                fontSize: "12.5px",
                lineHeight: 1.55,
                color: "var(--color-text-secondary)",
              }}
            >
              当前没有挂起的{" "}
              <code style={{ fontFamily: "var(--font-mono)" }}>
                session/request_permission
              </code>{" "}
              请求。当 Agent 请求修改敏感文件或执行命令时，将在此处及会话底部同步拦截。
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
        ) : fileChanges.length === 0 ? (
          <div
            style={{
              padding: "14px 12px",
              borderRadius: "var(--radius-md)",
              border: "1px dashed var(--color-border-strong)",
              fontSize: "12.5px",
              lineHeight: 1.55,
              color: "var(--color-text-secondary)",
            }}
          >
            当前会话尚无文件修改快照。Agent 通过 ACP 写入或汇报的所有代码变更都将自动生成 Unified Diff 并支持一键回滚。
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
              <span>累计变更 {fileChanges.length} 次</span>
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
                defaultExpanded={idx === 0}
                rollingBack={Boolean(rollingBackIds[change.id])}
                onRollback={onRollbackChange}
              />
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
