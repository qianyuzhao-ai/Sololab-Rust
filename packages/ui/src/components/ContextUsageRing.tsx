import type { ContextUsageSnapshot } from "@sololab/shared-types";
import {
  Context,
  ContextCacheUsage,
  ContextContent,
  ContextContentBody,
  ContextContentFooter,
  ContextContentHeader,
  ContextIcon,
  ContextInputUsage,
  ContextOutputUsage,
  ContextReasoningUsage,
  ContextTrigger,
} from "../ai-elements/context";

export interface ContextUsageRingProps {
  usage?: ContextUsageSnapshot | null;
}

export function ContextUsageRing({ usage }: ContextUsageRingProps) {
  const used = usage?.used ?? 0;
  const size = usage?.size && usage.size > 0 ? usage.size : 200_000;
  const ratio = Math.min(1, Math.max(0, used / size));
  const pct = Math.round(ratio * 100);

  const ringColor =
    pct >= 90
      ? "var(--color-status-danger)"
      : pct >= 75
        ? "var(--color-status-warn)"
        : "var(--color-text-secondary)";

  const mappedUsage = usage?.turnTokens
    ? {
        cachedInputTokens: usage.turnTokens.cachedReadTokens ?? 0,
        inputTokens: usage.turnTokens.inputTokens ?? 0,
        outputTokens: usage.turnTokens.outputTokens ?? 0,
        reasoningTokens: usage.turnTokens.thoughtTokens ?? 0,
      }
    : undefined;

  const hasTokenBreakdown = Boolean(
    mappedUsage &&
      (mappedUsage.inputTokens ||
        mappedUsage.outputTokens ||
        mappedUsage.reasoningTokens ||
        mappedUsage.cachedInputTokens),
  );

  return (
    <Context maxTokens={size} usage={mappedUsage} usedTokens={used}>
      <ContextTrigger>
        <button
          aria-label={`上下文窗口占用 ${pct}%`}
          className="sl-footer-trigger tabular-nums"
          style={{ color: ringColor, gap: "5px", padding: "0 6px" }}
          type="button"
        >
          <ContextIcon />
          {used > 0 ? (
            <span
              className="font-mono text-[11px]"
              style={{
                color: pct >= 75 ? ringColor : "var(--color-text-muted)",
              }}
            >
              {pct}%
            </span>
          ) : null}
        </button>
      </ContextTrigger>

      <ContextContent align="end" side="top">
        <ContextContentHeader />
        {hasTokenBreakdown ? (
          <ContextContentBody>
            <ContextInputUsage />
            <ContextCacheUsage />
            <ContextOutputUsage />
            <ContextReasoningUsage />
          </ContextContentBody>
        ) : null}
        {typeof usage?.costUsd === "number" && usage.costUsd > 0 ? (
          <ContextContentFooter>
            <span className="text-muted-foreground">本会话累计成本</span>
            <span className="font-mono tabular-nums">
              ${usage.costUsd.toFixed(4)}
            </span>
          </ContextContentFooter>
        ) : null}
      </ContextContent>
    </Context>
  );
}
