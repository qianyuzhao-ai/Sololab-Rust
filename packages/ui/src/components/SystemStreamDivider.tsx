import { FoldVertical } from "lucide-react";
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
    <div className="my-2 flex items-center gap-3 text-caption text-content-secondary">
      <span className="h-px flex-1 bg-line-subtle" />
      <span className="flex shrink-0 items-center gap-1.5">
        {props.kind === "compaction" && <FoldVertical className="size-3.5" />}
        {props.kind === "compaction" && props.inProgress ? (
          <Shimmer as="span">{label}</Shimmer>
        ) : (
          <span>{label}</span>
        )}
      </span>
      <span className="h-px flex-1 bg-line-subtle" />
    </div>
  );
}
