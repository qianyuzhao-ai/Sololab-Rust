"use client"

import type { UiProps } from "../component-meta"
import { floatingMotion } from "./floating-styles"
import { cn } from "../lib/utils"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: UiProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: UiProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: UiProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: UiProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          floatingMotion,
          "z-(--z-tooltip) w-fit origin-(--radix-tooltip-content-transform-origin) rounded-control bg-surface-inverse px-3 py-1.5 text-caption text-balance text-content-inverse",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-mark bg-surface-inverse fill-surface-inverse" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
