import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";

export function Switch({
  className,
  ...props
}: Omit<UiProps<"input">, "type" | "role">) {
  return (
    <input
      {...props}
      type="checkbox"
      role="switch"
      data-slot="switch"
      className={cn(
        "h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-pill bg-content-tertiary p-0.5 transition-[background-color,box-shadow] checked:bg-highlight disabled:cursor-not-allowed disabled:opacity-50 forced-colors:appearance-auto",
        "enabled:hover:ring-2 enabled:hover:ring-content-tertiary/20 enabled:checked:hover:ring-highlight/25",
        "before:block before:size-4 before:rounded-pill before:bg-surface-raised before:shadow-control before:transition-transform before:duration-toggle checked:before:bg-on-highlight checked:before:translate-x-4 rtl:checked:before:-translate-x-4 forced-colors:before:hidden",
        className,
      )}
    />
  );
}
