import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";
import { ChevronRightIcon } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible";

function Trace({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="trace"
      className={cn(
        "flex w-full min-w-0 flex-col gap-2 *:has-[>[data-slot=trace-line]]:flex *:has-[>[data-slot=trace-line]]:w-fit *:has-[>[data-slot=trace-line]]:max-w-full *:has-[>[data-slot=trace-line]]:min-w-0 *:has-[>[data-slot=trace-line]]:rounded-control *:has-[>[data-slot=trace-line]]:text-left *:has-[>[data-slot=trace-line]]:outline-none *:has-[>[data-slot=trace-line]]:focus-visible:ring-3 *:has-[>[data-slot=trace-line]]:focus-visible:ring-focus/50",
        className,
      )}
      {...props}
    />
  );
}

function TraceLine({
  className,
  status,
  ...props
}: UiProps<"span"> & {
  status?: "running" | "error" | "pending";
}) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        "flex w-fit max-w-full min-w-0 items-center gap-1.5 text-ui text-content-secondary transition-colors in-[a,button]:cursor-pointer in-[a:hover,button:hover]:text-content-primary data-[status=error]:text-status-error data-[status=error]:in-[a:hover,button:hover]:text-status-error data-[status=pending]:text-content-tertiary",
        className,
      )}
      {...props}
    />
  );
}

function TraceIcon({ className, ...props }: UiProps<"span">) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3.5 [[data-slot=trace-title]~&]:-ml-0.5",
        className,
      )}
      {...props}
    />
  );
}

function TraceTitle({ className, ...props }: UiProps<"span">) {
  return (
    <span
      data-slot="trace-title"
      className={cn("min-w-0 truncate tabular-nums", className)}
      {...props}
    />
  );
}

function TraceDescription({
  className,
  ...props
}: UiProps<"span">) {
  return (
    <span
      data-slot="trace-description"
      className={cn(
        "shrink-0 text-content-tertiary tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

function TraceCollapsible({
  className,
  ...props
}: Omit<UiProps<typeof Collapsible>, "asChild" | "open"> &
  (
    | { open?: undefined }
    | {
        open: boolean;
        onOpenChange: NonNullable<
          UiProps<typeof Collapsible>["onOpenChange"]
        >;
      }
  )) {
  return (
    <Collapsible
      data-slot="trace-collapsible"
      className={cn("flex w-full min-w-0 flex-col", className)}
      {...props}
    />
  );
}

function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: Omit<UiProps<typeof CollapsibleTrigger>, "asChild">) {
  return (
    <CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        "group/trace-collapsible-trigger flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-control text-left text-content-secondary transition-colors outline-none hover:text-content-primary focus-visible:ring-3 focus-visible:ring-focus/50 has-[[data-status=error]]:text-status-error",
        className,
      )}
      {...props}
    >
      {children}
      <TraceIcon className="transition-transform group-aria-expanded/trace-collapsible-trigger:rotate-90">
        <ChevronRightIcon />
      </TraceIcon>
    </CollapsibleTrigger>
  );
}

function TraceCollapsibleContent({
  className,
  status,
  children,
  ...props
}: Omit<UiProps<typeof CollapsibleContent>, "asChild"> & {
  status?: "running" | "error" | "pending";
}) {
  return (
    <CollapsibleContent
      data-slot="trace-collapsible-content"
      className="min-w-0 overflow-hidden "
      {...props}
    >
      <div
        data-slot="trace-collapsible-content-inner"
        data-status={status}
        className={cn(
          "mt-2 mb-1 ml-1.5 flex min-w-0 flex-col gap-2 [&_[data-slot=message]]:text-ui border-l-2 border-line-subtle pr-1 pl-3.5 text-ui leading-relaxed wrap-break-word text-content-secondary data-[status=running]:border-content-primary/35 data-[status=error]:border-status-error",
          className,
        )}
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
};
