import { useState } from "react";
import { FileDiff, FileCode2, Shield } from "lucide-react";
import type { PendingPermissionRequest } from "@sololab/shared-types";
import { Button } from "../ui/button";

export interface PermissionApprovalCardProps {
  request: PendingPermissionRequest;
  onSelectOption: (id: string, optionId: string | null) => void | Promise<void>;
  onPreviewChanges?: () => void;
  compact?: boolean;
}
export function PermissionApprovalCard({
  request,
  onSelectOption,
  onPreviewChanges,
}: PermissionApprovalCardProps) {
  const [sending, lock] = useState(false);
  const [error, setError] = useState("");
  async function submit(option: string | null) {
    if (sending) return;
    lock(true);
    try {
      await onSelectOption(request.approvalId, option);
    } catch (e) {
      setError(String(e));
      lock(false);
    }
  }
  const choices = [...request.options].sort(
    (a, b) => Number(a.kind === "allow_once") - Number(b.kind === "allow_once"),
  );
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-group border border-line bg-surface-base px-4 py-3">
      <div className="flex min-h-7 items-center gap-2">
        <Shield className="size-4 shrink-0 text-status-warning" />
        <strong className="min-w-0 flex-1 text-heading font-semibold wrap-anywhere">
          {request.title}
        </strong>
        <span className="text-caption text-status-warning">
          {sending ? "正在提交" : "等待你确认"}
        </span>
      </div>
      {request.autoReview?.trigger && (
        <p className="min-h-control-xs text-ui leading-6 text-content-secondary wrap-anywhere">
          {request.autoReview.trigger}
        </p>
      )}
      {request.locations.length > 0 && (
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {request.locations.map((loc, i) => (
            <span
              key={i}
              className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-card border bg-surface-panel px-2 py-1 text-caption"
              title={loc.path}
            >
              <FileCode2 size={14} />
              <span className="truncate">{loc.path}</span>
            </span>
          ))}
        </div>
      )}
      {error && (
        <span role="alert" className="text-caption text-status-error">
          {error}
        </span>
      )}
      <div className="flex min-h-11 flex-wrap items-center justify-end gap-2 border-t border-line-subtle pt-2">
        {onPreviewChanges && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="mr-auto"
            onClick={onPreviewChanges}
          >
            预览变更
            <FileDiff className="size-3.5" />
          </Button>
        )}
        {!choices.some((o) => o.kind.startsWith("reject")) && (
          <Button
            size="sm"
            disabled={sending}
            variant="outline"
            onClick={() => submit(null)}
          >
            取消
          </Button>
        )}
        {choices.map((opt) => (
          <Button
            type="button"
            key={opt.optionId}
            disabled={sending}
            size="sm"
            variant={opt.kind === "allow_once" ? "default" : "outline"}
            onClick={() => submit(opt.optionId)}
          >
            {opt.name.replace(/\s*(↵|\(Esc\))\s*$/i, "")}
          </Button>
        ))}
      </div>
    </div>
  );
}
