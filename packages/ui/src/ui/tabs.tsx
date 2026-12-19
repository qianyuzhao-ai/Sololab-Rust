import type { UiProps } from "../component-meta";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "../lib/utils";

function Tabs({ className, ...props }: UiProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex min-h-0 min-w-0 flex-col", className)}
      {...props}
    />
  );
}

function TabsList({
  className,
  size = "default",
  ...props
}: UiProps<typeof TabsPrimitive.List> & { size?: "sm" | "default" }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-size={size}
      className={cn(
        "group/tabs inline-flex w-fit max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-control bg-surface-panel p-0.5 text-content-secondary",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: UiProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-control-sm flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-compact border border-transparent px-2.5 text-caption font-medium whitespace-nowrap text-content-secondary transition-colors hover:text-content-primary focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-50",
        "data-[state=active]:border-line-subtle data-[state=active]:bg-surface-raised data-[state=active]:text-content-primary data-[state=active]:shadow-control [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-icon-sm",
        "group-data-[size=sm]/tabs:h-control-xs group-data-[size=sm]/tabs:gap-1 group-data-[size=sm]/tabs:px-2 group-data-[size=sm]/tabs:text-meta",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: UiProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("min-h-0 flex-1 flex-col focus-visible:-outline-offset-2 data-[state=active]:flex", className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
