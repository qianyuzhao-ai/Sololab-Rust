import type { UiProps } from "../component-meta"
import { cn } from "../lib/utils"

function Card({ className, variant = "default", ...props }: UiProps<"div"> & { variant?: "default" | "flat" }) {
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(
        "flex flex-col gap-4 rounded-card border border-line-subtle bg-surface-raised py-4 text-content-primary",
        variant === "default" && "shadow-panel",
        className
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-4 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-4",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("text-heading", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-caption text-balance text-content-secondary", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("flex min-w-0 flex-col gap-1.5 px-4 wrap-break-word", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex flex-wrap items-center justify-end gap-2 px-4 [.border-t]:pt-4", className)}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
