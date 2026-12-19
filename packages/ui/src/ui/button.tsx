import type { UiProps } from "../component-meta";
import * as Slot from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/utils";

const buttonVariants = cva(
  "relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control text-ui font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-icon-md",
  {
    variants: {
      variant: {
        default:
          "bg-action text-on-action shadow-control not-disabled:hover:bg-action/90 not-disabled:active:bg-action/80",
        destructive:
          "border border-status-error/20 bg-status-error-subtle text-status-error not-disabled:hover:border-status-error/40 not-disabled:active:bg-status-error/20",
        option:
          "data-[size=multiline]:items-start data-[size=multiline]:justify-start border border-transparent text-body font-normal text-content-primary aria-checked:border-focus/25 aria-checked:bg-selected aria-checked:text-selected-content not-disabled:hover:bg-hover not-disabled:aria-checked:hover:bg-selected",
        dashed:
          "border border-dashed border-line text-content-secondary not-disabled:hover:border-content-tertiary/50 not-disabled:hover:bg-hover not-disabled:hover:text-content-primary not-disabled:active:bg-pressed",
        outline:
          "border border-line bg-surface-raised text-content-primary shadow-control not-disabled:hover:border-content-tertiary/50 not-disabled:active:bg-surface-panel",
        secondary:
          "bg-surface-muted text-content-primary not-disabled:hover:bg-pressed not-disabled:active:bg-content-primary/15",
        ghost:
          "text-content-secondary not-disabled:hover:bg-hover not-disabled:hover:text-content-primary not-disabled:active:bg-pressed aria-pressed:bg-selected aria-pressed:text-selected-content data-[state=open]:bg-pressed",
        marker: "group text-content-secondary",
        link: "text-selected-content underline-offset-4 hover:underline",
        tool:
          "text-content-secondary not-disabled:hover:bg-hover aria-pressed:bg-highlight aria-pressed:text-on-highlight not-disabled:aria-pressed:hover:bg-highlight",
        terminal:
          "text-content-terminal-muted not-disabled:hover:bg-terminal-hover not-disabled:hover:text-content-terminal",
      },
      size: {
        default: "h-control-md px-3 has-[>svg]:px-2.5",
        xs: "h-control-xs gap-1 rounded-compact px-2 text-caption has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-control-sm px-2.5 text-caption has-[>svg]:px-2 [&_svg:not([class*='size-'])]:size-icon-sm",
        lg: "h-control-lg px-4 text-body has-[>svg]:px-3.5",
        preview: "block size-full cursor-zoom-in overflow-hidden rounded-card p-0 hover:border-focus",
        dismiss: "size-icon-lg rounded-pill ring-2 ring-surface-raised [&_svg]:size-2.5",
        tile: "group h-21.5 w-29 flex-col items-start justify-between rounded-group border border-line-subtle p-3.5 text-left",
        multiline: "min-h-control-md gap-2.5 px-3 py-2 text-left whitespace-normal",
        icon: "size-control-md rounded-pill",
        "icon-xs": "size-control-xs rounded-compact [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-control-sm [&_svg:not([class*='size-'])]:size-icon-sm",
        "icon-lg": "size-control-lg rounded-pill [&_svg:not([class*='size-'])]:size-icon-lg",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export type ButtonProps = UiProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      type={asChild ? type : type ?? "button"}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
