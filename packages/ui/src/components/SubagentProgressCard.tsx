import type { SubagentProgressInfo } from "@sololab/shared-types";
import {
  Task,
  TaskContent,
  TaskItem,
  TaskTrigger,
} from "../ai-elements/task";
import { Badge } from "../ui/badge";

export interface SubagentProgressCardProps {
  subagent: SubagentProgressInfo;
}

export function SubagentProgressCard({ subagent }: SubagentProgressCardProps) {
  const title = `${subagent.role} · ${subagent.turns} 轮 · ${subagent.toolCalls} 次工具调用`;

  return (
    <Task
      className="rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-elevated px-3 py-2"
      defaultOpen={false}
    >
      <div className="flex items-center justify-between gap-2">
        <TaskTrigger className="flex-1" title={title} />
        <Badge className="h-[18px] px-1.5 text-[10px]" variant="purple">
          Subagent
        </Badge>
      </div>
      <TaskContent>
        <TaskItem className="text-xs leading-5 text-oreo-secondary">
          {subagent.summary}
        </TaskItem>
        {subagent.detailSteps?.map((step, idx) => (
          <TaskItem
            className="font-mono text-[11px] text-oreo-tertiary"
            key={`${idx}-${step}`}
          >
            {step}
          </TaskItem>
        ))}
      </TaskContent>
    </Task>
  );
}
