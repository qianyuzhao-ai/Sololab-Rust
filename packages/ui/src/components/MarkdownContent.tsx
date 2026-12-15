import { useState, type ReactNode } from "react";
import { Check, Copy, FileCode2 } from "lucide-react";

interface ParsedSegment {
  kind: "prose" | "code";
  lang?: string;
  content: string;
}

function parseMarkdownSegments(text: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+.:/-]*)\n?([\s\S]*?)```/g;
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

  // Gracefully render unclosed streaming code fences without flickering
  const remaining = text.slice(lastIndex);
  const unclosedIdx = remaining.indexOf("```");
  if (unclosedIdx >= 0) {
    if (unclosedIdx > 0) {
      segments.push({
        kind: "prose",
        content: remaining.slice(0, unclosedIdx),
      });
    }
    const afterTicks = remaining.slice(unclosedIdx + 3);
    const nl = afterTicks.indexOf("\n");
    const lang = nl >= 0 ? afterTicks.slice(0, nl).trim() : "";
    const codeBody = nl >= 0 ? afterTicks.slice(nl + 1) : "";
    segments.push({
      kind: "code",
      lang: lang || "code",
      content: codeBody,
    });
  } else if (remaining.length > 0) {
    segments.push({
      kind: "prose",
      content: remaining,
    });
  }

  return segments;
}

function renderInlineFormatting(
  line: string,
  onClickFileRef?: (filePath: string) => void,
): ReactNode[] {
  const parts = line.split(
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g,
  );
  return parts.map((part, idx) => {
    // Markdown links: [label](href) — highlight file references as clickable pills
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      const isFileLink =
        href.startsWith("file://") ||
        href.startsWith("/") ||
        /\.[a-z]{1,5}(:\d+|#L\d+)?$/i.test(label);

      if (isFileLink) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onClickFileRef?.(label)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: "1px 6px",
              margin: "0 2px",
              borderRadius: "5px",
              border: "1px solid var(--color-border-subtle)",
              background: "var(--color-bg-code)",
              color: "var(--color-text-code-accent)",
              fontFamily: "var(--font-mono)",
              fontSize: "12px",
              cursor: onClickFileRef ? "pointer" : "default",
              verticalAlign: "baseline",
            }}
          >
            <FileCode2 size={11.5} strokeWidth={1.75} />
            <span>{label}</span>
          </button>
        );
      }

      return (
        <a
          key={idx}
          href={href}
          target="_blank"
          rel="noreferrer"
          style={{
            color: "var(--color-text-code-accent)",
            textDecoration: "underline",
            textUnderlineOffset: "3px",
          }}
        >
          {label}
        </a>
      );
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      const inner = part.slice(1, -1);
      return (
        <code
          key={idx}
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "0.9em",
            padding: "1px 5px",
            borderRadius: "5px",
            background: "var(--color-bg-code)",
            border: "1px solid var(--color-border-subtle)",
            color: "var(--color-text-code-accent)",
          }}
        >
          {inner}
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
        margin: "4px 0",
        borderRadius: "10px",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-code)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: "32px",
          padding: "0 12px",
          background: "var(--color-bg-card)",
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
          style={{ minHeight: "22px", padding: "2px 7px", fontSize: "11px" }}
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
          padding: "11px 14px",
          overflowX: "auto",
          fontFamily: "var(--font-mono)",
          fontSize: "12px",
          lineHeight: 1.58,
          color: "var(--color-text-primary)",
        }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export interface MarkdownContentProps {
  text: string;
  streaming?: boolean;
  onClickFileRef?: (filePath: string) => void;
}

export function MarkdownContent({
  text,
  streaming = false,
  onClickFileRef,
}: MarkdownContentProps) {
  const segments = parseMarkdownSegments(text);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        fontSize: "13.5px",
        lineHeight: 1.65,
        color: "var(--color-text-primary)",
        wordBreak: "break-word",
      }}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === "code") {
          return (
            <CodeBlockCard
              key={idx}
              lang={seg.lang || "text"}
              code={seg.content}
            />
          );
        }

        const paragraphs = seg.content
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);

        return paragraphs.map((para, pIdx) => {
          const lines = para.split("\n");
          const isList = lines.every((l) => /^(\s*[-*•]|\s*\d+\.)\s+/.test(l));

          if (isList) {
            return (
              <ul
                key={`${idx}-${pIdx}`}
                style={{
                  margin: "2px 0",
                  paddingLeft: "18px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  color: "var(--color-text-secondary)",
                }}
              >
                {lines.map((item, lIdx) => (
                  <li key={lIdx}>
                    {renderInlineFormatting(
                      item.replace(/^(\s*[-*•]|\s*\d+\.)\s+/, ""),
                      onClickFileRef,
                    )}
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
                {renderInlineFormatting(headingText, onClickFileRef)}
              </h4>
            );
          }

          return (
            <p
              key={`${idx}-${pIdx}`}
              style={{ margin: 0, whiteSpace: "pre-wrap" }}
            >
              {lines.map((line, lIdx) => (
                <span key={lIdx}>
                  {renderInlineFormatting(line, onClickFileRef)}
                  {lIdx < lines.length - 1 ? "\n" : null}
                </span>
              ))}
            </p>
          );
        });
      })}

      {streaming ? (
        <span
          className="sl-streaming-dot"
          style={{ display: "inline-block", marginTop: "2px" }}
        />
      ) : null}
    </div>
  );
}
