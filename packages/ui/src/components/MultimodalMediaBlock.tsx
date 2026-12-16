import { FileTextIcon, ImageIcon, Volume2Icon } from "lucide-react";
import type { MultimodalStreamItem } from "@sololab/shared-types";

export interface MultimodalMediaBlockProps {
  items: MultimodalStreamItem[];
  onOpenItem?: (item: MultimodalStreamItem) => void;
}

export function MultimodalMediaBlock({
  items,
  onOpenItem,
}: MultimodalMediaBlockProps) {
  if (items.length === 0) return null;

  return (
    <div className="grid w-full grid-cols-1 gap-[11px] sm:grid-cols-3">
      {items.map((item) => {
        const title = item.type === "image" ? item.title : item.name;
        const subtitle =
          item.type === "image"
            ? `${item.mimeType}${item.sourceLabel ? ` · ${item.sourceLabel.replace(/^由\s*/, "")}` : ""}`
            : item.type === "resource_link"
              ? (item.meta ?? "resource_link")
              : (item.durationLabel ?? "audio/wav");

        const Icon =
          item.type === "image"
            ? ImageIcon
            : item.type === "resource_link"
              ? FileTextIcon
              : Volume2Icon;

        return (
          <button
            className="flex h-16 min-w-0 cursor-pointer items-center gap-2.5 rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-surface p-3 text-left shadow-oreo-default transition-colors hover:border-oreo-border hover:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            key={item.id}
            onClick={() => onOpenItem?.(item)}
            type="button"
          >
            <div className="flex size-[38px] shrink-0 items-center justify-center overflow-hidden rounded-oreo-control bg-oreo-elevated text-oreo-secondary">
              {item.type === "image" && item.dataUrl ? (
                <img
                  alt={title}
                  className="size-full object-cover"
                  src={item.dataUrl}
                />
              ) : (
                <Icon className="size-[18px]" strokeWidth={1.6} />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-xs leading-4 font-semibold text-foreground">
                {title}
              </span>
              <span className="truncate font-mono text-[10px] leading-[14px] text-oreo-tertiary">
                {subtitle}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
