import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"
import * as Slot from "@radix-ui/react-slot"

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-oreo-control border border-transparent px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap transition-[color,background-color,box-shadow] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-oreo-subtle text-oreo-secondary",
        primary: "bg-primary text-primary-foreground",
        secondary: "bg-oreo-elevated border-oreo-border-subtle text-oreo-secondary",
        outline: "border-oreo-border-subtle bg-transparent text-oreo-secondary",
        destructive: "bg-status-error-subtle text-status-error",
        warning: "bg-status-warning-subtle text-status-warning",
        success: "bg-status-success-subtle text-status-success",
        progress: "bg-status-progress-subtle text-status-progress",
        /* Oreo 6-Color Semantic Tag Palette (Figma: Oreo / Tag/*) */
        mint: "bg-palette-mint-bg text-palette-mint-text",
        blue: "bg-palette-blue-bg text-palette-blue-text",
        purple: "bg-palette-purple-bg text-palette-purple-text",
        orange: "bg-palette-orange-bg text-palette-orange-text",
        pink: "bg-palette-pink-bg text-palette-pink-text",
        brown: "bg-palette-brown-bg text-palette-brown-text",
        ghost: "hover:bg-oreo-subtle hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
