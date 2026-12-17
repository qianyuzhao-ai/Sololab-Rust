import { CircleDashed } from "lucide-react";
import { useState } from "react";
import type { ContextUsageSnapshot } from "@sololab/shared-types";
import {
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentFooter,
  ContextIcon,
  ContextTrigger,
} from "../ai-elements/context";
import { Progress } from "../ui/progress";

export interface ContextUsageRingProps {
  usage?: ContextUsageSnapshot | null;
}

export function ContextUsageRing({ usage }: ContextUsageRingProps) {
  const [open, setOpen] = useState(false);
  const snapshot = usage && usage.size > 0 ? usage : null;
  const used = snapshot?.used ?? 0;
  const size = snapshot?.size ?? 1;
  const percent = (used / size) * 100;
  const display = percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
  const turn = snapshot?.turnTokens;
  const details = [
    ["输入", turn?.inputTokens],
    ["输出", turn?.outputTokens],
    ["推理", turn?.thoughtTokens],
    ["缓存读取", turn?.cachedReadTokens],
  ] as const;

  return (
    <Context
      open={open}
      onOpenChange={setOpen}
      closeDelay={120}
      maxTokens={size}
      usedTokens={Math.min(used, size)}
    >
      <ContextTrigger>
        <button
          type="button"
          aria-label={snapshot ? `上下文已用 ${display}` : "暂无上下文用量"}
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="ml-auto grid size-[18px] shrink-0 place-items-center rounded-md text-oreo-secondary hover:text-foreground [&_svg]:size-[18px]"
        >
          {snapshot ? <ContextIcon /> : <CircleDashed />}
        </button>
      </ContextTrigger>
      <ContextContent side="top" align="end" sideOffset={10} className="text-xs tabular-nums">
        <ContextContentBody className="space-y-2">
          <div className="flex justify-between font-medium">
            上下文用量
            {snapshot && <span>{display}</span>}
          </div>
          {snapshot ? (
            <>
              <Progress className="h-1.5" value={Math.min(percent, 100)} aria-label="上下文用量" />
              <p className="text-oreo-secondary">
                已用 {used.toLocaleString()} / {size.toLocaleString()} Tokens
              </p>
            </>
          ) : (
            <p className="text-oreo-secondary">当前会话尚未上报上下文用量。</p>
          )}
        </ContextContentBody>
        {details.some(([, value]) => value != null) && (
          <ContextContentBody className="space-y-1.5">
            <p className="font-medium">本轮 Tokens</p>
            {details.map(([label, value]) => value != null && (
              <div key={label} className="flex justify-between">
                <span className="text-oreo-secondary">{label}</span>
                {value.toLocaleString()}
              </div>
            ))}
          </ContextContentBody>
        )}
        {snapshot?.costUsd != null && (
          <ContextContentFooter>
            <span>累计费用</span>
            {snapshot.costUsd.toLocaleString("en-US", {
              style: "currency", currency: "USD", maximumFractionDigits: 6,
            })}
          </ContextContentFooter>
        )}
      </ContextContent>
    </Context>
  );
}
