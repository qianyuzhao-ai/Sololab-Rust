"use client";

import { Badge } from "../ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import { cn } from "../lib/utils";
import type { DynamicToolUIPart, ToolUIPart } from "./types";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  CircleIcon,
  ClockIcon,
  WrenchIcon,
  XCircleIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { isValidElement } from "react";

import { CodeBlock } from "./code-block";

export type ToolProps = ComponentProps<typeof Collapsible>;

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible
    className={cn(
      "group not-prose w-full overflow-hidden rounded-[10px] border border-border bg-card",
      className,
    )}
    {...props}
  />
);

export type ToolPart = ToolUIPart | DynamicToolUIPart;

export type ToolHeaderProps = {
  title?: string;
  className?: string;
} & (
  | { type: ToolUIPart["type"]; state: ToolUIPart["state"]; toolName?: never }
  | {
      type: DynamicToolUIPart["type"];
      state: DynamicToolUIPart["state"];
      toolName: string;
    }
);

const statusLabels: Record<ToolPart["state"], string> = {
  "approval-requested": "待审批",
  "approval-responded": "已响应",
  "input-available": "执行中",
  "input-streaming": "准备中",
  "output-available": "已完成",
  "output-denied": "已拒绝",
  "output-error": "失败",
};

const statusIcons: Record<ToolPart["state"], ReactNode> = {
  "approval-requested": (
    <ClockIcon className="size-3.5 text-[var(--color-status-warn)]" />
  ),
  "approval-responded": (
    <CheckCircleIcon className="size-3.5 text-[var(--color-accent)]" />
  ),
  "input-available": (
    <ClockIcon className="size-3.5 animate-pulse text-[var(--color-accent)]" />
  ),
  "input-streaming": <CircleIcon className="size-3.5 text-muted-foreground" />,
  "output-available": (
    <CheckCircleIcon className="size-3.5 text-[var(--color-status-ready)]" />
  ),
  "output-denied": (
    <XCircleIcon className="size-3.5 text-[var(--color-status-warn)]" />
  ),
  "output-error": (
    <XCircleIcon className="size-3.5 text-[var(--color-status-danger)]" />
  ),
};

export const getStatusBadge = (status: ToolPart["state"]) => (
  <Badge className="gap-1 rounded-full px-2 py-0 text-[11px]" variant="secondary">
    {statusIcons[status]}
    {statusLabels[status]}
  </Badge>
);

export const ToolHeader = ({
  className,
  title,
  type,
  state,
  toolName,
  ...props
}: ToolHeaderProps) => {
  const derivedName =
    type === "dynamic-tool" ? toolName : type.split("-").slice(1).join("-");

  return (
    <CollapsibleTrigger
      className={cn(
        "flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50",
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-2">
        <WrenchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-[12.5px]">
          {title ?? derivedName}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {getStatusBadge(state)}
        <ChevronDownIcon className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </div>
    </CollapsibleTrigger>
  );
};

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>;

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent
    className={cn(
      "space-y-3 border-border border-t bg-[var(--color-bg-code)] p-3.5 text-popover-foreground outline-none",
      className,
    )}
    {...props}
  />
);

export type ToolInputProps = ComponentProps<"div"> & {
  input: ToolPart["input"];
};

export const ToolInput = ({ className, input, ...props }: ToolInputProps) => (
  <div className={cn("space-y-1.5 overflow-hidden", className)} {...props}>
    <h4 className="font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
      参数 (Parameters)
    </h4>
    <div className="rounded-md bg-muted/40">
      <CodeBlock
        code={
          typeof input === "string" ? input : JSON.stringify(input, null, 2)
        }
        language="json"
      />
    </div>
  </div>
);

export type ToolOutputProps = ComponentProps<"div"> & {
  output: ToolPart["output"];
  errorText?: ToolPart["errorText"];
};

export const ToolOutput = ({
  className,
  output,
  errorText,
  ...props
}: ToolOutputProps) => {
  if (!(output || errorText)) {
    return null;
  }

  let Output = <div>{output as ReactNode}</div>;

  if (typeof output === "object" && output !== null && !isValidElement(output)) {
    Output = (
      <CodeBlock code={JSON.stringify(output, null, 2)} language="json" />
    );
  } else if (typeof output === "string") {
    const trimmed = output.trim();
    const isJsonLike = trimmed.startsWith("{") || trimmed.startsWith("[");
    Output = (
      <CodeBlock
        code={output}
        language={isJsonLike ? "json" : "text"}
      />
    );
  }

  return (
    <div className={cn("space-y-1.5", className)} {...props}>
      <h4 className="font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
        {errorText ? "错误 (Error)" : "返回结果 (Result)"}
      </h4>
      <div
        className={cn(
          "overflow-x-auto rounded-md text-xs [&_table]:w-full",
          errorText
            ? "bg-destructive/10 p-2.5 text-destructive"
            : "bg-muted/40 text-foreground",
        )}
      >
        {errorText && <div className="mb-1.5 font-mono">{errorText}</div>}
        {output ? Output : null}
      </div>
    </div>
  );
};
