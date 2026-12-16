import * as React from "react"
import { cn } from "../lib/utils"

export interface ChipProps extends React.ComponentProps<"button"> {
  selected?: boolean
}

function Chip({ className, selected = false, ...props }: ChipProps) {
  return (
    <button
      type="button"
      data-slot="chip"
      data-selected={selected ? "true" : "false"}
      className={cn(
        "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-oreo-control border border-oreo-border bg-oreo-base px-3 text-[13px] leading-5 font-normal text-oreo-secondary shadow-oreo-default transition-colors outline-none hover:bg-oreo-hover hover:text-foreground active:bg-oreo-press focus-visible:border-oreo-border-focus disabled:pointer-events-none disabled:text-oreo-disabled disabled:opacity-60 data-[selected=true]:border-oreo-border-focus data-[selected=true]:font-medium data-[selected=true]:text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0",
        className
      )}
      {...props}
    />
  )
}

export { Chip }
