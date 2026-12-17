import {
  ChevronRight,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Users,
} from "lucide-react";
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
      className="min-w-0 overflow-hidden rounded-xl border border-border bg-background"
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
        <Users className="size-4" />
        <span className="flex-1 font-medium">子智能体</span>
        <span className="font-mono text-muted-foreground tabular-nums">
          {done}/{agents.length}
        </span>
      </div>
      <div className="h-0.5 bg-muted">
        <div
          className="h-full bg-foreground transition-[width]"
          style={{ width: `${(100 * done) / agents.length}%` }}
        />
      </div>
      <ol className="divide-y divide-border/60">
        {agents.map((agent) => (
          <li key={agent.subagentId}>
            <Collapsible>
              <CollapsibleTrigger className="group/agent flex w-full min-w-0 items-center gap-2 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-muted/40">
                {agent.status === "completed" ? (
                  <CircleCheck className="size-4 shrink-0 text-green-600" />
                ) : agent.status === "failed" ? (
                  <CircleX className="size-4 shrink-0 text-destructive" />
                ) : (
                  <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" />
                )}
                <span className="shrink-0 font-medium">{agent.role}</span>
                <span className="flex-1 truncate text-xs text-muted-foreground">
                  {agent.summary}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {agent.toolCalls} 次调用
                </span>
                <ChevronRight className="size-3.5 shrink-0 transition-transform group-aria-expanded/agent:rotate-90" />
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-2 border-t border-border/50 bg-muted/20 px-3.5 py-3 text-xs wrap-anywhere">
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
