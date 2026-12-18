import type { KeyboardEvent, ReactNode } from "react";
import { ArrowLeft, Search, X } from "lucide-react";
import { ScrollShadow } from "@sololab/ui";

interface SidebarPanelProps {
  children: ReactNode;
  onBack: () => void;
  search: string;
  searchId?: string;
  searchLabel: string;
  onSearch: (value: string) => void;
  onSearchKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function SidebarPanel({
  children, onBack, search, searchId, searchLabel, onSearch, onSearchKeyDown,
}: SidebarPanelProps) {
  return (
    <div className="-mr-3 flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="mb-1 h-7 shrink-0" data-tauri-drag-region />

      <div className="mr-3 flex shrink-0 flex-col gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex h-[34px] w-full cursor-pointer items-center gap-[9px] rounded-lg px-2.5 text-[13.5px] font-medium text-foreground transition-colors hover:bg-oreo-hover focus-visible:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
        >
          <ArrowLeft
            className="size-[15px] shrink-0 text-oreo-secondary"
            strokeWidth={1.85}
            aria-hidden="true"
          />
          <span>返回应用</span>
        </button>

        <label className="flex h-[34px] items-center gap-2 rounded-full border border-oreo-border bg-oreo-surface/65 px-3 transition-colors focus-within:border-oreo-border-focus/50 focus-within:bg-oreo-surface">
          <Search
            className="size-[15px] shrink-0 text-oreo-tertiary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            id={searchId}
            aria-label={searchLabel}
            placeholder="搜索"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-oreo-tertiary outline-none"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape" && search) {
                e.preventDefault();
                onSearch("");
                return;
              }
              onSearchKeyDown(e);
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => onSearch("")}
              className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
            >
              <X className="size-3" strokeWidth={2} />
            </button>
          )}
        </label>
      </div>

      <ScrollShadow
        className="sl-code-scroll mt-3 flex-1 pr-3"
        contentClassName="flex flex-col pb-2"
      >
        {children}
      </ScrollShadow>
    </div>
  );
}
