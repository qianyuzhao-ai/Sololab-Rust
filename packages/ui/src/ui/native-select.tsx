import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";
import { fieldStyles, type FieldSize } from "./field-styles";

export function NativeSelect({
  className,
  fieldSize,
  variant,
  ...props
}: UiProps<"select"> & { fieldSize?: FieldSize; variant?: "default" | "overlay" }) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        "cursor-pointer truncate",
        variant === "overlay" ? "absolute inset-0 size-full opacity-0" : fieldStyles({ fieldSize }),
        className,
      )}
      {...props}
    />
  );
}
