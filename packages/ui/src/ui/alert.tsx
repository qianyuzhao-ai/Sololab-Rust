import type { UiProps } from "../component-meta"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const alertVariants = cva(
  "relative grid w-full grid-cols-[0_1fr] items-start gap-y-0.5 rounded-card border px-3 py-2.5 text-caption has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] has-[>svg]:gap-x-2.5 [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
  {
    variants: {
      layout: { inline: "", stack: "flex flex-col gap-2" },
      variant: {
        default:
          "border-line-subtle bg-surface-panel text-content-primary",
        warning:
          "border-transparent bg-status-warning-subtle text-status-warning *:data-[slot=alert-description]:text-content-secondary",
        destructive:
          "border-transparent bg-status-error-subtle text-status-error *:data-[slot=alert-description]:text-status-error",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Alert({
  className,
  variant,
  layout,
  ...props
}: UiProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant, layout }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "col-start-2 min-h-4 leading-4.5 font-medium tracking-normal",
        className
      )}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  inline,
  ...props
}: UiProps<"div"> & { inline?: boolean }) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "col-start-2 grid justify-items-start gap-1 text-caption leading-4.5 text-content-secondary [&_p]:leading-relaxed",
        inline && "inline",
        className
      )}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription }
