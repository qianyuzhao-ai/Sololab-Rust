import { ChevronRight, FileDiff, FilePenLine, FileText, Globe, Search } from "lucide-react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import { Button } from "../../ui/button";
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
  if (!edits)
    return (
      <details className="group/reads border-b border-oreo-border-subtle pb-2 text-[13px]">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-oreo-secondary">
          <ChevronRight size={15} className="group-open/reads:rotate-90" />
          查看执行过程
          <span className="ml-auto text-xs">
            读取与搜索 · {tools.length} 次
          </span>
        </summary>
        {tools.map((tool) => (
          <div
            key={tool.toolCallId}
            className="flex items-center gap-2 py-1.5 pl-6"
          >
            {tool.kind === "search" ? (
              <Search size={14} />
            ) : tool.kind === "fetch" ? (
              <Globe size={14} />
            ) : (
              <FileText size={14} />
            )}
            <span className="min-w-0 flex-1 truncate">
              {tool.title || tool.locations[0]?.path || tool.kind}
            </span>
            {tool.durationMs != null && (
              <span className="font-mono text-xs text-oreo-secondary">
                {tool.durationMs} ms
              </span>
            )}
          </div>
        ))}
      </details>
    );
  const files = new Map<string, ToolCallSnapshot>();
  for (const tool of tools)
    for (const loc of tool.locations) files.set(loc.path, tool);
  const changes = [...files.values()];
  const totals = (key: "additions" | "deletions") =>
    changes.every((t) => t.locations.length === 1 && t[key] != null)
      ? changes.reduce((sum, t) => sum + (t[key] ?? 0), 0)
      : null;
  const added = totals("additions"),
    removed = totals("deletions");
  return (
    <div className="rounded-[14px] border border-oreo-border px-[15px] py-[13px]">
      <div className="mb-2 flex min-h-[37px] flex-wrap items-center gap-[9px] border-b border-oreo-border-subtle pb-2 text-sm font-medium">
        <FilePenLine size={16} />
        <span className="flex-1">{files.size} 个文件已修改</span>
        {added !== null && (
          <span className="font-mono text-xs text-status-success">
            +{added}
          </span>
        )}
        {removed !== null && (
          <span className="font-mono text-xs text-status-error">
            −{removed}
          </span>
        )}
        {onViewAll && (
          <Button
            variant="outline"
            size="sm"
            className="h-[26px] rounded-lg shadow-none"
            onClick={onViewAll}
          >
            查看全部
          </Button>
        )}
      </div>
      {Array.from(files, ([path, t]) => (
        <button
          key={path}
          type="button"
          title={path}
          disabled={!onJump}
          onClick={() => onJump?.(path, t.fileChangeId)}
          className="flex min-h-7 w-full items-center gap-[9px] rounded-md [&+button]:mt-2 text-left text-[13px] enabled:cursor-pointer enabled:hover:bg-oreo-hover"
        >
          <FileDiff size={15} />
          <span className="min-w-0 flex-1 truncate">{path}</span>
          {t.locations.length === 1 && (
            <>
              {t.additions != null && (
                <span className="font-mono text-xs text-status-success">
                  +{t.additions}
                </span>
              )}
              {t.deletions != null && t.deletions > 0 && (
                <span className="font-mono text-xs text-status-error">
                  −{t.deletions}
                </span>
              )}
            </>
          )}
          {onJump && <ChevronRight size={14} />}
        </button>
      ))}
    </div>
  );
}
