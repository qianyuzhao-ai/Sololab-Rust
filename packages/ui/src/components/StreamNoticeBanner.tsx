import { AlertCircleIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import type { StreamNoticeInfo } from "@sololab/shared-types";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

export interface StreamNoticeBannerProps {
  notice: StreamNoticeInfo;
  onAction?: (notice: StreamNoticeInfo) => void;
}

export function StreamNoticeBanner({
  notice,
  onAction,
}: StreamNoticeBannerProps) {
  const isError = notice.severity === "error";
  const isWarn = notice.severity === "warning";

  if (isError)
    return (
      <div
        role="alert"
        className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-oreo-border bg-oreo-base px-[15px] py-[13px] wrap-anywhere"
      >
        <strong className="flex min-h-7 items-center gap-[9px] text-sm font-medium">
          <AlertCircleIcon className="size-4 shrink-0 text-status-error" />
          {notice.title}
        </strong>
        {notice.description && (
          <p className="min-h-[26px] text-[13px] leading-6 text-oreo-secondary">
            {notice.description}
          </p>
        )}
        {notice.actionLabel && onAction && (
          <div className="flex h-8 items-center justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-[26px] rounded-lg shadow-none"
              onClick={() => onAction(notice)}
            >
              {notice.actionLabel}
            </Button>
          </div>
        )}
      </div>
    );
  return (
    <div
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-oreo-card-sm px-3 py-2.5 text-xs",
        isWarn
          ? "bg-status-warning-subtle text-status-warning"
          : "border border-oreo-border-subtle bg-oreo-elevated text-foreground",
      )}
      role="status"
    >
      <div className="flex min-w-0 items-start gap-2">
        {isWarn ? (
          <TriangleAlertIcon className="mt-0.5 size-[15px] shrink-0" />
        ) : (
          <InfoIcon className="mt-0.5 size-[15px] shrink-0 text-oreo-secondary" />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="leading-[18px] font-medium">{notice.title}</span>
          {notice.description ? (
            <span className="leading-[18px] text-oreo-secondary">
              {notice.description}
            </span>
          ) : null}
        </div>
      </div>

      {notice.actionLabel && onAction ? (
        <Button
          className="h-6 shrink-0 rounded-oreo-control border-oreo-border-subtle bg-oreo-surface px-2.5 text-xs font-medium text-foreground shadow-none hover:bg-oreo-hover"
          onClick={() => onAction(notice)}
          size="xs"
          type="button"
          variant="outline"
        >
          {notice.actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
