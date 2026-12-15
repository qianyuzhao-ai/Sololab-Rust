import { useState } from "react";
import type { ContextUsageSnapshot } from "@sololab/shared-types";

function formatTokenShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export interface ContextUsageRingProps {
  usage?: ContextUsageSnapshot | null;
}

export function ContextUsageRing({ usage }: ContextUsageRingProps) {
  const [open, setOpen] = useState(false);

  const used = usage?.used ?? 0;
  const size = usage?.size && usage.size > 0 ? usage.size : 200_000;
  const ratio = Math.min(1, Math.max(0, used / size));
  const pct = Math.round(ratio * 100);

  const r = 6.5;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - ratio);

  const strokeColor =
    pct >= 90
      ? "var(--color-status-danger)"
      : pct >= 75
        ? "var(--color-status-warn)"
        : "var(--color-text-secondary)";

  return (
    <div
      style={{ position: "relative", display: "inline-flex", alignItems: "center" }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="sl-footer-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-label={`上下文窗口占用 ${pct}%`}
        style={{ padding: "0 5px", gap: "5px" }}
      >
        <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
          <circle
            cx="9"
            cy="9"
            r={r}
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="1.8"
          />
          <circle
            cx="9"
            cy="9"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 9 9)"
            style={{ transition: "stroke-dashoffset 220ms ease-out" }}
          />
        </svg>
        {used > 0 ? (
          <span
            className="tabular-nums"
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              color: pct >= 75 ? strokeColor : "var(--color-text-muted)",
            }}
          >
            {pct}%
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="tooltip"
          className="sl-menu-popover tabular-nums"
          style={{
            right: 0,
            minWidth: "228px",
            padding: "10px 12px",
            gap: "7px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: "12px",
              fontWeight: 600,
              color: "var(--color-text-primary)",
            }}
          >
            <span>上下文窗口占用</span>
            <span style={{ fontFamily: "var(--font-mono)", color: strokeColor }}>
              {pct}%
            </span>
          </div>

          <div
            style={{
              height: "4px",
              borderRadius: "999px",
              background: "var(--color-bg-subtle)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: "100%",
                background: strokeColor,
                borderRadius: "999px",
              }}
            />
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "11.5px",
              fontFamily: "var(--font-mono)",
              color: "var(--color-text-secondary)",
            }}
          >
            <span>{formatTokenShort(used)} 已用</span>
            <span>上限 {formatTokenShort(size)}</span>
          </div>

          {usage?.turnTokens ? (
            <div
              style={{
                marginTop: "2px",
                paddingTop: "6px",
                borderTop: "1px solid var(--color-border-subtle)",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "4px 10px",
                fontSize: "11px",
                color: "var(--color-text-muted)",
              }}
            >
              <span>输入: {formatTokenShort(usage.turnTokens.inputTokens ?? 0)}</span>
              <span>缓存: {formatTokenShort(usage.turnTokens.cachedReadTokens ?? 0)}</span>
              <span>输出: {formatTokenShort(usage.turnTokens.outputTokens ?? 0)}</span>
              <span>思考: {formatTokenShort(usage.turnTokens.thoughtTokens ?? 0)}</span>
            </div>
          ) : null}

          {typeof usage?.costUsd === "number" && usage.costUsd > 0 ? (
            <div
              style={{
                paddingTop: "5px",
                borderTop: "1px solid var(--color-border-subtle)",
                display: "flex",
                justifyContent: "space-between",
                fontSize: "11px",
                color: "var(--color-text-secondary)",
              }}
            >
              <span>本会话累计成本</span>
              <span style={{ fontFamily: "var(--font-mono)" }}>
                ${usage.costUsd.toFixed(4)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
