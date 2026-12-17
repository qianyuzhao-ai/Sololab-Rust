import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../ui/collapsible";

interface ExecutionRowProps {
  icon: LucideIcon;
  label: string;
  target?: string;
  title?: string;
  failed?: boolean;
  defaultExpanded?: boolean;
  children: ReactNode;
}

export function ExecutionRow({
  icon: Icon,
  label,
  target,
  title,
  failed,
  defaultExpanded = false,
  children,
}: ExecutionRowProps) {
  return (
    <Collapsible defaultOpen={defaultExpanded}>
      <CollapsibleTrigger
        title={title}
        className="group/step flex max-w-full cursor-pointer items-center gap-2 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-ring"
      >
        <Icon className="size-4 shrink-0" />
        <span className="truncate">
          <span className={failed ? "text-destructive" : undefined}>
            {label}
          </span>
          {target && ` ${target}`}
        </span>
        <ChevronRight className="-ml-1 size-4 shrink-0 transition-transform group-data-[state=open]/step:rotate-90 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsibleContent className="ml-2 mt-2 space-y-2 border-l pl-4 text-sm wrap-anywhere text-muted-foreground">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
