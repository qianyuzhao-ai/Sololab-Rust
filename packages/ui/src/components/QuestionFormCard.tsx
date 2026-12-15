import { useState } from "react";
import { Check, HelpCircle } from "lucide-react";
import type { ElicitationQuestionRequest } from "@sololab/shared-types";

export interface QuestionFormCardProps {
  request: ElicitationQuestionRequest;
  onSubmit?: (questionId: string, optionId: string, customNote?: string) => void;
}

export function QuestionFormCard({ request, onSubmit }: QuestionFormCardProps) {
  const defaultOpt =
    request.selectedOptionId ??
    request.options.find((o) => o.recommended)?.id ??
    request.options[0]?.id ??
    "";
  const [selectedId, setSelectedId] = useState<string>(defaultOpt);
  const [note, setNote] = useState<string>(request.customNote ?? "");

  const isAnswered = Boolean(request.selectedOptionId);

  return (
    <div
      style={{
        borderRadius: "12px",
        border: "1px solid var(--color-border-strong)",
        background: "var(--color-bg-card)",
        padding: "13px 14px",
        display: "flex",
        flexDirection: "column",
        gap: "11px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "12px",
            fontWeight: 600,
            color: "var(--color-text-code-accent)",
          }}
        >
          <HelpCircle size={14} strokeWidth={1.75} />
          <span>{request.header || "需要确认实现偏好"}</span>
        </span>

        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "11px",
            color: isAnswered
              ? "var(--color-status-ready)"
              : "var(--color-text-muted)",
          }}
        >
          {isAnswered ? "已提交答复" : "elicitation/create"}
        </span>
      </div>

      <div
        style={{
          fontSize: "13px",
          fontWeight: 500,
          lineHeight: 1.5,
          color: "var(--color-text-primary)",
        }}
      >
        {request.question}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {request.options.map((opt) => {
          const active = selectedId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={isAnswered}
              onClick={() => setSelectedId(opt.id)}
              style={{
                width: "100%",
                padding: "8px 11px",
                borderRadius: "8px",
                border: `1px solid ${
                  active
                    ? "var(--color-border-strong)"
                    : "var(--color-border-subtle)"
                }`,
                background: active
                  ? "var(--color-bg-selected)"
                  : "var(--color-bg-code)",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                cursor: isAnswered ? "default" : "pointer",
                textAlign: "left",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "15px",
                  height: "15px",
                  borderRadius: "999px",
                  border: `1.5px solid ${
                    active
                      ? "var(--color-text-code-accent)"
                      : "var(--color-text-muted)"
                  }`,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {active ? (
                  <span
                    style={{
                      width: "7px",
                      height: "7px",
                      borderRadius: "999px",
                      background: "var(--color-text-code-accent)",
                    }}
                  />
                ) : null}
              </span>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <span
                  style={{
                    fontSize: "12.5px",
                    fontWeight: active ? 600 : 400,
                    color: "var(--color-text-primary)",
                  }}
                >
                  {opt.label}
                  {opt.recommended ? "（推荐）" : ""}
                </span>
                {opt.description ? (
                  <span
                    style={{
                      fontSize: "11.5px",
                      color: "var(--color-text-muted)",
                    }}
                  >
                    {opt.description}
                  </span>
                ) : null}
              </div>

              {isAnswered && active ? (
                <Check size={14} strokeWidth={2} color="var(--color-status-ready)" />
              ) : null}
            </button>
          );
        })}
      </div>

      {!isAnswered ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <input
            type="text"
            className="sl-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="可选：输入补充说明…"
            aria-label="补充说明"
            style={{ flex: 1, height: "30px", fontSize: "12px" }}
          />
          <button
            type="button"
            className="sl-btn sl-btn-primary"
            disabled={!selectedId}
            onClick={() => onSubmit?.(request.questionId, selectedId, note)}
          >
            确认提交
          </button>
        </div>
      ) : null}
    </div>
  );
}
