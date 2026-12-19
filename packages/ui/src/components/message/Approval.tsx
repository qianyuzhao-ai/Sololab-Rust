import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "../../ui/card";
import { Button } from "../../ui/button";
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
  const title =
    request.kind === "execute"
      ? "允许运行命令？"
      : isEditKind(request.kind)
        ? "允许修改文件？"
        : request.kind === "fetch"
          ? "允许访问网络？"
          : ["read", "search"].includes(request.kind ?? "")
            ? "允许读取内容？"
            : "允许执行操作？";
  const input = typeof request.rawInput === "string"
    ? request.rawInput
    : request.rawInput == null ? undefined : JSON.stringify(request.rawInput, null, 2);
  const description = request.title && request.title.trim() !== input?.trim() ? request.title : null;
  return (
    <Card
      variant="flat"
      role="group"
      aria-busy={submitting}
      aria-label={title}
      className="min-w-0"
    >
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {(input || request.autoReview?.trigger || request.locations.length > 0 || error) && (
        <CardContent>
          {input && (
            <pre className="max-h-48 overflow-auto rounded-control bg-surface-panel px-2.5 py-2 font-mono text-caption whitespace-pre-wrap break-all">
              {input}
            </pre>
          )}
          {request.autoReview?.trigger}
          {request.locations.map(({ path, line }, index) => (
            <p key={index} className="font-mono text-caption wrap-anywhere text-content-secondary">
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
        {submitting && <span role="status" className="text-caption text-content-secondary">正在提交…</span>}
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
