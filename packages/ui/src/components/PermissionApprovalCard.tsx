import { AlertTriangleIcon } from "lucide-react";
import type {
  PendingPermissionRequest,
  PermissionOption,
} from "@sololab/shared-types";
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
} from "../ai-elements/confirmation";
import { CodeBlock } from "../ai-elements/code-block";

export interface PermissionApprovalCardProps {
  request: PendingPermissionRequest;
  onSelectOption: (approvalId: string, optionId: string | null) => void;
  compact?: boolean;
}

export function PermissionApprovalCard({
  request,
  onSelectOption,
  compact = false,
}: PermissionApprovalCardProps) {
  const allowOptions = request.options.filter(
    (o) =>
      o.kind === "allow_once" || o.kind === "allow_always" || o.kind === "other",
  );
  const rejectOptions = request.options.filter(
    (o) => o.kind === "reject_once" || o.kind === "reject_always",
  );

  const renderOptionBtn = (opt: PermissionOption, isPrimary: boolean) => {
    const isDanger = opt.kind === "reject_once" || opt.kind === "reject_always";
    return (
      <ConfirmationAction
        className={
          isDanger
            ? "border-[var(--color-border-danger)] bg-[var(--color-status-danger-soft)] text-[var(--color-status-danger)] hover:opacity-90"
            : undefined
        }
        key={opt.optionId}
        onClick={() => onSelectOption(request.approvalId, opt.optionId)}
        variant={isPrimary ? "default" : isDanger ? "outline" : "secondary"}
      >
        {opt.name}
      </ConfirmationAction>
    );
  };

  return (
    <Confirmation
      approval={{ id: request.approvalId }}
      aria-label={`权限请求: ${request.title}`}
      className="overflow-hidden rounded-xl border-[var(--color-border-warn)] bg-card p-0"
      state="approval-requested"
    >
      <div
        className={
          compact
            ? "flex flex-wrap items-center justify-between gap-2 border-[var(--color-border-warn)] border-b bg-[var(--color-status-warn-soft)] px-3 py-2"
            : "flex flex-wrap items-center justify-between gap-2 border-[var(--color-border-warn)] border-b bg-[var(--color-status-warn-soft)] px-3.5 py-2.5"
        }
      >
        <div className="inline-flex items-center gap-2">
          <AlertTriangleIcon className="size-3.5 shrink-0 text-[var(--color-status-warn)]" />
          <ConfirmationTitle className="font-semibold text-[12.5px] text-[var(--color-status-warn)]">
            需要工具执行授权
          </ConfirmationTitle>
        </div>

        {request.autoReview?.trigger ? (
          <span className="text-[11.5px] text-[var(--color-status-warn)]">
            AutoReview 升级：{request.autoReview.trigger}
          </span>
        ) : null}
      </div>

      <ConfirmationRequest>
        <div className={compact ? "space-y-2.5 p-3" : "space-y-3 p-3.5"}>
          <div className="space-y-1.5 rounded-lg border border-border bg-[var(--color-bg-code)] p-2.5">
            <code className="block break-words font-mono text-xs text-foreground">
              {request.title}
            </code>

            {request.locations.length > 0 ? (
              <code className="block break-all font-mono text-[11px] text-muted-foreground">
                {request.locations
                  .map((l) => (l.line ? `${l.path}:${l.line}` : l.path))
                  .join(", ")}
              </code>
            ) : null}

            {request.rawInput !== undefined && request.rawInput !== null ? (
              <CodeBlock
                className="mt-1.5 border-border/60"
                code={
                  typeof request.rawInput === "string"
                    ? request.rawInput
                    : JSON.stringify(request.rawInput, null, 2)
                }
                language="json"
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!compact ? (
              <span className="text-[11.5px] text-muted-foreground">
                选择操作后继续当前回合：
              </span>
            ) : null}

            <ConfirmationActions className="ml-auto flex-wrap">
              {rejectOptions.length > 0 ? (
                rejectOptions.map((opt) => renderOptionBtn(opt, false))
              ) : (
                <ConfirmationAction
                  className="border-[var(--color-border-danger)] bg-[var(--color-status-danger-soft)] text-[var(--color-status-danger)]"
                  onClick={() => onSelectOption(request.approvalId, null)}
                  variant="outline"
                >
                  拒绝 (Esc)
                </ConfirmationAction>
              )}

              {allowOptions
                .slice()
                .reverse()
                .map((opt) => renderOptionBtn(opt, opt.kind === "allow_once"))}
            </ConfirmationActions>
          </div>
        </div>
      </ConfirmationRequest>
    </Confirmation>
  );
}
