import { useState } from "react";
import { ChevronDown, ChevronRight, Cpu } from "lucide-react";

export interface ThoughtChainBlockProps {
  text: string;
  streaming?: boolean;
}

export function ThoughtChainBlock({ text, streaming }: ThoughtChainBlockProps) {
  const [expanded, setExpanded] = useState(false);

  if (!text.trim()) return null;

  return (
    <div
      style={{
        borderRadius: "var(--radius-sm)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-subtle)",
        maxWidth: "72ch",
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          width: "100%",
          minHeight: "30px",
          padding: "5px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          border: "none",
          background: "transparent",
          color: "var(--color-text-secondary)",
          fontSize: "12px",
          fontWeight: 500,
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Cpu size={13} strokeWidth={1.75} />
          <span>{streaming ? "正在推理思考…" : "推理过程"}</span>
          {streaming ? <span className="sl-streaming-dot" /> : null}
        </span>
        {expanded ? (
          <ChevronDown size={13} strokeWidth={1.75} />
        ) : (
          <ChevronRight size={13} strokeWidth={1.75} />
        )}
      </button>

      {expanded ? (
        <div
          style={{
            padding: "8px 11px 10px",
            borderTop: "1px solid var(--color-border-subtle)",
            fontSize: "12.5px",
            lineHeight: 1.55,
            color: "var(--color-text-secondary)",
            whiteSpace: "pre-wrap",
          }}
        >
          {text}
        </div>
      ) : null}
    </div>
  );
}
