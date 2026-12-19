import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";

export type NavigationItemProps = UiProps<"button"> & {
  variant?: "default" | "section" | "session" | "project" | "row";
  nested?: boolean;
};

export function NavigationItem({
  className,
  variant = "default",
  nested,
  ...props
}: NavigationItemProps) {
  return (
    <button
      type="button"
      data-slot="navigation-item"
      data-variant={variant}
      className={cn(
        "flex h-nav-row w-full min-w-0 cursor-pointer items-center gap-2 rounded-control px-2.5 text-left text-ui font-medium text-content-secondary transition-colors hover:bg-hover hover:text-content-primary focus-visible:-outline-offset-2 active:bg-pressed disabled:cursor-default disabled:opacity-50",
        "aria-[current=page]:bg-selected aria-[current=page]:text-selected-content aria-[current=page]:ring-1 aria-[current=page]:ring-inset aria-[current=page]:ring-line-subtle aria-[current=page]:hover:bg-selected aria-[current=page]:hover:text-selected-content [&>svg]:size-icon-md [&>svg]:shrink-0 [&>svg]:stroke-[1.75]",
        "aria-selected:bg-selected aria-selected:text-selected-content aria-selected:ring-1 aria-selected:ring-inset aria-selected:ring-line-subtle aria-selected:hover:bg-selected aria-selected:hover:text-selected-content",
        variant === "section" && "h-control-sm gap-1 text-caption text-content-tertiary hover:bg-transparent [&>svg]:size-3",
        variant === "project" && "h-full px-0 hover:bg-transparent",
        variant === "session" && "h-control-md font-normal aria-[current=page]:font-medium",
        variant === "row" && "h-15 gap-3 rounded-none px-1 text-content-primary",
        nested && "pl-8",
        className,
      )}
      {...props}
    />
  );
}
