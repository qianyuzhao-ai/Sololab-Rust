import { FileDiff } from "lucide-react";
import {
  CommitFile,
  CommitFileInfo,
  CommitFileIcon,
  CommitFilePath,
  CommitFileChanges,
  CommitFileAdditions,
  CommitFileDeletions,
} from "../ai-elements/commit";
import { MessageAction } from "../ai-elements/message";
import { Badge } from "../ai-elements/ui/badge";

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
    <CommitFile>
      <CommitFileInfo>
        <CommitFileIcon />
        <CommitFilePath title={filePath}>{filePath}</CommitFilePath>
        {autoApproved && <Badge variant="secondary">Auto</Badge>}
      </CommitFileInfo>
      <CommitFileChanges>
        <CommitFileAdditions count={additions ?? 0} />
        <CommitFileDeletions count={deletions ?? 0} />
        {onJumpToDiff && (
          <MessageAction
            label="查看差异"
            tooltip="查看差异"
            onClick={() => onJumpToDiff(filePath, changeId)}
          >
            <FileDiff />
          </MessageAction>
        )}
      </CommitFileChanges>
    </CommitFile>
  );
}
