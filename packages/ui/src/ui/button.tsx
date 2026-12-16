import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"
import * as Slot from "@radix-ui/react-slot"

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-oreo-control text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-oreo-default hover:opacity-90 active:opacity-80",
        destructive:
          "bg-status-error-subtle text-status-error border border-status-error/25 hover:bg-status-error/15 active:bg-status-error/20",
        outline:
          "border border-oreo-border bg-card text-foreground shadow-oreo-default hover:bg-oreo-hover active:bg-oreo-press",
        secondary:
          "bg-oreo-subtle text-foreground hover:bg-oreo-press",
        ghost:
          "text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground active:bg-oreo-press",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3 py-1.5 has-[>svg]:px-2.5",
        xs: "h-6 gap-1 rounded-[6px] px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1.5 rounded-oreo-control px-2.5 text-xs has-[>svg]:px-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 rounded-oreo-control px-4 text-sm has-[>svg]:px-3.5",
        icon: "size-8 rounded-oreo-capsule p-0",
        "icon-xs": "size-6 rounded-[6px] p-0 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-oreo-control p-0 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-9 rounded-oreo-capsule p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
