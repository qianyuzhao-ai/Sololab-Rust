import { useState } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "../../ui/card";
import { Button } from "../../ui/button";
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
  const title =
    request.kind === "execute"
      ? "允许运行命令？"
      : ["edit", "move", "delete"].includes(request.kind ?? "")
        ? "允许修改文件？"
        : request.kind === "fetch"
          ? "允许访问网络？"
          : ["read", "search"].includes(request.kind ?? "")
            ? "允许读取内容？"
            : "允许执行操作？";
  const input =
    typeof request.rawInput === "string"
      ? request.rawInput
      : JSON.stringify(request.rawInput, null, 2);
  return (
    <Card
      aria-label={title}
      className="gap-3 rounded-xl py-3.5 text-sm shadow-none"
    >
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {request.title && <CardDescription>{request.title}</CardDescription>}
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-1.5 wrap-break-word">
        {input && (
          <pre className="max-h-48 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs whitespace-pre-wrap break-all">
            {input}
          </pre>
        )}
        {request.autoReview?.trigger}
        {request.locations.map(({ path, line }, index) => (
          <p key={index} className="font-mono text-xs text-muted-foreground">
            {path}
            {line ? `:${line}` : ""}
          </p>
        ))}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        {onPreviewChanges && (
          <Button size="sm" variant="ghost" onClick={onPreviewChanges}>
            预览变更
          </Button>
        )}
        {!choices.some((option) => option.kind.startsWith("reject")) && (
          <Button
            size="sm"
            variant="outline"
            disabled={sending}
            onClick={() => submit(null)}
          >
            取消
          </Button>
        )}
        {choices.map((option) => (
          <Button
            size="sm"
            key={option.optionId}
            disabled={sending}
            variant={option.kind === "allow_once" ? "default" : "outline"}
            onClick={() => submit(option.optionId)}
          >
            {option.name}
          </Button>
        ))}
      </CardFooter>
    </Card>
  );
}
