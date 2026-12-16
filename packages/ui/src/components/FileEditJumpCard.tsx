import { ChevronRightIcon, FileCode2Icon } from "lucide-react";
import { CommitFile, CommitFileInfo, CommitFilePath } from "../ai-elements/commit";
import { Badge } from "../ui/badge";

export interface FileEditJumpCardProps {
  filePath: string;
  additions?: number | null;
  deletions?: number | null;
  status?: string | null;
  autoApproved?: boolean;
  changeId?: string | null;
  onJumpToDiff?: (filePath: string, changeId?: string | null) => void;
}

export function FileEditJumpCard({
  filePath,
  additions,
  deletions,
  autoApproved = false,
  changeId,
  onJumpToDiff,
}: FileEditJumpCardProps) {
  return (
    <button
      className="group w-full cursor-pointer rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-elevated px-3 py-[9px] text-left transition-colors hover:border-oreo-border hover:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
      onClick={() => onJumpToDiff?.(filePath, changeId)}
      type="button"
    >
      <CommitFile className="p-0 hover:bg-transparent">
        <CommitFileInfo className="gap-2">
          <FileCode2Icon className="size-3.5 shrink-0 text-oreo-secondary" />
          <CommitFilePath className="font-mono text-xs leading-[18px] text-foreground">
            {filePath}
          </CommitFilePath>
          {typeof additions === "number" && additions > 0 ? (
            <span className="tabular-nums font-mono text-[11px] leading-4 text-status-success">
              +{additions}
            </span>
          ) : null}
          {typeof deletions === "number" && deletions > 0 ? (
            <span className="tabular-nums font-mono text-[11px] leading-4 text-status-error">
              -{deletions}
            </span>
          ) : null}
          {autoApproved ? (
            <Badge className="h-[18px] px-1.5 text-[10px]" variant="mint">
              Auto
            </Badge>
          ) : null}
        </CommitFileInfo>

        <div className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-oreo-secondary transition-colors group-hover:text-foreground">
          <span>在右栏查看变更</span>
          <ChevronRightIcon className="size-[13px] text-oreo-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </div>
      </CommitFile>
    </button>
  );
}
