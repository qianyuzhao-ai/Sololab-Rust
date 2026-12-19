"use client"

import type { UiProps } from "../component-meta"
import { floatingMotion, floatingPanel } from "./floating-styles"
import { cn } from "../lib/utils"
import * as HoverCardPrimitive from "@radix-ui/react-hover-card"

function HoverCard({
  ...props
}: UiProps<typeof HoverCardPrimitive.Root>) {
  return <HoverCardPrimitive.Root data-slot="hover-card" {...props} />
}

function HoverCardTrigger({
  ...props
}: UiProps<typeof HoverCardPrimitive.Trigger>) {
  return (
    <HoverCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />
  )
}

function HoverCardContent({
  className,
  padding = "default",
  align = "center",
  sideOffset = 6,
  ...props
}: UiProps<typeof HoverCardPrimitive.Content> & { padding?: "default" | "compact" | "none" }) {
  return (
    <HoverCardPrimitive.Portal data-slot="hover-card-portal">
      <HoverCardPrimitive.Content
        data-slot="hover-card-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          floatingMotion,
          floatingPanel,
          "w-64 origin-(--radix-hover-card-content-transform-origin) outline-hidden",
          padding === "default" && "p-4",
          padding === "compact" && "p-2",
          padding === "none" && "divide-y overflow-hidden",
          className
        )}
        {...props}
      />
    </HoverCardPrimitive.Portal>
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
