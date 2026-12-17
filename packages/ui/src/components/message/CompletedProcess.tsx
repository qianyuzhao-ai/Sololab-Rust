import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../ui/collapsible";
import { completionLabel } from "./execution";

function ProcessContent({ children }: { children: () => ReactNode }) {
  return <>{children()}</>;
}

export function CompletedProcess({
  startedAt,
  completedAt,
  children,
}: {
  startedAt?: string;
  completedAt?: number;
  children: () => ReactNode;
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-ring">
        {completionLabel(startedAt, completedAt)}
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 pt-4">
        <ProcessContent>{children}</ProcessContent>
      </CollapsibleContent>
    </Collapsible>
  );
}
