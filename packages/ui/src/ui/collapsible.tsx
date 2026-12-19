"use client";

import type { UiProps } from "../component-meta";
import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { cn } from "../lib/utils";

function Collapsible({
  className,
  variant,
  ...props
}: UiProps<typeof CollapsiblePrimitive.Root> & { variant?: "default" | "panel" }) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="collapsible"
      className={cn(
        "group not-prose min-w-0",
        variant === "panel" && "overflow-hidden rounded-card border border-line-subtle bg-surface-raised",
        className,
      )}
      {...props}
    />
  );
}

function CollapsibleTrigger({
  className,
  variant,
  ...props
}: UiProps<typeof CollapsiblePrimitive.Trigger> & { variant?: "default" | "row" | "compact" }) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={cn(
        "group flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-control text-left text-body text-content-secondary transition-colors hover:text-content-primary disabled:cursor-default disabled:opacity-50",
        variant === "row" && "justify-between rounded-none px-3.5 py-2.5 text-content-primary hover:bg-hover focus-visible:-outline-offset-2",
        variant === "compact" && "w-fit text-caption",
        className,
      )}
      {...props}
    />
  );
}

function CollapsibleContent({
  className,
  variant,
  ...props
}: UiProps<typeof CollapsiblePrimitive.Content> & {
  variant?: "default" | "panel" | "detail" | "list" | "prose";
}) {
  return (
    <CollapsiblePrimitive.Content
      data-slot="collapsible-content"
      className={cn(
        "min-w-0 outline-none duration-disclose ease-disclose motion-safe:data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1 motion-safe:data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-1",
        variant === "panel" && "space-y-3 border-t border-line-subtle p-3",
        variant === "detail" && "space-y-2 border-t border-line-subtle bg-surface-panel px-3.5 py-3 text-caption wrap-anywhere",
        variant === "list" && "flex flex-col gap-2 text-caption",
        variant === "prose" && "text-body text-content-secondary",
        className,
      )}
      {...props}
    />
  );
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
