import type { SubagentProgressInfo } from "@sololab/shared-types";
import { Task, TaskContent, TaskItem, TaskTrigger } from "../ai-elements/task";

export interface SubagentProgressCardProps {
  subagent: SubagentProgressInfo;
}

export function SubagentProgressCard({ subagent }: SubagentProgressCardProps) {
  const title = `${subagent.role} · ${subagent.turns} 轮 · ${subagent.toolCalls} 次工具调用`;

  return (
    <Task defaultOpen={false}>
      <TaskTrigger title={title} />
      <TaskContent>
        <SubagentDetails subagent={subagent} />
      </TaskContent>
    </Task>
  );
}

export function SubagentDetails({ subagent }: SubagentProgressCardProps) {
  return (
    <>
      <TaskItem>{subagent.summary}</TaskItem>
      {subagent.detailSteps?.map((step, index) => (
        <TaskItem key={index}>{step}</TaskItem>
      ))}
    </>
  );
}
