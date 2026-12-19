import type { StreamNoticeInfo } from "@sololab/shared-types";
import { Button } from "../ui/button";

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
          ? "text-body text-status-error"
          : notice.severity === "warning"
            ? "text-body text-status-warning"
            : "text-caption text-content-secondary"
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
