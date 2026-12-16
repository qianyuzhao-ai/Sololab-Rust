import { useId, useState } from "react";
import { CheckCheck, CircleCheck, CircleHelp } from "lucide-react";
import type { ElicitationQuestionRequest } from "@sololab/shared-types";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { cn } from "../lib/utils";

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
      <div
        role="status"
        className="flex min-h-8 items-center gap-2 text-sm font-medium wrap-anywhere"
      >
        <CheckCheck className="size-4 shrink-0 text-status-success" />
        已选择{selected?.label ?? request.selectedOptionId}
        {request.customNote && (
          <span className="text-xs font-normal text-oreo-secondary">
            {request.customNote}
          </span>
        )}
      </div>
    );
  }
  return <QuestionForm key={request.questionId} {...props} />;
}

function QuestionForm({ request, onSubmit }: QuestionFormCardProps) {
  const title = useId();
  const [choice, select] = useState(
    request.options.find((o) => o.recommended)?.id,
  );
  const [note, edit] = useState(request.customNote ?? "");
  const valid = request.options.length ? !!choice : !!note.trim();
  return (
    <form
      aria-labelledby={title}
      aria-description={request.header}
      className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-oreo-border bg-oreo-base px-[15px] py-[13px]"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid)
          onSubmit?.(
            request.questionId,
            choice ?? "",
            note.trim() || undefined,
          );
      }}
    >
      <strong
        id={title}
        className="text-[15px] leading-5 font-semibold wrap-anywhere"
      >
        {request.question}
      </strong>
      {request.options.map((option) => {
        const checked = choice === option.id;
        const Icon = checked ? CircleCheck : CircleHelp;
        return (
          <label
            key={option.id}
            className={cn(
              "flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-[9px] border px-[11px] py-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-status-progress",
              checked
                ? "border-oreo-border-focus bg-oreo-elevated"
                : "border-oreo-border hover:bg-oreo-hover",
            )}
          >
            <input
              type="radio"
              name="option"
              className="sr-only"
              checked={checked}
              value={option.id}
              onChange={() => select(option.id)}
            />
            <Icon
              className={cn(
                "size-4 shrink-0",
                !checked && "text-oreo-secondary",
              )}
            />
            <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
            {option.recommended && (
              <span className="text-xs text-oreo-secondary">推荐</span>
            )}
          </label>
        );
      })}
      <Input
        aria-label="补充说明"
        placeholder={request.options.length ? "补充说明（可选）" : "请输入回答"}
        className="h-10 rounded-[9px] px-[11px]"
        value={note}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="flex h-8 items-center justify-end">
        <Button
          size="sm"
          className="h-[26px] rounded-lg shadow-none"
          type="submit"
          disabled={!valid || !onSubmit}
        >
          确认选择
        </Button>
      </div>
    </form>
  );
}
