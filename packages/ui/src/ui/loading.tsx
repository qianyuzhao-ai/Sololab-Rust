import type { UiProps } from "../component-meta";
import { LoaderCircle } from "lucide-react";
import { cn } from "../lib/utils";

export function LoadingSpinner({
  className,
  size = "default",
  ...props
}: Omit<UiProps<typeof LoaderCircle>, "size"> & { size?: "sm" | "default" }) {
  return (
    <LoaderCircle
      data-slot="loading-spinner"
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 text-content-secondary motion-safe:animate-spin",
        size === "sm" ? "size-icon-sm" : "size-icon-md",
        className,
      )}
      {...props}
    />
  );
}

export function LoadingDots({ className, ...props }: UiProps<"span">) {
  return (
    <span
      data-slot="loading-dots"
      aria-hidden="true"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    >
      <span /><span /><span />
    </span>
  );
}
