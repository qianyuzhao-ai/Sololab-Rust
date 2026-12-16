import type { ToolCallSnapshot } from "@sololab/shared-types";
import { CommitFiles } from "../../ai-elements/commit";
import {
  Task,
  TaskContent,
  TaskItem,
  TaskTrigger,
} from "../../ai-elements/task";
import { Button } from "../../ai-elements/ui/button";
import { FileEditJumpCard } from "../FileEditJumpCard";

export function Activity({
  tools,
  edits,
  onJump,
  onViewAll,
}: {
  tools: ToolCallSnapshot[];
  edits: boolean;
  onViewAll?: () => void;
  onJump?: (path: string, id?: string | null) => void;
}) {
  if (!edits) {
    return (
      <Task>
        <TaskTrigger title={`已完成 ${tools.length} 次读取或搜索`} />
        <TaskContent>
          {tools.map((tool) => (
            <TaskItem key={tool.toolCallId}>
              {tool.title || tool.locations[0]?.path || tool.kind}
              {tool.durationMs != null && ` · ${tool.durationMs} ms`}
            </TaskItem>
          ))}
        </TaskContent>
      </Task>
    );
  }
  const files = new Map<string, ToolCallSnapshot>();
  for (const tool of tools)
    for (const loc of tool.locations) files.set(loc.path, tool);
  return (
    <CommitFiles>
      {Array.from(files, ([path, tool]) => (
        <FileEditJumpCard
          key={path}
          filePath={path}
          changeId={tool.fileChangeId}
          additions={tool.locations.length === 1 ? tool.additions : null}
          deletions={tool.locations.length === 1 ? tool.deletions : null}
          autoApproved={tool.autoReview?.approved}
          onJumpToDiff={onJump}
        />
      ))}
      {onViewAll && (
        <Button variant="outline" onClick={onViewAll}>
          查看全部变更
        </Button>
      )}
    </CommitFiles>
  );
}
