import type { UiProps } from "../component-meta"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"
import * as Slot from "@radix-ui/react-slot"

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-control border border-transparent px-2 py-0.5 text-meta leading-4 font-medium whitespace-nowrap transition-[color,background-color,box-shadow] focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/20 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      size: {
        sm: "h-4.5 rounded-tiny px-1.5 py-0 text-micro",
        default: "h-5 rounded-compact",
        lg: "h-6 gap-1.5 rounded-pill text-caption",
      },
      variant: {
        default: "bg-surface-muted text-content-secondary",
        primary: "bg-action text-on-action",
        secondary: "bg-surface-panel border-line-subtle text-content-secondary",
        outline: "border-line-subtle bg-transparent text-content-secondary",
        destructive: "bg-status-error-subtle text-status-error",
        warning: "bg-status-warning-subtle text-status-warning",
        success: "bg-status-success-subtle text-status-success",
        progress: "bg-status-progress-subtle text-status-progress",
        mint: "bg-tag-mint-surface text-tag-mint",
        blue: "bg-tag-blue-surface text-tag-blue",
        purple: "bg-tag-purple-surface text-tag-purple",
        orange: "bg-tag-orange-surface text-tag-orange",
        pink: "bg-tag-pink-surface text-tag-pink",
        brown: "bg-tag-brown-surface text-tag-brown",
        ghost: "hover:bg-surface-muted hover:text-content-primary",
        link: "text-action underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      size: "default",
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: UiProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
