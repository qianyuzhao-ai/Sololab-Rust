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
  icon,
  detail,
  status,
  children,
}: {
  title: string;
  icon?: ReactNode;
  detail?: ReactNode;
  status?: "running" | "pending" | "error";
  children?: ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const line = (
    <TraceLine status={status} className="w-full flex-1">
      {icon && (
        <TraceIcon>
          <span className="relative flex bg-surface-base [&_svg]:size-4">{icon}</span>
        </TraceIcon>
      )}
      <TraceTitle title={title} className="flex-1">
        {title}
      </TraceTitle>
      {detail && (
        <TraceDescription className="max-w-2/5">
          <span className="block truncate text-caption">{detail}</span>
        </TraceDescription>
      )}
    </TraceLine>
  );
  return (
    <div className="min-w-0 py-1.5">
      <Trace>
        {children ? (
          <TraceCollapsible open={isOpen} onOpenChange={setOpen}>
            <TraceCollapsibleTrigger className="w-full">{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent status={status} data-selectable>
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
