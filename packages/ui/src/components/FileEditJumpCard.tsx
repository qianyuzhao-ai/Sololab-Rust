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
import { Badge } from "../ui/badge";

export interface FileEditJumpCardProps {
  filePath: string;
  additions?: number | null;
  deletions?: number | null;
  autoApproved?: boolean;
  onJumpToDiff?: () => void;
}

export function FileEditJumpCard({
  filePath,
  additions,
  deletions,
  autoApproved = false,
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
        {additions != null && <CommitFileAdditions count={additions} />}
        {deletions != null && <CommitFileDeletions count={deletions} />}
        {onJumpToDiff && (
          <MessageAction
            label={`查看差异：${filePath}`}
            tooltip="查看差异"
            onClick={onJumpToDiff}
          >
            <FileDiff />
          </MessageAction>
        )}
      </CommitFileChanges>
    </CommitFile>
  );
}
