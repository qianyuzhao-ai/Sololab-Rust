import type { ContextUsageSnapshot } from "@sololab/shared-types";
import {
  Context,
  ContextCacheUsage,
  ContextContent,
  ContextContentBody,
  ContextContentFooter,
  ContextContentHeader,
  ContextInputUsage,
  ContextOutputUsage,
  ContextReasoningUsage,
  ContextTrigger,
  ContextIcon,
} from "../ai-elements/context";

export interface ContextUsageRingProps {
  usage?: ContextUsageSnapshot | null;
}

export function ContextUsageRing({ usage }: ContextUsageRingProps) {
  const used = usage?.used ?? 0;
  if (!usage || usage.size <= 0) return null;
  const size = usage.size;

  const mappedUsage = usage?.turnTokens
    ? {
        cachedInputTokens: usage.turnTokens.cachedReadTokens ?? 0,
        inputTokens: usage.turnTokens.inputTokens ?? 0,
        outputTokens: usage.turnTokens.outputTokens ?? 0,
        reasoningTokens: usage.turnTokens.thoughtTokens ?? 0,
      }
    : undefined;

  return (
    <Context maxTokens={size} usage={mappedUsage} usedTokens={used}>
      <ContextTrigger>
        <button
          type="button"
          aria-label={`上下文已用 ${Math.round((used / size) * 100)}%`}
          className="grid size-7 shrink-0 place-items-center rounded-lg text-oreo-secondary hover:bg-oreo-hover"
        >
          <ContextIcon />
        </button>
      </ContextTrigger>
      <ContextContent>
        <ContextContentHeader />
        <ContextContentBody>
          <ContextInputUsage />
          <ContextOutputUsage />
          <ContextReasoningUsage />
          <ContextCacheUsage />
        </ContextContentBody>
        <ContextContentFooter />
      </ContextContent>
    </Context>
  );
}
