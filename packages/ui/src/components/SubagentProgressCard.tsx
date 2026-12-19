import {
  ChevronRight,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Users,
} from "lucide-react";
import { Progress } from "../ui/progress";
import type { SubagentProgressInfo } from "@sololab/shared-types";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";

export interface SubagentProgressCardProps {
  subagent: SubagentProgressInfo;
}

export function SubagentProgressCard({ subagent }: SubagentProgressCardProps) {
  return <SubagentList agents={[subagent]} />;
}

export function SubagentList({ agents }: { agents: SubagentProgressInfo[] }) {
  const done = agents.filter((a) => a.status === "completed").length;
  return (
    <section
      aria-label="子智能体"
      className="min-w-0 overflow-hidden rounded-panel border border-line-subtle bg-surface-base"
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-caption">
        <Users className="size-4" />
        <span className="flex-1 font-medium">子智能体</span>
        <span className="font-mono text-content-secondary tabular-nums">
          {done}/{agents.length}
        </span>
      </div>
      <Progress aria-label="子智能体完成数" size="xs" value={done} max={agents.length} />
      <ol className="divide-y divide-line-subtle/60">
        {agents.map((agent) => (
          <li key={agent.subagentId}>
            <Collapsible>
              <CollapsibleTrigger variant="row">
                {agent.status === "completed" ? (
                  <CircleCheck className="size-4 shrink-0 text-status-success" />
                ) : agent.status === "failed" ? (
                  <CircleX className="size-4 shrink-0 text-status-error" />
                ) : (
                  <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" />
                )}
                <span className="shrink-0 font-medium">{agent.role}</span>
                <span className="flex-1 truncate text-caption text-content-secondary">
                  {agent.summary}
                </span>
                <span className="shrink-0 text-caption text-content-secondary">
                  {agent.toolCalls} 次调用
                </span>
                <ChevronRight className="size-3.5 shrink-0 transition-transform group-aria-expanded:rotate-90" />
              </CollapsibleTrigger>
              <CollapsibleContent variant="detail">
                <SubagentDetails subagent={agent} />
              </CollapsibleContent>
            </Collapsible>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SubagentDetails({ subagent }: SubagentProgressCardProps) {
  return (
    <>
      <p>
        {subagent.turns} 轮 · {subagent.toolCalls} 次工具调用
      </p>
      <p>{subagent.summary}</p>
      {subagent.detailSteps?.map((step, index) => (
        <p key={index}>{step}</p>
      ))}
    </>
  );
}
