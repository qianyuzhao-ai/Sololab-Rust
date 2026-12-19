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
  status,
  extraTrigger,
  afterTrigger,
  children,
}: {
  title: string;
  openTitle?: string;
  icon?: ReactNode;
  detail?: ReactNode;
  status?: "running" | "pending" | "error";
  extraTrigger?: ReactNode;
  afterTrigger?: ReactNode;
  children?: ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const effectiveTitle = isOpen && openTitle !== undefined ? openTitle : title;
  const line = (
    <TraceLine status={status}>
      {icon && <TraceIcon>{icon}</TraceIcon>}
      <TraceTitle title={effectiveTitle}>
        {effectiveTitle}
      </TraceTitle>
      {detail && <TraceDescription>{detail}</TraceDescription>}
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
              status={status}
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
