import { ShieldCheckIcon, SparklesIcon } from "lucide-react";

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
  if (props.kind === "timestamp") {
    return (
      <div className="flex w-full items-center gap-3 py-0.5">
        <div className="h-px flex-1 bg-oreo-border-subtle" />
        <span className="font-mono text-[11px] leading-4 text-oreo-tertiary">
          {props.label}
        </span>
        <div className="h-px flex-1 bg-oreo-border-subtle" />
      </div>
    );
  }

  if (props.kind === "compaction") {
    return (
      <div className="flex w-full items-center gap-3 py-0.5">
        <div className="h-px flex-1 bg-oreo-border-subtle" />
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] leading-4 text-oreo-tertiary">
          <SparklesIcon className="size-3 text-oreo-tertiary" />
          <span>{props.label}</span>
        </span>
        <div className="h-px flex-1 bg-oreo-border-subtle" />
      </div>
    );
  }

  return (
    <div className="flex w-full items-center gap-3 py-0.5">
      <div className="h-px flex-1 bg-oreo-border-subtle" />
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] leading-4 text-oreo-tertiary">
        <ShieldCheckIcon className="size-3 text-status-success" />
        <span>
          {props.title}
          {props.meta ? ` · ${props.meta}` : ""}
        </span>
      </span>
      <div className="h-px flex-1 bg-oreo-border-subtle" />
    </div>
  );
}
