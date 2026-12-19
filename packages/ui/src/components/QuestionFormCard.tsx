import { useState, type FormEvent, type KeyboardEvent } from "react";
import type {
  ElicitationField,
  ElicitationQuestionRequest,
  ElicitationResult,
} from "@sololab/shared-types";
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDot,
  CircleHelp,
  Square,
  SquareCheck,
} from "lucide-react";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { cn } from "../lib/utils";

export interface QuestionFormCardProps {
  request: ElicitationQuestionRequest;
  onSubmit?: (
    elicitationId: string,
    response: ElicitationResult,
  ) => void | Promise<void>;
}

interface FieldDraft {
  selected: string[];
  other: string;
  text: string;
  boolValue: boolean | null;
}

// Preserve optional deselection on click while exposing a single Tab stop per radio group.
function moveRadio(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const step = event.key === "ArrowDown" || event.key === "ArrowRight"
    ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:enabled'));
  const index = radios.findIndex((radio) => radio === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = radios[(index + step + radios.length) % radios.length];
  next.focus();
  if (next.getAttribute("aria-checked") !== "true") next.click();
}

const BOILERPLATE_MESSAGE_RE = /^The agent has (?:a|\d+) questions?\.?$/i;

function isCustomMessage(message: string): boolean {
  const trimmed = message.trim();
  return Boolean(trimmed) && !BOILERPLATE_MESSAGE_RE.test(trimmed);
}

function createInitialDrafts(
  fields: ElicitationField[],
): Record<string, FieldDraft> {
  const drafts: Record<string, FieldDraft> = {};
  for (const field of fields) {
    const options = field.options ?? [];
    if (field.kind === "single_select") {
      const def =
        typeof field.defaultValue === "string" &&
        options.some((o) => o.id === field.defaultValue)
          ? field.defaultValue
          : options.find((o) => o.recommended)?.id;
      drafts[field.key] = {
        selected: def ? [def] : [],
        other: "",
        text: "",
        boolValue: null,
      };
    } else if (field.kind === "multi_select") {
      const def = Array.isArray(field.defaultValue)
        ? field.defaultValue.filter(
            (v): v is string =>
              typeof v === "string" && options.some((o) => o.id === v),
          )
        : options.filter((o) => o.recommended).map((o) => o.id);
      drafts[field.key] = {
        selected: def,
        other: "",
        text: "",
        boolValue: null,
      };
    } else if (field.kind === "boolean") {
      drafts[field.key] = {
        selected: [],
        other: "",
        text: "",
        boolValue:
          typeof field.defaultValue === "boolean" ? field.defaultValue : null,
      };
    } else if (field.kind === "number") {
      drafts[field.key] = {
        selected: [],
        other: "",
        text:
          typeof field.defaultValue === "number"
            ? String(field.defaultValue)
            : "",
        boolValue: null,
      };
    } else {
      drafts[field.key] = {
        selected: [],
        other: "",
        text:
          typeof field.defaultValue === "string" ? field.defaultValue : "",
        boolValue: null,
      };
    }
  }
  return drafts;
}

function parseNumberValue(field: ElicitationField, raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  if (field.integerOnly && !Number.isInteger(num)) return null;
  if (field.minimum != null && num < field.minimum) return null;
  if (field.maximum != null && num > field.maximum) return null;
  return num;
}

function isFieldFilled(field: ElicitationField, draft: FieldDraft): boolean {
  switch (field.kind) {
    case "single_select":
    case "multi_select":
      return (
        draft.selected.length > 0 ||
        (Boolean(field.otherKey) && draft.other.trim().length > 0)
      );
    case "boolean":
      return draft.boolValue !== null;
    case "number":
      return parseNumberValue(field, draft.text) !== null;
    case "text":
      return draft.text.trim().length > 0;
  }
}

function hasInvalidNumber(
  fields: ElicitationField[],
  drafts: Record<string, FieldDraft>,
): boolean {
  return fields.some((field) => {
    if (field.kind !== "number") return false;
    const raw = drafts[field.key]?.text.trim() ?? "";
    return raw.length > 0 && parseNumberValue(field, raw) === null;
  });
}

function buildContent(
  fields: ElicitationField[],
  drafts: Record<string, FieldDraft>,
): Record<string, unknown> {
  const content: Record<string, unknown> = {};
  for (const field of fields) {
    const draft = drafts[field.key];
    if (!draft) continue;
    switch (field.kind) {
      case "single_select": {
        if (draft.selected[0] !== undefined) {
          content[field.key] = draft.selected[0];
        }
        if (field.otherKey && draft.other.trim()) {
          content[field.otherKey] = draft.other.trim();
        }
        break;
      }
      case "multi_select": {
        if (draft.selected.length > 0) {
          content[field.key] = draft.selected;
        }
        if (field.otherKey && draft.other.trim()) {
          content[field.otherKey] = draft.other.trim();
        }
        break;
      }
      case "boolean": {
        if (draft.boolValue !== null) {
          content[field.key] = draft.boolValue;
        }
        break;
      }
      case "number": {
        const num = parseNumberValue(field, draft.text);
        if (num !== null) {
          content[field.key] = num;
        }
        break;
      }
      case "text": {
        if (draft.text.trim()) {
          content[field.key] = draft.text.trim();
        }
        break;
      }
    }
  }
  return content;
}

// Translate only the bridge-supplied fallback. Submit its original option ID.
function fieldOptions(field?: ElicitationField) {
  const options = field?.options ?? [];
  if (!field || field.otherKey !== field.key + "_note") return options;
  return options.map((option) =>
    option.id === "None of the above" && option.label === option.id &&
    option.description === "Provide a different answer in the note field."
      ? { ...option, label: "其他", description: "在下方补充说明中填写你的答案。" }
      : option,
  );
}

function formatFieldAnswer(
  field: ElicitationField,
  content: Record<string, unknown> | undefined,
): string {
  if (!content) return "未填写";
  const value = content[field.key];
  const otherRaw = field.otherKey ? content[field.otherKey] : undefined;
  const otherText =
    typeof otherRaw === "string" && otherRaw.trim() ? otherRaw.trim() : "";
  const options = fieldOptions(field);

  if (field.kind === "single_select") {
    const parts: string[] = [];
    if (value !== undefined && value !== null && String(value) !== "") {
      const match = options.find((o) => o.id === String(value));
      parts.push(match?.label ?? String(value));
    }
    if (otherText) parts.push(otherText);
    return parts.length ? parts.join(" · ") : "已跳过";
  }

  if (field.kind === "multi_select") {
    const parts: string[] = [];
    if (Array.isArray(value)) {
      for (const item of value) {
        const match = options.find((o) => o.id === String(item));
        parts.push(match?.label ?? String(item));
      }
    }
    if (otherText) parts.push(otherText);
    return parts.length ? parts.join(" · ") : "已跳过";
  }

  if (field.kind === "boolean") {
    if (typeof value === "boolean") return value ? "是" : "否";
    return "已跳过";
  }

  if (value !== undefined && value !== null && String(value).trim()) {
    return String(value).trim();
  }
  return "已跳过";
}

export function QuestionFormCard(props: QuestionFormCardProps) {
  const { request } = props;
  if (request.resolution) {
    return <ResolvedQuestionCard request={request} resolution={request.resolution} />;
  }
  return <QuestionForm key={request.elicitationId} {...props} />;
}

function ResolvedQuestionCard({
  request,
  resolution,
}: {
  request: ElicitationQuestionRequest;
  resolution: ElicitationResult;
}) {
  const count = request.fields.length;
  const header =
    resolution.action === "accept"
      ? count > 1
        ? `已回答（${count} 题）`
        : "已回答"
      : resolution.action === "decline"
        ? "已跳过提问"
        : "提问已取消";

  return (
    <section
      role="status"
      className="overflow-hidden rounded-panel border border-line-subtle bg-surface-base text-body"
    >
      <div className="flex items-center gap-1.5 border-b border-line-subtle/60 px-3.5 py-2 text-caption font-medium text-content-secondary">
        <CircleHelp className="size-3.5 shrink-0" />
        <span>{header}</span>
      </div>
      {count > 0 ? (
        <div className="divide-y divide-line-subtle/60">
          {request.fields.map((field, index) => (
            <div key={field.key} className="px-3.5 py-2.5">
              <p className="font-medium leading-snug text-content-primary">
                {count > 1 ? `${index + 1}. ` : ""}
                {field.label}
              </p>
              {resolution.action === "accept" && (
                <p className="mt-1 text-body leading-relaxed whitespace-pre-wrap text-content-secondary">
                  {formatFieldAnswer(field, resolution.content)}
                </p>
              )}
            </div>
          ))}
        </div>
      ) : isCustomMessage(request.message) ? (
        <div className="px-3.5 py-2.5 text-content-secondary">
          {request.message}
        </div>
      ) : null}
    </section>
  );
}

function QuestionForm({ request, onSubmit }: QuestionFormCardProps) {
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>(() =>
    createInitialDrafts(request.fields),
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const fields = request.fields;
  const count = fields.length;
  const isMultiStep = count > 1;
  const activeIndex = Math.min(currentIndex, Math.max(0, count - 1));
  const activeField = count > 0 ? fields[activeIndex] : undefined;
  const isFirst = activeIndex === 0;
  const isLast = activeIndex >= count - 1;

  const hasRequired = fields.some((f) => f.required);
  const requiredSatisfied = fields
    .filter((f) => f.required)
    .every((f) => isFieldFilled(f, drafts[f.key]));
  const anyFilled =
    count === 0 || fields.some((f) => isFieldFilled(f, drafts[f.key]));
  const numberInvalid = hasInvalidNumber(fields, drafts);
  const canSubmit =
    Boolean(onSubmit) &&
    !sending &&
    !numberInvalid &&
    requiredSatisfied &&
    (hasRequired || anyFilled);

  const activeDraft = activeField ? drafts[activeField.key] : undefined;
  const activeNumberBad = Boolean(
    activeField &&
      activeDraft &&
      activeField.kind === "number" &&
      activeDraft.text.trim().length > 0 &&
      parseNumberValue(activeField, activeDraft.text) === null,
  );
  const canAdvance =
    !sending &&
    !activeNumberBad &&
    (!activeField?.required ||
      (activeDraft ? isFieldFilled(activeField, activeDraft) : false));

  function updateField(key: string, patch: Partial<FieldDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }

  function toggleOption(field: ElicitationField, optionId: string) {
    const current = drafts[field.key]?.selected ?? [];
    if (field.kind === "single_select") {
      const next = current[0] === optionId ? [] : [optionId];
      updateField(field.key, { selected: next });
    } else {
      const next = current.includes(optionId)
        ? current.filter((v) => v !== optionId)
        : [...current, optionId];
      updateField(field.key, { selected: next });
    }
  }

  function goPrev() {
    setCurrentIndex((idx) => Math.max(0, idx - 1));
  }

  function goNext() {
    if (!canAdvance) return;
    setCurrentIndex((idx) => Math.min(count - 1, idx + 1));
  }

  async function send(response: ElicitationResult) {
    if (!onSubmit || sending) return;
    setSending(true);
    setError("");
    try {
      await onSubmit(request.elicitationId, response);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isMultiStep && !isLast) {
      goNext();
      return;
    }
    if (!canSubmit) return;
    void send({ action: "accept", content: buildContent(fields, drafts) });
  }

  function handleShortcut(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      if (isMultiStep && !isLast) {
        goNext();
      } else if (canSubmit) {
        void send({ action: "accept", content: buildContent(fields, drafts) });
      }
    }
  }

  const headerTitle = isCustomMessage(request.message) && request.message !== activeField?.label
    ? request.message
    : "需要你确认";

  const options = fieldOptions(activeField);
  const isMulti = activeField?.kind === "multi_select";
  const isSelect =
    activeField?.kind === "single_select" ||
    activeField?.kind === "multi_select";

  return (
    <form
      onSubmit={handleFormSubmit}
      className="overflow-hidden rounded-panel border border-line-subtle bg-surface-base text-body"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line-subtle/60 px-3.5 py-2.5 text-caption font-medium text-content-secondary">
        <div className="flex min-w-0 items-center gap-1.5">
          <CircleHelp className="size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{headerTitle}</span>
        </div>
        {isMultiStep && (
          <span
            aria-label={`第 ${activeIndex + 1} 题，共 ${count} 题`}
            className="shrink-0 tabular-nums text-meta font-medium text-content-secondary"
          >
            {activeIndex + 1} / {count}
          </span>
        )}
      </div>

      {activeField && activeDraft && (
        <div
          key={activeField.key}
          className="flex flex-col gap-2.5 px-3.5 py-3"
        >
          <div className="flex flex-col gap-0.5">
            <p className="font-medium leading-snug text-content-primary">
              {activeField.label}
              {isMulti && (
                <span className="ml-1.5 text-caption font-normal text-content-secondary">
                  可多选
                </span>
              )}
              {activeField.required && (
                <span className="ml-1 text-caption font-normal text-content-secondary">
                  *
                </span>
              )}
            </p>
            {activeField.description && (
              <p className="text-caption leading-relaxed text-content-secondary">
                {activeField.description}
              </p>
            )}
          </div>

          {isSelect && options.length > 0 && (
            <div
              role={isMulti ? "group" : "radiogroup"}
              onKeyDown={isMulti ? undefined : moveRadio}
              aria-label={activeField.label}
              className="flex flex-col gap-1.5"
            >
              {options.map((option, index) => {
                const checked = activeDraft.selected.includes(option.id);
                const Icon = isMulti
                  ? checked
                    ? SquareCheck
                    : Square
                  : checked
                    ? CircleDot
                    : Circle;
                return (
                  <Button
                    variant="option"
                    size="multiline"
                    key={option.id}
                    type="button"
                    role={isMulti ? "checkbox" : "radio"}
                    tabIndex={isMulti || checked || (!activeDraft.selected.length && !index) ? 0 : -1}
                    aria-checked={checked}
                    disabled={sending || !onSubmit}
                    onClick={() => toggleOption(activeField, option.id)}
                    className="w-full"
                  >
                    <Icon
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        checked ? "text-content-primary" : "text-content-secondary",
                      )}
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="wrap-anywhere">
                        {option.label}
                        {option.recommended && (
                          <span className="ml-1.5 inline-flex items-center rounded-control bg-status-success-subtle px-1.5 py-0.5 text-meta font-medium text-status-success">
                            推荐
                          </span>
                        )}
                      </span>
                      {option.description && (
                        <span className="text-caption font-normal text-content-secondary">
                          {option.description}
                        </span>
                      )}
                    </span>
                  </Button>
                );
              })}
            </div>
          )}

          {isSelect && activeField.otherKey && (
            <Textarea
              size="sm"
              rows={1}
              aria-label={`${activeField.label} - 其他或补充说明`}
              placeholder={
                activeField.otherPlaceholder || "其他想法或补充说明（可选）"
              }
              disabled={sending || !onSubmit}
              value={activeDraft.other}
              onKeyDown={handleShortcut}
              onChange={(event) =>
                updateField(activeField.key, {
                  other: event.currentTarget.value,
                })
              }
            />
          )}

          {activeField.kind === "text" && (
            <Textarea
              rows={2}
              aria-label={activeField.label}
              placeholder={
                activeField.required ? "请输入回答" : "请输入回答（可选）"
              }
              disabled={sending || !onSubmit}
              value={activeDraft.text}
              onKeyDown={handleShortcut}
              onChange={(event) =>
                updateField(activeField.key, {
                  text: event.currentTarget.value,
                })
              }
            />
          )}

          {activeField.kind === "boolean" && (
            <div
              role="radiogroup"
              onKeyDown={moveRadio}
              aria-label={activeField.label}
              className="flex items-center gap-2"
            >
              {[
                { label: "是", val: true },
                { label: "否", val: false },
              ].map(({ label, val }) => {
                const checked = activeDraft.boolValue === val;
                return (
                  <Button
                    variant="option"
                    size="default"
                    key={label}
                    type="button"
                    role="radio"
                    tabIndex={checked || (activeDraft.boolValue === null && val) ? 0 : -1}
                    aria-checked={checked}
                    disabled={sending || !onSubmit}
                    onClick={() =>
                      updateField(activeField.key, {
                        boolValue: checked ? null : val,
                      })
                    }
                  >
                    {checked ? (
                      <CircleDot className="size-3.5" />
                    ) : (
                      <Circle className="size-3.5" />
                    )}
                    {label}
                  </Button>
                );
              })}
            </div>
          )}

          {activeField.kind === "number" && (
            <div className="flex flex-col gap-1">
              <Input
                fieldSize="lg"
                aria-invalid={activeNumberBad}
                type="number"
                step={activeField.integerOnly ? 1 : "any"}
                min={activeField.minimum ?? undefined}
                max={activeField.maximum ?? undefined}
                aria-label={activeField.label}
                disabled={sending || !onSubmit}
                value={activeDraft.text}
                onKeyDown={handleShortcut}
                onChange={(event) =>
                  updateField(activeField.key, {
                    text: event.currentTarget.value,
                  })
                }
                placeholder={
                  activeField.integerOnly ? "请输入整数" : "请输入数字"
                }
              />
              {activeNumberBad && (
                <p role="alert" className="text-caption text-status-error">
                  请输入有效{activeField.integerOnly ? "整数" : "数字"}
                  {activeField.minimum != null || activeField.maximum != null
                    ? `（范围 ${activeField.minimum ?? "-∞"} ~ ${activeField.maximum ?? "+∞"}）`
                    : ""}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="px-3.5 pb-2 text-caption text-status-error">
          {error}
        </p>
      )}

      <div
        className={cn(
          "flex items-center gap-2 border-t border-line-subtle/60 px-3.5 py-2.5",
          isMultiStep ? "justify-between" : "justify-end",
        )}
      >
        {isMultiStep && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={sending || isFirst}
            onClick={goPrev}
          >
            <ChevronLeft className="size-3.5" />
            上一题
          </Button>
        )}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={sending || !onSubmit}
            onClick={() => void send({ action: "decline" })}
          >
            跳过
          </Button>
          {isMultiStep && !isLast ? (
            <Button
              key="next"
              type="button"
              size="sm"
              disabled={!canAdvance}
              onClick={(event) => {
                event.preventDefault();
                goNext();
              }}
            >
              下一题
              <ChevronRight className="size-3.5" />
            </Button>
          ) : (
            <Button key="submit" type="submit" size="sm" disabled={!canSubmit}>
              {sending ? "提交中…" : count === 0 ? "确认" : "提交回答"}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
