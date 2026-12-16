import { useState } from "react";
import type { ElicitationQuestionRequest } from "@sololab/shared-types";
import { Message, MessageContent } from "../ai-elements/message";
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
      <Message from="system" role="status">
        <MessageContent>
          已选择{selected?.label ?? request.selectedOptionId}
          {request.customNote}
        </MessageContent>
      </Message>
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
      value={value}
      onValueChange={setValue}
      disabled={!onSubmit}
      onSubmit={({ selectedValues, text }) => {
        if (!needsChoice)
          onSubmit?.(request.questionId, selectedValues[0] ?? "", text);
      }}
    >
      <QuestionPrompt>{request.question}</QuestionPrompt>
      {request.header && (
        <QuestionDescription>{request.header}</QuestionDescription>
      )}
      {!!request.options.length && (
        <QuestionOptions aria-label={request.question}>
          {request.options.map((option) => (
            <QuestionOption key={option.id} value={option.id}>
              {option.label}
              {option.recommended && "（推荐）"}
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
