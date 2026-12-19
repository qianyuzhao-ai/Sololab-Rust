import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";
import { fieldStyles, type FieldSize } from "./field-styles";

export type InputProps = UiProps<"input"> & {
  fieldSize?: FieldSize;
  variant?: "default" | "code" | "embedded";
};

export function Input({ className, fieldSize, variant = "default", type, ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      data-variant={variant}
      className={props.hidden ? undefined : cn(
        "w-full min-w-0 placeholder:text-content-placeholder",
        variant === "embedded"
          ? "bg-transparent text-inherit outline-none"
          : fieldStyles({ fieldSize }),
        variant === "code" && "font-mono text-caption",
        className,
      )}
      {...props}
    />
  );
}
