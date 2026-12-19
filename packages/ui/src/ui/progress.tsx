import type { UiProps } from "../component-meta";
import * as ProgressPrimitive from "@radix-ui/react-progress";
import { cn } from "../lib/utils";

export function Progress({
  className,
  value,
  max = 100,
  size = "default",
  ...props
}: UiProps<typeof ProgressPrimitive.Root> & { size?: "xs" | "sm" | "default" }) {
  const limit = Number.isFinite(max) && max > 0 ? max : 100;
  const current = value == null || !Number.isFinite(value)
    ? null
    : Math.min(limit, Math.max(0, value));

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={current}
      max={limit}
      className={cn(
        "relative w-full overflow-hidden rounded-pill bg-surface-muted",
        size === "xs" ? "h-0.5" : size === "sm" ? "h-1.5" : "h-2",
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full origin-left rounded-pill bg-status-progress transition-transform duration-meter ease-meter data-[state=indeterminate]:opacity-50 motion-safe:data-[state=indeterminate]:animate-pulse"
        style={current === null ? undefined : { transform: `scaleX(${current / limit})` }}
      />
    </ProgressPrimitive.Root>
  );
}
