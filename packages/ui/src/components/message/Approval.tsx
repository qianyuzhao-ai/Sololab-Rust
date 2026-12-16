import { useState } from "react";
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
} from "../../ai-elements/confirmation";
import type { PermissionApprovalCardProps } from "../PermissionApprovalCard";

export function Approval({
  request,
  onSelectOption,
  onPreviewChanges,
}: PermissionApprovalCardProps) {
  const [sending, lock] = useState(false);
  const [error, setError] = useState("");
  async function submit(option: string | null) {
    if (sending) return;
    lock(true);
    setError("");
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
    <Confirmation
      state="approval-requested"
      approval={{ id: request.approvalId }}
    >
      <ConfirmationRequest>
        <ConfirmationTitle>{request.title}</ConfirmationTitle>
        {request.autoReview?.trigger && (
          <ConfirmationTitle>{request.autoReview.trigger}</ConfirmationTitle>
        )}
        {request.locations.map(({ path }, index) => (
          <ConfirmationTitle key={index}>{path}</ConfirmationTitle>
        ))}
        {error && <span role="alert">{error}</span>}
        <ConfirmationActions className="flex-wrap">
          {onPreviewChanges && (
            <ConfirmationAction variant="ghost" onClick={onPreviewChanges}>
              预览变更
            </ConfirmationAction>
          )}
          {!choices.some((option) => option.kind.startsWith("reject")) && (
            <ConfirmationAction
              variant="outline"
              disabled={sending}
              onClick={() => submit(null)}
            >
              取消
            </ConfirmationAction>
          )}
          {choices.map((option) => (
            <ConfirmationAction
              key={option.optionId}
              disabled={sending}
              variant={option.kind === "allow_once" ? "default" : "outline"}
              onClick={() => submit(option.optionId)}
            >
              {option.name}
            </ConfirmationAction>
          ))}
        </ConfirmationActions>
      </ConfirmationRequest>
    </Confirmation>
  );
}
