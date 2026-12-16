import * as React from "react"
import { cn } from "../lib/utils"

function LoadingSpinner({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="loading-spinner"
      aria-hidden="true"
      className={cn(
        "relative inline-block size-4 shrink-0 animate-spin [animation-duration:900ms]",
        className
      )}
      {...props}
    >
      {Array.from({ length: 8 }).map((_, idx) => (
        <span
          key={idx}
          className="absolute top-0 left-1/2 h-[28%] w-[10%] -translate-x-1/2 rounded-full bg-current"
          style={{
            opacity: 0.22 + (idx / 7) * 0.78,
            transform: `rotate(${idx * 45}deg)`,
            transformOrigin: "50% 178%",
          }}
        />
      ))}
    </span>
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
