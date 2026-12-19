import type { UiProps } from "../component-meta";
import { Search, X } from "lucide-react";
import { useImperativeHandle, useRef, useState } from "react";
import { cn } from "../lib/utils";
import { fieldStyles, type FieldSize } from "./field-styles";

export type SearchFieldProps = Omit<
  UiProps<"input">, "type" | "value" | "defaultValue" | "onChange"
> & {
  "aria-label": string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  fieldSize?: FieldSize;
  clearLabel?: string;
};

export function SearchField({
  value,
  defaultValue = "",
  onValueChange,
  onKeyDown,
  fieldSize,
  className,
  clearLabel = "清空搜索",
  ref,
  style,
  ...input
}: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => field.current!, []);
  const [draft, setDraft] = useState(defaultValue);
  const query = value ?? draft;

  function change(next: string) {
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  return (
    <div
      data-slot="search-field"
      style={style}
      className={cn(
        fieldStyles({ fieldSize }),
        "flex items-center gap-2 focus-within:border-focus focus-within:ring-2 focus-within:ring-focus/20 has-disabled:opacity-50",
        className,
      )}
    >
      <Search className="size-icon-sm shrink-0 text-content-tertiary" aria-hidden="true" />
      <input
        {...input}
        ref={field}
        type="search"
        value={query}
        className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-content-placeholder [&::-webkit-search-cancel-button]:appearance-none"
        onChange={(event) => change(event.currentTarget.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented || event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && query && !input.readOnly) {
            event.preventDefault();
            change("");
          }
        }}
      />
      {query && !input.readOnly && (
        <button
          type="button"
          className="-mr-1 grid size-5 shrink-0 cursor-pointer place-items-center rounded-tiny text-content-tertiary hover:bg-hover hover:text-content-primary"
          aria-label={clearLabel}
          disabled={input.disabled}
          onClick={() => {
            change("");
            field.current?.focus();
          }}
        >
          <X className="size-icon-sm" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
