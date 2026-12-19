import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";

export interface ChipProps extends UiProps<"button"> {
  selected?: boolean;
  size?: "sm" | "default";
}

export function Chip({ className, size = "default", selected = false, ...props }: ChipProps) {
  return (
    <button
      type="button"
      data-slot="chip"
      data-selected={selected}
      aria-pressed={selected}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-control border font-medium whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-50 [&_svg]:shrink-0",
        selected
          ? "border-focus/20 bg-selected text-selected-content enabled:hover:border-focus/50"
          : "border-line bg-surface-raised text-content-secondary enabled:hover:bg-hover enabled:hover:text-content-primary",
        size === "sm" ? "h-control-sm px-2.5 text-caption" : "h-control-md px-3 text-ui",
        className,
      )}
      {...props}
    />
  );
}
