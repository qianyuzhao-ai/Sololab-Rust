import { AlertCircleIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import type { StreamNoticeInfo } from "@sololab/shared-types";
import { Alert, AlertDescription, AlertTitle } from "../ai-elements/ui/alert";
import { Button } from "../ai-elements/ui/button";

export interface StreamNoticeBannerProps {
  notice: StreamNoticeInfo;
  onAction?: (notice: StreamNoticeInfo) => void;
}

export function StreamNoticeBanner({
  notice,
  onAction,
}: StreamNoticeBannerProps) {
  const Icon =
    notice.severity === "error"
      ? AlertCircleIcon
      : notice.severity === "warning"
        ? TriangleAlertIcon
        : InfoIcon;
  return (
    <Alert variant={notice.severity === "error" ? "destructive" : "default"}>
      <Icon />
      <AlertTitle>{notice.title}</AlertTitle>
      <AlertDescription>
        {notice.description}
        {notice.actionLabel && onAction && (
          <Button variant="outline" size="sm" onClick={() => onAction(notice)}>
            {notice.actionLabel}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
