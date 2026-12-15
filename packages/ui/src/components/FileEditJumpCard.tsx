import { ArrowUpRight, FilePenLine } from "lucide-react";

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
  status,
  autoApproved = false,
  changeId,
  onJumpToDiff,
}: FileEditJumpCardProps) {
  const isRunning = status === "in_progress" || status === "pending";

  return (
    <div
      style={{
        padding: "8px 12px",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-card)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          minWidth: 0,
          flex: 1,
        }}
      >
        <FilePenLine
          size={14}
          strokeWidth={1.75}
          color="var(--color-text-secondary)"
          style={{ flexShrink: 0 }}
        />
        <code
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "12.5px",
            fontWeight: 500,
            color: "var(--color-text-primary)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {filePath}
        </code>

        {typeof additions === "number" || typeof deletions === "number" ? (
          <span
            className="tabular-nums"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontFamily: "var(--font-mono)",
              fontSize: "11.5px",
              fontWeight: 500,
              flexShrink: 0,
            }}
          >
            <span style={{ color: "var(--color-status-ready)" }}>
              +{additions ?? 0}
            </span>
            <span style={{ color: "var(--color-status-danger)" }}>
              -{deletions ?? 0}
            </span>
          </span>
        ) : null}

        {isRunning ? <span className="sl-streaming-dot" /> : null}
      </div>

      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          flexShrink: 0,
        }}
      >
        {autoApproved ? (
          <span
            style={{
              padding: "2px 7px",
              borderRadius: "5px",
              background: "var(--color-status-ready-soft)",
              color: "var(--color-status-ready)",
              fontFamily: "var(--font-mono)",
              fontSize: "10.5px",
              fontWeight: 500,
            }}
          >
            Auto-approved
          </span>
        ) : null}

        <button
          type="button"
          className="sl-btn"
          onClick={() => onJumpToDiff?.(filePath, changeId)}
          style={{ minHeight: "26px", padding: "3px 9px", fontSize: "11.5px" }}
        >
          <span>在右栏查看变更</span>
          <ArrowUpRight size={12.5} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
