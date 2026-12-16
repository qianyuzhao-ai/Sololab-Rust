import { useState } from "react";
import { ExternalLink, FileCode2, Shield } from "lucide-react";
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
    <div className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-oreo-border bg-oreo-base px-[15px] py-[13px]">
      <div className="flex min-h-7 items-center gap-[9px]">
        <Shield className="size-4 shrink-0 text-status-warning" />
        <strong className="min-w-0 flex-1 text-[15px] font-semibold wrap-anywhere">
          {request.title}
        </strong>
        <span className="text-xs text-status-warning">
          {sending ? "正在提交" : "等待你确认"}
        </span>
      </div>
      {request.autoReview?.trigger && (
        <p className="min-h-[26px] text-[13px] leading-6 text-oreo-secondary wrap-anywhere">
          {request.autoReview.trigger}
        </p>
      )}
      {request.locations.length > 0 && (
        <div className="flex min-h-8 flex-wrap items-center gap-[9px]">
          {request.locations.map((loc, i) => (
            <span
              key={i}
              className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg border bg-oreo-elevated px-2 py-1 text-xs"
              title={loc.path}
            >
              <FileCode2 size={14} />
              <span className="truncate">{loc.path}</span>
            </span>
          ))}
        </div>
      )}
      {error && (
        <span role="alert" className="text-xs text-status-error">
          {error}
        </span>
      )}
      <div className="flex min-h-[43px] flex-wrap items-center justify-end gap-[9px] border-t border-oreo-border-subtle pt-2">
        {onPreviewChanges && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="mr-auto px-0 has-[>svg]:px-0"
            onClick={onPreviewChanges}
          >
            预览变更
            <ExternalLink className="size-3.5" />
          </Button>
        )}
        {!choices.some((o) => o.kind.startsWith("reject")) && (
          <Button
            size="sm"
            className="h-[26px] rounded-lg shadow-none"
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
            className="h-[26px] rounded-lg shadow-none"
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
