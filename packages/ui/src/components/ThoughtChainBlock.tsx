import { useMemo } from "react";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "../ai-elements/reasoning";
import { Shimmer } from "../ai-elements/shimmer";

export interface ThoughtChainBlockProps {
  text: string;
  streaming?: boolean;
  durationSeconds?: number | null;
  defaultExpanded?: boolean;
}

export function ThoughtChainBlock({
  text,
  streaming = false,
  durationSeconds,
  defaultExpanded,
}: ThoughtChainBlockProps) {
  const latestPreviewLine = useMemo(() => {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    return lines[lines.length - 1] ?? "";
  }, [text]);

  if (!text.trim() && !streaming) return null;

  return (
    <Reasoning
      defaultOpen={defaultExpanded ?? false}
      duration={
        typeof durationSeconds === "number" && durationSeconds > 0
          ? durationSeconds
          : undefined
      }
      isStreaming={streaming}
    >
      <ReasoningTrigger
        className="max-w-full"
        getThinkingMessage={(isStreaming, dur) => {
          if (isStreaming) {
            return (
              <span className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden">
                <Shimmer duration={1.5}>
                  {dur ? `思考中… ${dur}s` : "思考中…"}
                </Shimmer>
                {latestPreviewLine ? (
                  <span className="max-w-[44ch] truncate font-normal text-muted-foreground/80">
                    · {latestPreviewLine}
                  </span>
                ) : null}
              </span>
            );
          }
          return (
            <span className="tabular-nums">
              {dur !== undefined ? `已思考 ${dur} 秒` : "已思考片刻"}
            </span>
          );
        }}
      />
      <ReasoningContent>{text}</ReasoningContent>
    </Reasoning>
  );
}
