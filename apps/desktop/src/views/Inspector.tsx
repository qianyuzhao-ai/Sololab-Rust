import { FileDiff } from "lucide-react";

export function Inspector() {
  return (
    <aside
      style={{
        width: "288px",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-sidebar)",
        borderLeft: "1px solid var(--color-border-subtle)",
      }}
    >
      <div
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 16px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          borderBottom: "1px solid var(--color-border-subtle)",
          fontSize: "12.5px",
          fontWeight: 500,
          color: "var(--color-text-secondary)",
        }}
      >
        <FileDiff size={15} strokeWidth={1.75} />
        <span>权限审批与 Diff 审查</span>
      </div>

      <div
        style={{
          padding: "16px",
          fontSize: "12.5px",
          lineHeight: 1.6,
          color: "var(--color-text-muted)",
        }}
      >
        当前无待处理的 <code style={{ fontFamily: "var(--font-mono)" }}>session/request_permission</code> 请求或文件写入快照。
      </div>
    </aside>
  );
}
