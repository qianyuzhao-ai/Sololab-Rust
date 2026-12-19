import type { UiProps } from "../component-meta";
import { Check } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "../lib/utils";

export type SegmentedControlProps<T extends string> = Omit<
  UiProps<"div">, "onChange" | "children" | "defaultValue"
> & {
  label: string;
  name?: string;
  options: readonly (readonly [T, ReactNode])[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  disabled?: boolean;
  renderPreview?: (value: T) => ReactNode;
  size?: "sm" | "default";
};

export function SegmentedControl<T extends string>({
  label,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  disabled,
  renderPreview,
  size = "default",
  className,
  ...props
}: SegmentedControlProps<T>) {
  const id = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-slot="segmented-control"
      className={cn(
        "grid auto-cols-fr grid-flow-col",
        renderPreview ? "gap-3" : "inline-grid gap-0.5 rounded-item bg-surface-muted p-0.5",
        className,
      )}
      {...props}
    >
      {options.map(([key, text]) => (
        <label key={key} className="relative min-w-0 cursor-pointer has-disabled:cursor-not-allowed">
          <input
            type="radio"
            name={name ?? id}
            value={key}
            checked={value === undefined ? undefined : value === key}
            defaultChecked={value === undefined ? defaultValue === key : undefined}
            disabled={disabled}
            onChange={() => onValueChange?.(key)}
            className="peer sr-only"
          />
          {renderPreview && (
            <span
              aria-hidden="true"
              className="relative block overflow-hidden rounded-card border border-line shadow-control transition-shadow hover:border-content-tertiary peer-checked:border-focus peer-checked:ring-1 peer-checked:ring-focus peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-focus peer-disabled:opacity-50"
            >
              {renderPreview(key)}
            </span>
          )}
          {renderPreview && (
            <span className="absolute top-2 right-2 hidden size-4 items-center justify-center rounded-pill bg-highlight text-on-highlight peer-checked:flex">
              <Check className="size-3" strokeWidth={3} aria-hidden="true" />
            </span>
          )}
          <span
            className={cn(
              "flex items-center justify-center gap-1.5 text-center whitespace-nowrap text-content-secondary transition-colors hover:text-content-primary peer-disabled:opacity-50",
              renderPreview
                ? "mt-2 text-ui peer-checked:font-medium peer-checked:text-selected-content"
                : "rounded-control peer-checked:bg-surface-raised peer-checked:font-medium peer-checked:text-selected-content peer-checked:shadow-control peer-checked:ring-1 peer-checked:ring-line-subtle peer-focus-visible:outline-2 peer-focus-visible:outline-focus",
              !renderPreview && (size === "sm" ? "min-h-control-xs px-2 text-caption" : "min-h-control-md px-3 text-ui"),
            )}
          >
            {text}
          </span>
        </label>
      ))}
    </div>
  );
}
