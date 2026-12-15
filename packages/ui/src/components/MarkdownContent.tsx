import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

interface ParsedSegment {
  kind: "prose" | "code";
  lang?: string;
  content: string;
}

function parseMarkdownSegments(text: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: "prose",
        content: text.slice(lastIndex, match.index),
      });
    }
    segments.push({
      kind: "code",
      lang: match[1] || "text",
      content: match[2].replace(/\n$/, ""),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      kind: "prose",
      content: text.slice(lastIndex),
    });
  }

  return segments;
}

function renderInlineFormatting(line: string): ReactNode[] {
  const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={idx}
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "0.9em",
            padding: "1px 5px",
            borderRadius: "var(--radius-xs)",
            background: "var(--color-bg-code)",
            border: "1px solid var(--color-border-subtle)",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return (
        <strong key={idx} style={{ fontWeight: 600 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      style={{
        margin: "8px 0",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-code)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: "30px",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid var(--color-border-subtle)",
          fontSize: "11.5px",
          color: "var(--color-text-muted)",
          fontFamily: "var(--font-mono)",
        }}
      >
        <span>{lang}</span>
        <button
          type="button"
          className="sl-btn sl-btn-ghost"
          onClick={handleCopy}
          aria-label="复制代码"
          style={{ minHeight: "22px", padding: "2px 7px", fontSize: "11.5px" }}
        >
          {copied ? (
            <>
              <Check size={12} strokeWidth={2} />
              <span>已复制</span>
            </>
          ) : (
            <>
              <Copy size={12} strokeWidth={1.75} />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre
        className="sl-code-scroll"
        style={{
          margin: 0,
          padding: "11px 13px",
          overflowX: "auto",
          fontFamily: "var(--font-mono)",
          fontSize: "12.5px",
          lineHeight: 1.55,
          color: "var(--color-text-primary)",
        }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({ text }: { text: string }) {
  const segments = parseMarkdownSegments(text);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        fontSize: "13.5px",
        lineHeight: 1.62,
        maxWidth: "72ch",
        color: "var(--color-text-primary)",
        wordBreak: "break-word",
      }}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === "code") {
          return <CodeBlockCard key={idx} lang={seg.lang || "text"} code={seg.content} />;
        }

        const paragraphs = seg.content
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);

        return paragraphs.map((para, pIdx) => {
          const lines = para.split("\n");
          const isList = lines.every((l) => /^(\s*[-*]|\s*\d+\.)\s+/.test(l));

          if (isList) {
            return (
              <ul
                key={`${idx}-${pIdx}`}
                style={{
                  margin: "2px 0",
                  paddingLeft: "18px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "3px",
                }}
              >
                {lines.map((item, lIdx) => (
                  <li key={lIdx}>
                    {renderInlineFormatting(item.replace(/^(\s*[-*]|\s*\d+\.)\s+/, ""))}
                  </li>
                ))}
              </ul>
            );
          }

          if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
            const headingText = lines[0].replace(/^#{1,3}\s+/, "");
            return (
              <h4
                key={`${idx}-${pIdx}`}
                style={{
                  margin: "6px 0 2px",
                  fontSize: "14px",
                  fontWeight: 600,
                  letterSpacing: "-0.01em",
                }}
              >
                {renderInlineFormatting(headingText)}
              </h4>
            );
          }

          return (
            <p key={`${idx}-${pIdx}`} style={{ margin: 0, whiteSpace: "pre-wrap" }}>
              {lines.map((line, lIdx) => (
                <span key={lIdx}>
                  {renderInlineFormatting(line)}
                  {lIdx < lines.length - 1 ? "\n" : null}
                </span>
              ))}
            </p>
          );
        });
      })}
    </div>
  );
}
