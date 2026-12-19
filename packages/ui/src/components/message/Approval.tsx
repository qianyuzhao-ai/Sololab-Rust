import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "../../ui/card";
import { Button } from "../../ui/button";
import { ShieldCheck, Terminal } from "lucide-react";
import { commandInput, replacementInput, reviewReason } from "./adapters";
import { isEditKind } from "./results";
import type { PendingPermissionRequest } from "@sololab/shared-types";

export type StreamPermission = PendingPermissionRequest & {
  submitting?: boolean;
  error?: string;
};

export function Approval({
  request,
  onSelectOption,
}: {
  request: StreamPermission;
  onSelectOption: (id: string, optionId: string | null) => void | Promise<void>;
}) {
  const { submitting, error } = request;
  const choices = [...request.options].sort(
    (a, b) => Number(a.kind === "allow_once") - Number(b.kind === "allow_once"),
  );
  const reason = reviewReason(request.autoReview) ??
    (request.autoReview?.decision === "escalated" ? "自动审查已转人工确认" : undefined);
  const title = request.kind === "mcp" ? "允许调用 MCP 工具？" :
    request.kind === "execute"
      ? "允许运行命令？"
      : isEditKind(request.kind)
        ? "允许修改文件？"
        : request.kind === "fetch"
          ? "允许访问网络？"
          : ["read", "search"].includes(request.kind ?? "")
            ? "允许读取内容？"
            : "允许执行操作？";
  const command = request.kind === "execute" ? commandInput(request.rawInput) : undefined;
  const edit = isEditKind(request.kind) ? replacementInput(request.rawInput) : undefined;
  const extras =
    command &&
    Object.entries(request.rawInput as Record<string, unknown>).filter(
      ([key, value]) =>
        !((key === "command" || key === "CommandLine") && value === command.command) &&
        !((key === "cwd" || key === "Cwd") && value === command.cwd),
    );
  const input =
    command?.command ??
    (typeof request.rawInput === "string"
      ? request.rawInput
      : request.rawInput == null || edit
        ? undefined
        : JSON.stringify(request.rawInput, null, 2));
  const description =
    request.title && request.title.trim() !== input?.trim() ? request.title : null;
  return (
    <Card variant="flat" role="group" aria-busy={submitting} aria-label={title} className="min-w-0">
      <CardHeader>
        <CardTitle>
          <span className="flex items-center gap-2">
            <ShieldCheck aria-hidden="true" className="size-4 text-status-warning" />
            {title}
          </span>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {(edit || input || reason || request.locations.length > 0 || error) && (
        <CardContent>
          {input && (
            <div className="flex min-w-0 flex-wrap items-start gap-2 rounded-item bg-surface-panel px-3 py-2.5">
              {request.kind === "execute" && (
                <Terminal aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              )}
              <pre className="min-w-0 flex-1 overflow-auto font-mono text-ui whitespace-pre-wrap wrap-anywhere">
                {input}
              </pre>
              {command?.cwd && (
                <code className="text-caption wrap-anywhere text-content-secondary">
                  {command.cwd}
                </code>
              )}
            </div>
          )}
          {extras?.map(([key, value]) => (
            <p key={key} className="text-caption wrap-anywhere text-content-secondary">
              {key === "toolSummary" && typeof value === "string"
                ? value
                : key === "WaitMsBeforeAsync" && typeof value === "number"
                  ? `转入后台前等待 ${value} 毫秒`
                  : key === "BypassSandbox" && value === true
                    ? "请求在沙盒外执行"
                    : `${key}: ${JSON.stringify(value)}`}
            </p>
          ))}
          {edit && (
            <div className="overflow-hidden rounded-control font-mono text-caption">
              <p className="bg-surface-panel px-3 py-2 wrap-anywhere">{edit.path}</p>
              <pre className="max-h-48 overflow-auto bg-status-error-subtle px-3 py-2 whitespace-pre-wrap wrap-anywhere text-status-error">
                − {edit.before}
              </pre>
              <pre className="max-h-48 overflow-auto bg-status-success-subtle px-3 py-2 whitespace-pre-wrap wrap-anywhere text-status-success">
                + {edit.after}
              </pre>
            </div>
          )}
          {reason && (
            <p className="text-ui wrap-anywhere text-status-warning">
              {reason}
            </p>
          )}
          {request.locations
            .filter((location) => location.path !== edit?.path || location.line != null)
            .map(({ path, line }, index) => (
              <p
                key={index}
                className="font-mono text-caption wrap-anywhere text-content-secondary"
              >
                {path}
                {line ? `:${line}` : ""}
              </p>
            ))}
          {error && (
            <p role="alert" className="text-caption text-status-error">
              {error}
            </p>
          )}
        </CardContent>
      )}
      <CardFooter>
        {submitting && (
          <span role="status" className="text-caption text-content-secondary">
            正在提交…
          </span>
        )}
        {!choices.some((option) => option.kind.startsWith("reject")) && (
          <Button
            size="sm"
            variant="outline"
            disabled={submitting}
            onClick={() => onSelectOption(request.approvalId, null)}
          >
            取消
          </Button>
        )}
        {choices.map((option) => (
          <Button
            size="sm"
            key={option.optionId}
            disabled={submitting}
            variant={option.kind === "allow_once" ? "default" : "outline"}
            onClick={() => onSelectOption(request.approvalId, option.optionId)}
          >
            {option.name}
          </Button>
        ))}
      </CardFooter>
    </Card>
  );
}
