import type { StreamNoticeInfo } from "@sololab/shared-types";
import { Button } from "../ai-elements/ui/button";

export interface StreamNoticeBannerProps {
  notice: StreamNoticeInfo;
  onAction?: (notice: StreamNoticeInfo) => void;
}

export function StreamNoticeBanner({
  notice,
  onAction,
}: StreamNoticeBannerProps) {
  return (
    <p
      role={notice.severity === "error" ? "alert" : "status"}
      className={
        notice.severity === "error"
          ? "text-sm text-destructive"
          : notice.severity === "warning"
            ? "text-sm text-amber-600 dark:text-amber-400"
            : "text-xs text-muted-foreground"
      }
    >
      {[notice.title, notice.description].filter(Boolean).join(" · ")}
      {notice.actionLabel && onAction && (
        <Button variant="link" size="sm" onClick={() => onAction(notice)}>
          {notice.actionLabel}
        </Button>
      )}
    </p>
  );
}
