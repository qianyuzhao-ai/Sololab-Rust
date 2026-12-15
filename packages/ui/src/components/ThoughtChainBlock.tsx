import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";

export interface ThoughtChainBlockProps {
  text: string;
  streaming?: boolean;
  durationSeconds?: number | null;
  defaultExpanded?: boolean;
}

export function ThoughtChainBlock({
  text,
  streaming = false,
  durationSeconds,
  defaultExpanded = false,
}: ThoughtChainBlockProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [elapsed, setElapsed] = useState<number>(durationSeconds ?? 1);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (typeof durationSeconds === "number" && durationSeconds > 0) {
      setElapsed(durationSeconds);
      return;
    }
    if (!streaming) return;
    startedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)));
    }, 500);
    return () => window.clearInterval(timer);
  }, [streaming, durationSeconds]);

  const latestPreviewLine = useMemo(() => {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    return lines[lines.length - 1] ?? "";
  }, [text]);

  if (!text.trim() && !streaming) return null;

  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
      <div>
        <button
          type="button"
          className="sl-compact-row tabular-nums"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          style={{ maxWidth: "100%" }}
        >
          <Sparkles
            size={13.5}
            strokeWidth={1.75}
            color={
              streaming ? "var(--color-text-code-accent)" : "var(--color-text-muted)"
            }
            style={{ flexShrink: 0 }}
          />
          {streaming ? (
            <>
              <span style={{ color: "var(--color-text-code-accent)" }}>
                思考中… {elapsed}s
              </span>
              {latestPreviewLine ? (
                <span
                  style={{
                    color: "var(--color-text-muted)",
                    fontWeight: 400,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "46ch",
                  }}
                >
                  · {latestPreviewLine}
                </span>
              ) : null}
            </>
          ) : (
            <span>已思考 {elapsed} 秒</span>
          )}
          {expanded ? (
            <ChevronDown size={13.5} strokeWidth={1.75} color="var(--color-text-muted)" />
          ) : (
            <ChevronRight size={13.5} strokeWidth={1.75} color="var(--color-text-muted)" />
          )}
        </button>
      </div>

      {expanded ? (
        <div
          style={{
            display: "flex",
            gap: "12px",
            paddingLeft: "6px",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: "2px",
              borderRadius: "2px",
              background: "var(--color-border-strong)",
              flexShrink: 0,
            }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              fontSize: "12.5px",
              lineHeight: 1.6,
              color: "var(--color-text-secondary)",
              whiteSpace: "pre-wrap",
            }}
          >
            {paragraphs.length > 0
              ? paragraphs.map((p, idx) => (
                  <p key={idx} style={{ margin: 0 }}>
                    {p}
                  </p>
                ))
              : text}
          </div>
        </div>
      ) : null}
    </div>
  );
}
