import { AlertTriangle } from "lucide-react";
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
    (o) =>
      o.kind === "allow_once" || o.kind === "allow_always" || o.kind === "other",
  );
  const rejectOptions = request.options.filter(
    (o) => o.kind === "reject_once" || o.kind === "reject_always",
  );

  const renderOptionBtn = (opt: PermissionOption, isPrimary: boolean) => {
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
        borderRadius: "12px",
        border: "1px solid var(--color-border-warn)",
        background: "var(--color-bg-card)",
        overflow: "hidden",
      }}
    >
      {/* Amber Warning Header */}
      <div
        style={{
          padding: compact ? "8px 11px" : "9px 14px",
          background: "var(--color-status-warn-soft)",
          borderBottom: "1px solid var(--color-border-warn)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
          <AlertTriangle
            size={14.5}
            strokeWidth={1.85}
            color="var(--color-status-warn)"
          />
          <span
            style={{
              fontSize: "12.5px",
              fontWeight: 600,
              color: "var(--color-status-warn)",
            }}
          >
            需要工具执行授权
          </span>
        </div>

        {request.autoReview?.trigger ? (
          <span
            style={{
              fontSize: "11.5px",
              color: "var(--color-status-warn)",
            }}
          >
            AutoReview 升级：{request.autoReview.trigger}
          </span>
        ) : null}
      </div>

      {/* Body */}
      <div
        style={{
          padding: compact ? "10px 11px" : "12px 14px",
          display: "flex",
          flexDirection: "column",
          gap: "11px",
        }}
      >
        <div
          style={{
            padding: "9px 12px",
            borderRadius: "8px",
            background: "var(--color-bg-code)",
            border: "1px solid var(--color-border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
          }}
        >
          <code
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "12px",
              color: "var(--color-text-primary)",
              wordBreak: "break-word",
            }}
          >
            {request.title}
          </code>

          {request.locations.length > 0 ? (
            <code
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
                color: "var(--color-text-muted)",
                wordBreak: "break-all",
              }}
            >
              {request.locations
                .map((l) => (l.line ? `${l.path}:${l.line}` : l.path))
                .join(", ")}
            </code>
          ) : null}

          {request.rawInput !== undefined && request.rawInput !== null ? (
            <pre
              className="sl-code-scroll"
              style={{
                margin: "3px 0 0",
                maxHeight: "100px",
                overflow: "auto",
                fontFamily: "var(--font-mono)",
                fontSize: "11px",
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
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          {!compact ? (
            <span style={{ fontSize: "11.5px", color: "var(--color-text-muted)" }}>
              选择操作后继续当前回合：
            </span>
          ) : null}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "7px",
              marginLeft: "auto",
            }}
          >
            {rejectOptions.length > 0 ? (
              rejectOptions.map((opt) => renderOptionBtn(opt, false))
            ) : (
              <button
                type="button"
                className="sl-btn sl-btn-danger"
                onClick={() => onSelectOption(request.approvalId, null)}
              >
                拒绝 (Esc)
              </button>
            )}

            {allowOptions
              .slice()
              .reverse()
              .map((opt) =>
                renderOptionBtn(opt, opt.kind === "allow_once"),
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
