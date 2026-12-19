import React from "react";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@sololab/ui";
import { BookOpen, Brain, CalendarDays, ClipboardList, FileText, NotebookPen } from "lucide-react";

const pageIcons = { reading: BookOpen, product: ClipboardList, memory: Brain, review: NotebookPen, journal: CalendarDays };

export function PageIcon({ page }) {
  const Icon = page.day ? CalendarDays : pageIcons[page.id] ?? FileText;
  return <Icon aria-hidden="true" />;
}

export function Tool({ label, icon: Icon, ...props }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button size="icon-sm" variant="ghost" aria-label={label} {...props}><Icon aria-hidden="true" /></Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}
