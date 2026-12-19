import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";
import { fieldStyles } from "./field-styles";

export function Textarea({
  className, size, variant = "default", ...props
}: UiProps<"textarea"> & {
  size?: "sm" | "default" | "lg";
  variant?: "default" | "capture";
}) {
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      className={variant === "capture" ? cn(
        "pointer-events-none absolute top-0 left-0 size-px resize-none p-0 opacity-0",
        className,
      ) : cn(
        fieldStyles({ fieldSize: null }),
        "block field-sizing-content min-h-16 w-full resize-y px-3 py-2 text-body",
        size === "sm" && "min-h-control-lg",
        size === "lg" && "min-h-24",
        className,
      )}
      {...props}
    />
  );
}
