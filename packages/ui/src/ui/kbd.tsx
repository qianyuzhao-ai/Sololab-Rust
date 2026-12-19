import type { UiProps } from "../component-meta"
import { cn } from "../lib/utils"

function Kbd({ className, ...props }: UiProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-tiny border border-line-subtle bg-surface-panel px-1.5 font-mono text-meta leading-4 font-normal text-content-tertiary select-none",
        className
      )}
      {...props}
    />
  )
}

export { Kbd }
