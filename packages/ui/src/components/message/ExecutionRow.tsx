import { memo, useState, type ReactNode } from "react";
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

export const ExecutionRow = memo(function ExecutionRow({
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
  children?: ReactNode | (() => ReactNode);
}) {
  const [isOpen, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setHasOpened(true);
  };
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
  const body =
    typeof children === "function" ? (isOpen || hasOpened ? children() : null) : children;
  return (
    <div className="min-w-0 py-1.5">
      <Trace>
        {children ? (
          <TraceCollapsible open={isOpen} onOpenChange={handleOpenChange}>
            <TraceCollapsibleTrigger className="w-full">{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent status={status} data-selectable>
              {body}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
    </div>
  );
});
