import { ShieldCheck } from "lucide-react";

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
      <div
        role="status"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          margin: "2px 0",
        }}
      >
        <div
          style={{
            flex: 1,
            height: "1px",
            background: "var(--color-border-subtle)",
          }}
        />
        <span
          className="tabular-nums"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            fontFamily: "var(--font-mono)",
            fontSize: "11px",
            color: "var(--color-text-muted)",
          }}
        >
          {props.inProgress ? <span className="sl-streaming-dot" /> : null}
          <span>{props.label}</span>
        </span>
        <div
          style={{
            flex: 1,
            height: "1px",
            background: "var(--color-border-subtle)",
          }}
        />
      </div>
    );
  }

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        padding: "5px 10px",
        borderRadius: "7px",
        background: "var(--color-bg-card)",
        border: "1px solid var(--color-border-subtle)",
        alignSelf: "flex-start",
      }}
    >
      <ShieldCheck
        size={13.5}
        strokeWidth={1.75}
        color="var(--color-status-ready)"
      />
      <span
        style={{
          fontSize: "11.5px",
          fontWeight: 500,
          color: "var(--color-text-secondary)",
        }}
      >
        {props.title}
      </span>
      {props.meta ? (
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "11px",
            color: "var(--color-text-muted)",
          }}
        >
          {props.meta}
        </span>
      ) : null}
    </div>
  );
}
