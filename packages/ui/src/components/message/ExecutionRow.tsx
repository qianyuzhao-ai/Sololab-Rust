import { useState, type ReactNode } from "react";
import {
  Trace,
  TraceLine,
  TraceIcon,
  TraceDescription,
  TraceTitle,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from "../../ui/trace";

export function ExecutionRow({
  title,
  openTitle,
  icon,
  detail,
  openDetail,
  defaultExpanded = false,
  status,
  extraTrigger,
  afterTrigger,
  children,
}: {
  title: string;
  openTitle?: string;
  icon?: ReactNode;
  detail?: ReactNode;
  openDetail?: ReactNode;
  defaultExpanded?: boolean;
  status?: string;
  extraTrigger?: ReactNode;
  afterTrigger?: ReactNode;
  children?: ReactNode;
}) {
  const [isOpen, setOpen] = useState(defaultExpanded);
  const effectiveTitle = isOpen && openTitle !== undefined ? openTitle : title;
  const effectiveDetail =
    isOpen && openDetail !== undefined ? openDetail : detail;
  const traceStatus =
    status === "in_progress" || status === "pending"
      ? "running"
      : status === "failed"
        ? "error"
        : undefined;
  const line = (
    <TraceLine status={traceStatus}>
      {icon && <TraceIcon>{icon}</TraceIcon>}
      <TraceTitle title={effectiveTitle} className="tabular-nums">
        {effectiveTitle}
      </TraceTitle>
      {effectiveDetail && (
        <TraceDescription>{effectiveDetail}</TraceDescription>
      )}
    </TraceLine>
  );
  return (
    <div className="min-w-0">
      <Trace>
        {children ? (
          <TraceCollapsible open={isOpen} onOpenChange={setOpen}>
            {extraTrigger ? (
              <div className="flex flex-wrap items-center gap-2">
                <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
                {extraTrigger}
              </div>
            ) : (
              <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            )}
            {afterTrigger}
            <TraceCollapsibleContent
              status={traceStatus}
              className="flex flex-col gap-2 text-[13px] [&_[data-slot=message]]:text-[13px]"
              data-selectable
            >
              {children}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
    </div>
  );
}
