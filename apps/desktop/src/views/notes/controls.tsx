import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@sololab/ui";
import { Brain, CalendarDays, FileText, type LucideIcon } from "lucide-react";
import type { NotePage } from "@sololab/shared-types";

export type Panel = "new" | "tags" | "move" | "trash" | "history" | "memory" | "backup" | "conflict";
export type ShowPanel = (kind: Panel, parentId?: string) => void;
export type OpenPage = (id: string, blockId?: string) => void;

export function PageIcon({ page }: { page: NotePage }) {
  const Icon = page.day || page.id === "journal" ? CalendarDays : page.id === "memory" ? Brain : FileText;
  return <Icon aria-hidden="true" />;
}

export function Tool({ label, icon: Icon, small, pressed, disabled, onClick }: {
  label: string; icon: LucideIcon; small?: boolean; pressed?: boolean; disabled?: boolean;
  onClick: () => void;
}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button size={small ? "icon-xs" : "icon-sm"} variant="ghost" aria-label={label}
        aria-pressed={pressed} disabled={disabled} onClick={onClick}><Icon aria-hidden="true" /></Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}
