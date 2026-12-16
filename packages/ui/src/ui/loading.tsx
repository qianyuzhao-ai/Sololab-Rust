import { LoaderCircle } from "lucide-react"
import * as React from "react"
import { cn } from "../lib/utils"

function LoadingSpinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderCircle>) {
  return (
    <LoaderCircle
      data-slot="loading-spinner"
      aria-hidden="true"
      className={cn(
        "inline-block size-4 shrink-0 motion-safe:animate-spin [animation-duration:900ms]",
        className
      )}
      {...props}
    />
  )
}

function LoadingDots({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="loading-dots"
      aria-hidden="true"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    >
      {[0, 1, 2].map((idx) => (
        <span
          key={idx}
          className="size-1 rounded-full bg-current"
          style={{
            animation: "oreo-dot-bounce 1.2s ease-in-out infinite",
            animationDelay: `${idx * 160}ms`,
          }}
        />
      ))}
    </span>
  )
}

export { LoadingSpinner, LoadingDots }
