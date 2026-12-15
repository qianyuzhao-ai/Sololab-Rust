import { BookmarkCheckIcon, ShieldCheckIcon } from "lucide-react";
import { Checkpoint, CheckpointIcon } from "../ai-elements/checkpoint";

export type SystemStreamDividerProps =
  | {
      kind: "compaction";
      label: string;
      inProgress?: boolean;
    }
  | {
      kind: "guardian";
      title: string;
      meta?: string;
    };

export function SystemStreamDivider(props: SystemStreamDividerProps) {
  if (props.kind === "compaction") {
    return (
      <Checkpoint className="my-0.5" role="status">
        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
          {props.inProgress ? (
            <span className="sl-streaming-dot" />
          ) : (
            <CheckpointIcon>
              <BookmarkCheckIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </CheckpointIcon>
          )}
          <span>{props.label}</span>
        </span>
      </Checkpoint>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 self-start rounded-[7px] border border-border bg-card px-2.5 py-1">
      <ShieldCheckIcon className="size-3.5 shrink-0 text-[var(--color-status-ready)]" />
      <span className="font-medium text-[11.5px] text-muted-foreground">
        {props.title}
      </span>
      {props.meta ? (
        <span className="font-mono text-[11px] text-muted-foreground/80">
          {props.meta}
        </span>
      ) : null}
    </div>
  );
}
