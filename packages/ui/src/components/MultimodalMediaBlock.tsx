import { FileText, Volume2 } from "lucide-react";
import type { MultimodalStreamItem } from "@sololab/shared-types";

export interface MultimodalMediaBlockProps {
  items: MultimodalStreamItem[];
}

export function MultimodalMediaBlock({ items }: MultimodalMediaBlockProps) {
  if (items.length === 0) return null;

  const images = items.filter((i) => i.type === "image");
  const capsules = items.filter((i) => i.type !== "image");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {images.map((img) => {
        if (img.type !== "image") return null;
        return (
          <div
            key={img.id}
            style={{
              borderRadius: "12px",
              border: "1px solid var(--color-border-subtle)",
              background: "var(--color-bg-card)",
              overflow: "hidden",
            }}
          >
            {img.dataUrl ? (
              <img
                src={img.dataUrl}
                alt={img.title}
                style={{
                  display: "block",
                  width: "100%",
                  maxHeight: "280px",
                  objectFit: "contain",
                  background: "var(--color-bg-code)",
                }}
              />
            ) : (
              <div
                style={{
                  padding: "22px 24px",
                  background: "var(--color-bg-code)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "14px",
                  flexWrap: "wrap",
                }}
              >
                {(
                  img.diagramNodes ?? [
                    { title: "CLI Stdio", subtitle: "NDJSON Stream" },
                    { title: "ACP Multiplexer", subtitle: "Session Router", active: true },
                    { title: "Main Stage UI", subtitle: "Reactive Store" },
                  ]
                ).map((node, idx, arr) => (
                  <div
                    key={node.title}
                    style={{ display: "inline-flex", alignItems: "center", gap: "14px" }}
                  >
                    <div
                      style={{
                        padding: "9px 14px",
                        borderRadius: "8px",
                        background: "var(--color-bg-card)",
                        border: `1px solid ${
                          node.active
                            ? "var(--color-border-strong)"
                            : "var(--color-border-subtle)"
                        }`,
                        textAlign: "center",
                      }}
                    >
                      <div
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          color: node.active
                            ? "var(--color-text-code-accent)"
                            : "var(--color-text-primary)",
                        }}
                      >
                        {node.title}
                      </div>
                      <div
                        style={{
                          fontSize: "10.5px",
                          color: "var(--color-text-muted)",
                          marginTop: "2px",
                        }}
                      >
                        {node.subtitle}
                      </div>
                    </div>
                    {idx < arr.length - 1 ? (
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: "13px",
                          color: "var(--color-text-muted)",
                        }}
                      >
                        →
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            <div
              style={{
                padding: "8px 12px",
                borderTop: "1px solid var(--color-border-subtle)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                fontSize: "11.5px",
                color: "var(--color-text-secondary)",
              }}
            >
              <span>
                {img.mimeType} · {img.title}
                {img.sourceLabel ? `（${img.sourceLabel}）` : ""}
              </span>
              <span
                style={{
                  color: "var(--color-text-code-accent)",
                  fontWeight: 500,
                }}
              >
                内联多模态产物
              </span>
            </div>
          </div>
        );
      })}

      {capsules.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {capsules.map((item) => {
            if (item.type === "resource_link") {
              return (
                <div
                  key={item.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "6px 10px",
                    borderRadius: "8px",
                    background: "var(--color-bg-card)",
                    border: "1px solid var(--color-border-subtle)",
                  }}
                >
                  <FileText
                    size={13}
                    strokeWidth={1.75}
                    color="var(--color-text-secondary)"
                  />
                  <code
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "11.5px",
                      color: "var(--color-text-primary)",
                    }}
                  >
                    {item.name}
                  </code>
                  {item.meta ? (
                    <span
                      style={{
                        fontSize: "11px",
                        color: "var(--color-text-muted)",
                      }}
                    >
                      {item.meta}
                    </span>
                  ) : null}
                </div>
              );
            }

            if (item.type === "audio") {
              return (
                <div
                  key={item.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "6px 10px",
                    borderRadius: "8px",
                    background: "var(--color-bg-card)",
                    border: "1px solid var(--color-border-subtle)",
                  }}
                >
                  <Volume2
                    size={13}
                    strokeWidth={1.75}
                    color="var(--color-text-code-accent)"
                  />
                  <code
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "11.5px",
                      color: "var(--color-text-primary)",
                    }}
                  >
                    {item.name}
                  </code>
                  <span
                    className="tabular-nums"
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "11px",
                      color: "var(--color-text-muted)",
                    }}
                  >
                    {item.durationLabel}
                  </span>
                </div>
              );
            }
            return null;
          })}
        </div>
      ) : null}
    </div>
  );
}
