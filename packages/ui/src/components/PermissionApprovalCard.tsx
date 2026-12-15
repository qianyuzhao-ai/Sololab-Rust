import { ShieldAlert } from "lucide-react";
import type {
  PendingPermissionRequest,
  PermissionOption,
} from "@sololab/shared-types";

export interface PermissionApprovalCardProps {
  request: PendingPermissionRequest;
  onSelectOption: (approvalId: string, optionId: string | null) => void;
  compact?: boolean;
}

export function PermissionApprovalCard({
  request,
  onSelectOption,
  compact = false,
}: PermissionApprovalCardProps) {
  const allowOptions = request.options.filter(
    (o) => o.kind === "allow_once" || o.kind === "allow_always" || o.kind === "other",
  );
  const rejectOptions = request.options.filter(
    (o) => o.kind === "reject_once" || o.kind === "reject_always",
  );

  const renderOptionBtn = (opt: PermissionOption, idx: number) => {
    const isPrimary = opt.kind === "allow_once" || (idx === 0 && allowOptions.length > 0);
    const isDanger = opt.kind === "reject_once" || opt.kind === "reject_always";
    const cls = isPrimary
      ? "sl-btn sl-btn-primary"
      : isDanger
        ? "sl-btn sl-btn-danger"
        : "sl-btn";

    return (
      <button
        key={opt.optionId}
        type="button"
        className={cls}
        onClick={() => onSelectOption(request.approvalId, opt.optionId)}
      >
        {opt.name}
      </button>
    );
  };

  return (
    <div
      role="region"
      aria-label={`权限请求: ${request.title}`}
      style={{
        padding: compact ? "11px 12px" : "13px 15px",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-strong)",
        background: "var(--color-bg-elevated)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        maxWidth: compact ? "100%" : "72ch",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "9px" }}>
        <ShieldAlert
          size={16}
          strokeWidth={1.75}
          color="var(--color-status-warn)"
          style={{ marginTop: "1px", flexShrink: 0 }}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: "3px", minWidth: 0 }}>
          <span
            style={{
              fontSize: "13px",
              fontWeight: 600,
              color: "var(--color-text-primary)",
            }}
          >
            {request.title}
          </span>
          {request.locations.length > 0 ? (
            <code
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "11.5px",
                color: "var(--color-text-secondary)",
                wordBreak: "break-all",
              }}
            >
              {request.locations
                .map((l) => (l.line ? `${l.path}:${l.line}` : l.path))
                .join(", ")}
            </code>
          ) : null}
        </div>
      </div>

      {request.rawInput !== undefined && request.rawInput !== null ? (
        <pre
          className="sl-code-scroll"
          style={{
            margin: 0,
            padding: "8px 10px",
            maxHeight: "120px",
            overflow: "auto",
            borderRadius: "var(--radius-sm)",
            background: "var(--color-bg-code)",
            border: "1px solid var(--color-border-subtle)",
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            lineHeight: 1.45,
            color: "var(--color-text-secondary)",
            whiteSpace: "pre-wrap",
          }}
        >
          {typeof request.rawInput === "string"
            ? request.rawInput
            : JSON.stringify(request.rawInput, null, 2)}
        </pre>
      ) : null}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
          {allowOptions.map((opt, idx) => renderOptionBtn(opt, idx))}
        </div>

        {/* Separate destructive / reject actions visually per design foundations */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {rejectOptions.length > 0 ? (
            rejectOptions.map((opt) => renderOptionBtn(opt, 99))
          ) : (
            <button
              type="button"
              className="sl-btn sl-btn-danger"
              onClick={() => onSelectOption(request.approvalId, null)}
            >
              拒绝
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
