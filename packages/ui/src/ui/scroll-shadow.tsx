"use client"

import type { UiProps } from "../component-meta"
import * as React from "react"
import { cn } from "../lib/utils"

export interface ScrollShadowProps extends UiProps<"div"> {
  orientation?: "horizontal" | "vertical"
  viewport?: "editor" | "expanded"
  /** Fade length in pixels, capped at half the visible area. */
  size?: number
  /** Let a vertical mouse wheel scroll a horizontal row. */
  horizontalWheel?: boolean
}

function scrollHorizontally(event: WheelEvent) {
  const el = event.currentTarget
  if (
    !(el instanceof HTMLElement) ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.shiftKey ||
    event.deltaX ||
    !event.deltaY
  )
    return

  const unit =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1
  const previous = el.scrollLeft
  el.scrollLeft += event.deltaY * unit
  // Let the parent scroll when this row has reached its limit.
  if (el.scrollLeft !== previous) event.preventDefault()
}

/** Apply the same fade to an existing scroll viewport without nesting scroll areas. */
export function useScrollShadow(
  viewport: React.RefObject<HTMLElement | null>,
  content: React.RefObject<HTMLElement | null>,
  {
    orientation = "vertical",
    size = 28,
    horizontalWheel = false,
    dir,
    endTolerance = 0.5,
  }: Pick<
    ScrollShadowProps,
    "orientation" | "size" | "horizontalWheel" | "dir"
  > & { endTolerance?: number } = {},
) {
  const horizontal = orientation === "horizontal"
  React.useLayoutEffect(() => {
    const el = viewport.current
    const track = content.current
    if (!el || !track) return

    const rtl = horizontal && getComputedStyle(el).direction === "rtl"
    const direction = horizontal ? (rtl ? "left" : "right") : "bottom"
    let lastMask = ""
    let frame = 0
    const update = () => {
      frame = 0
      const length = horizontal ? el.clientWidth : el.clientHeight
      const extent = horizontal ? el.scrollWidth : el.scrollHeight
      const offset = horizontal
        ? rtl
          ? -el.scrollLeft
          : el.scrollLeft
        : el.scrollTop
      const fade = Math.min(size, length / 2)
      const start = offset > 0.5
      const end = extent - length - offset > endTolerance
      const mask =
        extent <= length || fade <= 0
          ? "none"
          : `linear-gradient(to ${direction}, ${start ? "transparent" : "black"}, black ${fade}px, black calc(100% - ${fade}px), ${end ? "transparent" : "black"})`
      if (mask !== lastMask) {
        el.style.maskImage = mask
        lastMask = mask
      }
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(update)
    }

    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    observer.observe(track)
    el.addEventListener("scroll", schedule, { passive: true })
    if (horizontal && horizontalWheel) {
      el.addEventListener("wheel", scrollHorizontally, { passive: false })
    }
    update()
    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      el.removeEventListener("scroll", schedule)
      el.removeEventListener("wheel", scrollHorizontally)
    }
  }, [viewport, content, horizontal, horizontalWheel, size, dir, endTolerance])
}

export function ScrollShadow({
  orientation = "vertical",
  size,
  horizontalWheel,
  viewport: preset,
  className,
  children,
  ref,
  ...props
}: ScrollShadowProps) {
  const viewport = React.useRef<HTMLDivElement>(null)
  const content = React.useRef<HTMLDivElement>(null)
  const horizontal = orientation === "horizontal"
  React.useImperativeHandle(ref, () => viewport.current!, [])

  useScrollShadow(viewport, content, {
    orientation,
    size,
    horizontalWheel,
    dir: props.dir,
  })

  return (
    <div
      ref={viewport}
      data-slot="scroll-shadow"
      data-orientation={orientation}
      className={cn(
        "sl-code-scroll",
        preset === "editor" && "max-h-45 overscroll-contain",
        preset === "expanded" && "h-[min(44dvh,480px)] overscroll-contain",
        horizontal ? "min-w-0 overflow-x-auto overscroll-x-contain" : "min-h-0 overflow-y-auto",
        className,
      )}
      {...props}
    >
      <div
        ref={content}
        data-slot="scroll-shadow-content"
        className={horizontal ? "flex w-max" : "flow-root"}
      >
        {children}
      </div>
    </div>
  )
}
