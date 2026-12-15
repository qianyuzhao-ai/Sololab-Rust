import { useState } from "react";
import { CheckIcon, HelpCircleIcon } from "lucide-react";
import type { ElicitationQuestionRequest } from "@sololab/shared-types";
import {
  Question,
  QuestionActions,
  QuestionInput,
  QuestionOption,
  QuestionOptions,
  QuestionPrompt,
  QuestionSubmit,
  type QuestionValue,
} from "../ai-elements/question";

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

  const [value, setValue] = useState<QuestionValue>({
    selectedValues: defaultOpt ? [defaultOpt] : [],
    text: request.customNote ?? "",
  });

  const isAnswered = Boolean(request.selectedOptionId);
  const currentSelectedId =
    request.selectedOptionId ?? value.selectedValues[0] ?? "";

  return (
    <Question
      className="border-[var(--color-border-strong)]"
      disabled={isAnswered}
      onSubmit={(response) => {
        const chosen = response.selectedValues[0] ?? defaultOpt;
        onSubmit?.(request.questionId, chosen, response.text);
      }}
      onValueChange={(next) => {
        // Keep radio selection non-empty when clicking an option
        if (next.selectedValues.length === 0 && value.selectedValues.length > 0) {
          setValue({ ...next, selectedValues: value.selectedValues });
          return;
        }
        setValue(next);
      }}
      selectionMode="single"
      value={{
        selectedValues: currentSelectedId ? [currentSelectedId] : [],
        text: isAnswered ? (request.customNote ?? "") : value.text,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-text-code-accent)] text-xs">
          <HelpCircleIcon className="size-3.5 shrink-0" />
          <span>{request.header || "需要确认实现偏好"}</span>
        </span>
        <span
          className={
            isAnswered
              ? "font-mono text-[11px] text-[var(--color-status-ready)]"
              : "font-mono text-[11px] text-muted-foreground"
          }
        >
          {isAnswered ? "已提交答复" : "elicitation/create"}
        </span>
      </div>

      <QuestionPrompt>{request.question}</QuestionPrompt>

      <QuestionOptions className="flex-col gap-1.5">
        {request.options.map((opt) => {
          const active = currentSelectedId === opt.id;
          return (
            <QuestionOption
              className={
                active
                  ? "w-full justify-start gap-2.5 border border-[var(--color-border-strong)] bg-[var(--color-bg-selected)] px-3 py-2 text-foreground hover:bg-[var(--color-bg-selected)]"
                  : "w-full justify-start gap-2.5 border border-border bg-[var(--color-bg-code)] px-3 py-2 text-foreground hover:bg-accent"
              }
              key={opt.id}
              value={opt.id}
              variant="outline"
            >
              <span
                aria-hidden="true"
                className={
                  active
                    ? "inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--color-text-code-accent)]"
                    : "inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-muted-foreground"
                }
              >
                {active ? (
                  <span className="size-1.5 rounded-full bg-[var(--color-text-code-accent)]" />
                ) : null}
              </span>

              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={active ? "font-semibold text-[12.5px]" : "font-normal text-[12.5px]"}>
                  {opt.label}
                  {opt.recommended ? "（推荐）" : ""}
                </span>
                {opt.description ? (
                  <span className="font-normal text-[11.5px] text-muted-foreground">
                    {opt.description}
                  </span>
                ) : null}
              </div>

              {isAnswered && active ? (
                <CheckIcon className="size-3.5 shrink-0 text-[var(--color-status-ready)]" />
              ) : null}
            </QuestionOption>
          );
        })}
      </QuestionOptions>

      {!isAnswered ? (
        <div className="space-y-2 pt-0.5">
          <QuestionInput
            aria-label="补充说明"
            className="min-h-14 bg-[var(--color-bg-code)] py-1.5"
            placeholder="可选：输入补充说明…"
            rows={2}
          />
          <QuestionActions>
            <QuestionSubmit size="sm">确认提交</QuestionSubmit>
          </QuestionActions>
        </div>
      ) : null}
    </Question>
  );
}
