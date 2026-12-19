import type { UiProps } from "../component-meta"
import { useRef } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"
import { Button } from "./button"
import { floatingMotion } from "./floating-styles"
import { cn } from "../lib/utils"

function Dialog({
  ...props
}: UiProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogPortal({
  ...props
}: UiProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: UiProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  backdrop = "default",
  ...props
}: UiProps<typeof DialogPrimitive.Overlay> & {
  backdrop?: "default" | "strong"
}) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-(--z-modal) duration-disclose ease-disclose data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-safe:data-[state=open]:animate-in data-[state=open]:fade-in-0",
        backdrop === "strong" ? "bg-overlay-strong backdrop-blur-sm" : "bg-overlay",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  onOpenAutoFocus,
  onCloseAutoFocus,
  showCloseButton = true,
  size = "default",
  ...props
}: UiProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  size?: "sm" | "default" | "lg" | "preview"
}) {
  const openerRef = useRef<HTMLElement | null>(null)
  const isPreview = size === "preview"
  return (
    <DialogPortal>
      <DialogOverlay backdrop={isPreview ? "strong" : "default"} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-size={size}
        onOpenAutoFocus={(event) => {
          // A menu item that launches a dialog disappears before it closes.
          // Radix menus are labelled by the button or row that opened them.
          const doc = (event.target as HTMLElement).ownerDocument
          const id = doc.activeElement?.closest('[role="menu"]')?.getAttribute("aria-labelledby")
          openerRef.current = id ? doc.getElementById(id) : doc.activeElement?.closest("button") ?? null
          onOpenAutoFocus?.(event)
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          const opener = openerRef.current
          if (!opener?.isConnected || event.defaultPrevented) return
          const doc = opener.ownerDocument
          if (doc.activeElement === doc.body && opener.matches("button:enabled")) {
            event.preventDefault()
            opener.focus({ preventScroll: true })
          }
        }}
        className={cn(
          isPreview
            ? "fixed inset-0 z-(--z-modal) flex flex-col overflow-hidden text-content-primary outline-none duration-disclose ease-disclose motion-safe:animate-in fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
            : cn(
                "fixed top-1/2 left-1/2 z-(--z-modal) grid max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-dialog border border-line-subtle bg-surface-raised text-content-primary shadow-overlay outline-none",
                floatingMotion,
                "duration-disclose ease-disclose",
                size === "sm" && "w-95 gap-4 p-5",
                size === "default" && "w-105 p-6",
                size === "lg" && "flex max-h-[min(86dvh,calc(100dvh-2rem))] w-175 flex-col overflow-hidden",
              ),
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="关闭" className="absolute top-3.5 right-3.5">
              <XIcon aria-hidden="true" />
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1 text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex items-center justify-end gap-2", className)}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  compact,
  ...props
}: UiProps<typeof DialogPrimitive.Title> & { compact?: boolean }) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "flex min-w-0 items-center gap-2 text-content-primary",
        compact ? "block truncate text-caption font-medium" : "text-heading font-semibold",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  visuallyHidden,
  ...props
}: UiProps<typeof DialogPrimitive.Description> & { visuallyHidden?: boolean }) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-ui leading-5 text-content-secondary", visuallyHidden && "sr-only", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
}
