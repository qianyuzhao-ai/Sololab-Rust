import * as React from "react"
import { cn } from "../lib/utils"

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-oreo-tiny border border-oreo-border-subtle bg-oreo-elevated px-1.5 font-mono text-[11px] leading-4 font-normal text-oreo-tertiary select-none",
        className
      )}
      {...props}
    />
  )
}

export { Kbd }
