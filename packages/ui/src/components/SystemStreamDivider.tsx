import { Checkpoint, CheckpointIcon } from "../ai-elements/checkpoint";
import { Shimmer } from "../ai-elements/shimmer";

export type SystemStreamDividerProps =
  | {
      kind: "timestamp";
      label: string;
    }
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
  const label =
    props.kind === "guardian"
      ? [props.title, props.meta].filter(Boolean).join(" · ")
      : props.label;
  return (
    <Checkpoint>
      <CheckpointIcon />
      {props.kind === "compaction" && props.inProgress ? (
        <Shimmer>{label}</Shimmer>
      ) : (
        <span className="shrink-0 text-sm">{label}</span>
      )}
    </Checkpoint>
  );
}
