import { useState } from "react";
import type { ElicitationQuestionRequest } from "@sololab/shared-types";
import { CircleHelp, Circle, CircleDot } from "lucide-react";
import {
  Question,
  QuestionPrompt,
  QuestionDescription,
  QuestionOptions,
  QuestionOption,
  QuestionInput,
  QuestionActions,
  QuestionSubmit,
  type QuestionValue,
} from "../ai-elements/question";

export interface QuestionFormCardProps {
  request: ElicitationQuestionRequest;
  onSubmit?: (
    questionId: string,
    optionId: string,
    customNote?: string,
  ) => void;
}

export function QuestionFormCard(props: QuestionFormCardProps) {
  const { request } = props;
  if (request.selectedOptionId) {
    const selected = request.options.find(
      (o) => o.id === request.selectedOptionId,
    );
    return (
      <section
        role="status"
        className="overflow-hidden rounded-xl border border-border bg-background text-sm"
      >
        <div className="flex items-center gap-1.5 border-b border-border/60 px-3.5 py-2 text-xs font-medium text-muted-foreground">
          <CircleHelp className="size-3.5" />
          已向你提问（1 题）
        </div>
        <div className="px-3.5 py-3">
          <p className="font-semibold leading-snug">{request.question}</p>
          <p className="mt-1.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {[selected?.label ?? request.selectedOptionId, request.customNote]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </section>
    );
  }
  return <QuestionForm key={request.questionId} {...props} />;
}

function QuestionForm({ request, onSubmit }: QuestionFormCardProps) {
  const [value, setValue] = useState<QuestionValue>(() => {
    const recommended = request.options.find((option) => option.recommended);
    return {
      selectedValues: recommended ? [recommended.id] : [],
      text: request.customNote ?? "",
    };
  });
  const needsChoice =
    request.options.length > 0 && !value.selectedValues.length;
  return (
    <Question
      className="gap-3 rounded-xl border border-border bg-background p-4 shadow-none"
      value={value}
      onValueChange={setValue}
      disabled={!onSubmit}
      onSubmit={({ selectedValues, text }) => {
        if (!needsChoice)
          onSubmit?.(request.questionId, selectedValues[0] ?? "", text);
      }}
    >
      <QuestionPrompt>{request.header || request.question}</QuestionPrompt>
      {request.header && (
        <QuestionDescription>{request.question}</QuestionDescription>
      )}
      {!!request.options.length && (
        <QuestionOptions
          className="flex-col gap-1.5"
          aria-label={request.question}
        >
          {request.options.map((option) => (
            <QuestionOption
              key={option.id}
              value={option.id}
              variant="ghost"
              className="w-full items-start justify-start rounded-lg border border-transparent px-3 py-2 text-left aria-checked:border-border aria-checked:bg-muted"
            >
              {value.selectedValues.includes(option.id) ? (
                <CircleDot className="mt-0.5 size-4" />
              ) : (
                <Circle className="mt-0.5 size-4 text-muted-foreground" />
              )}
              <span className="flex min-w-0 flex-col gap-0.5 leading-snug">
                <span>
                  {option.label}
                  {option.recommended && (
                    <span className="ml-1.5 rounded-md bg-green-500/10 px-1.5 text-[11px] text-green-700 dark:text-green-400">
                      推荐
                    </span>
                  )}
                </span>
                {option.description && (
                  <span className="font-normal text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </span>
            </QuestionOption>
          ))}
        </QuestionOptions>
      )}
      <QuestionInput
        aria-label="补充说明"
        placeholder={request.options.length ? "补充说明（可选）" : "请输入回答"}
      />
      <QuestionActions>
        <QuestionSubmit disabled={needsChoice}>提交</QuestionSubmit>
      </QuestionActions>
    </Question>
  );
}
