import { CircleDashed } from "lucide-react";
import { useState } from "react";
import type { ContextUsageSnapshot } from "@sololab/shared-types";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../ui/hover-card";
import { Button } from "../ui/button";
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
    <HoverCard open={open} onOpenChange={setOpen} openDelay={0} closeDelay={120}>
      <HoverCardTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={snapshot ? `上下文已用 ${display}` : "暂无上下文用量"}
          aria-expanded={open}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          className="ml-auto"
        >
          {snapshot ? <UsageIcon percent={Math.min(percent, 100)} /> : <CircleDashed />}
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="end" sideOffset={10} padding="none">
        <div className="text-caption tabular-nums divide-y">
          <div className="w-full p-3 space-y-2">
            <div className="flex justify-between font-medium">
              上下文用量
              {snapshot && <span>{display}</span>}
            </div>
            {snapshot ? (
              <>
                <Progress size="sm" value={Math.min(percent, 100)} aria-label="上下文用量" />
                <p className="text-content-secondary">
                  已用 {used.toLocaleString()} / {size.toLocaleString()} Tokens
                </p>
              </>
            ) : (
              <p className="text-content-secondary">当前会话尚未上报上下文用量。</p>
            )}
          </div>
          {details.some(([, value]) => value != null) && (
            <div className="w-full p-3 space-y-1.5">
              <p className="font-medium">本轮 Tokens</p>
              {details.map(([label, value]) => value != null && (
                <div key={label} className="flex justify-between">
                  <span className="text-content-secondary">{label}</span>
                  {value.toLocaleString()}
                </div>
              ))}
            </div>
          )}
          {snapshot?.costUsd != null && (
            <div className="flex items-center justify-between gap-3 bg-surface-panel p-3">
              <span>累计费用</span>
              {snapshot.costUsd.toLocaleString("en-US", {
                style: "currency", currency: "USD", maximumFractionDigits: 6,
              })}
            </div>
          )}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

function UsageIcon({ percent }: { percent: number }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" opacity="0.25" />
      <circle
        cx="12"
        cy="12"
        r="10"
        opacity="0.7"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - percent}
        strokeLinecap="round"
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}
