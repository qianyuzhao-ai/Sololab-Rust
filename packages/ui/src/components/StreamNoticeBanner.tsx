import { AlertCircle, Info, RefreshCw } from "lucide-react";
import type { StreamNoticeInfo } from "@sololab/shared-types";

export interface StreamNoticeBannerProps {
  notice: StreamNoticeInfo;
  onAction?: (notice: StreamNoticeInfo) => void;
}

export function StreamNoticeBanner({
  notice,
  onAction,
}: StreamNoticeBannerProps) {
  const isError = notice.severity === "error";
  const isWarn = notice.severity === "warning";

  const bg = isError
    ? "var(--color-status-danger-soft)"
    : isWarn
      ? "var(--color-status-warn-soft)"
      : "var(--color-bg-card)";

  const border = isError
    ? "var(--color-border-danger)"
    : isWarn
      ? "var(--color-border-warn)"
      : "var(--color-border-subtle)";

  const accent = isError
    ? "var(--color-status-danger)"
    : isWarn
      ? "var(--color-status-warn)"
      : "var(--color-text-code-accent)";

  return (
    <div
      role={isError ? "alert" : "status"}
      style={{
        padding: "10px 13px",
        borderRadius: "10px",
        border: `1px solid ${border}`,
        background: bg,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "9px",
          minWidth: 0,
        }}
      >
        {isWarn ? (
          <RefreshCw
            size={14.5}
            strokeWidth={1.8}
            color={accent}
            style={{ marginTop: "2px", flexShrink: 0 }}
          />
        ) : isError ? (
          <AlertCircle
            size={15}
            strokeWidth={1.8}
            color={accent}
            style={{ marginTop: "2px", flexShrink: 0 }}
          />
        ) : (
          <Info
            size={14.5}
            strokeWidth={1.8}
            color={accent}
            style={{ marginTop: "2px", flexShrink: 0 }}
          />
        )}

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: "12.5px",
              fontWeight: 500,
              color: accent,
            }}
          >
            {notice.title}
          </span>
          {notice.description ? (
            <span
              style={{
                fontSize: "11.5px",
                lineHeight: 1.45,
                color: "var(--color-text-secondary)",
              }}
            >
              {notice.description}
            </span>
          ) : null}
        </div>
      </div>

      {notice.actionLabel && onAction ? (
        <button
          type="button"
          className="sl-btn"
          onClick={() => onAction(notice)}
          style={{
            borderColor: border,
            color: isError ? accent : "var(--color-text-primary)",
            flexShrink: 0,
          }}
        >
          {notice.actionLabel}
        </button>
      ) : null}
    </div>
  );
}
