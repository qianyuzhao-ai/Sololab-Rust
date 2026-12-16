import { useMemo, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  QuoteIcon,
  CirclePause,
  RefreshCwIcon,
} from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { Button } from "../ui/button";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "../ai-elements/message";

export interface MarkdownContentProps {
  text: string;
  streaming?: boolean;
  stopped?: boolean;
  showActions?: boolean;
  onClickFileRef?: (filePath: string) => void;
  onQuote?: (text: string) => void;
  onRegenerate?: () => void;
  onResumeStopped?: () => void;
}

const FILE_SCHEME_PREFIX = "streamdown://file/";

function preserveFileProtocolLinks(markdown: string): string {
  return markdown.replace(
    /\]\(file:\/\/([^)]+)\)/g,
    (_m, rest: string) => `](${FILE_SCHEME_PREFIX}${rest})`,
  );
}

export function MarkdownContent({
  text,
  streaming = false,
  stopped = false,
  showActions = false,
  onClickFileRef,
  onQuote,
  onRegenerate,
  onResumeStopped,
}: MarkdownContentProps) {
  const [copyError, reportCopyError] = useState(false);
  const [copied, setCopied] = useState(false);

  const normalizedMarkdown = useMemo(
    () => preserveFileProtocolLinks(text),
    [text],
  );

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children, onClick, ...rest }) => {
        const rawHref = typeof href === "string" ? href : "";
        const DefaultAnchor = defaultComponents.a;
        if (onClickFileRef && rawHref.startsWith(FILE_SCHEME_PREFIX)) {
          const targetPath = rawHref.slice(FILE_SCHEME_PREFIX.length);
          return (
            <DefaultAnchor
              className="rounded-oreo-tiny bg-oreo-subtle px-1 py-0.5 font-mono text-[12px] text-foreground no-underline hover:bg-oreo-press"
              href="#"
              onClick={(e) => {
                e.preventDefault();
                onClickFileRef(targetPath);
                onClick?.(e);
              }}
              {...rest}
            >
              {children}
            </DefaultAnchor>
          );
        }
        return (
          <DefaultAnchor href={href} onClick={onClick} {...rest}>
            {children}
          </DefaultAnchor>
        );
      },
    }),
    [onClickFileRef],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      reportCopyError(true);
      window.setTimeout(() => reportCopyError(false), 2000);
    }
  };

  return (
    <Message from="assistant" className="group/reply">
      <MessageContent
        data-message-body=""
        className="text-[15px] leading-[26px] overflow-visible wrap-anywhere"
      >
        <MessageResponse
          controls={{ code: { copy: true, download: false } }}
          className={
            streaming
              ? "[&>p:last-child]:after:ml-1 [&>p:last-child]:after:inline-block [&>p:last-child]:after:h-[18px] [&>p:last-child]:after:w-0.5 [&>p:last-child]:after:align-middle [&>p:last-child]:after:bg-status-progress"
              : undefined
          }
          components={components}
          isAnimating={streaming}
        >
          {normalizedMarkdown}
        </MessageResponse>
      </MessageContent>

      {stopped ? (
        <div
          role="status"
          className="flex min-h-8 flex-wrap items-center gap-[9px]"
        >
          <CirclePause className="size-4 shrink-0 text-status-warning" />
          <span className="text-sm font-medium">已停止生成</span>
          <span className="flex-1 text-xs text-oreo-secondary">
            已保留部分回复
          </span>
          {onResumeStopped && (
            <Button
              className="h-[26px] rounded-lg shadow-none"
              variant="outline"
              size="sm"
              onClick={onResumeStopped}
              type="button"
            >
              继续生成
            </Button>
          )}
        </div>
      ) : null}

      {showActions && !streaming && !stopped ? (
        <div className="mt-0.5 flex w-full items-center justify-between gap-4">
          <MessageActions className="pointer-events-none gap-1 opacity-0 transition-opacity duration-150 group-hover/reply:pointer-events-auto group-hover/reply:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 motion-reduce:transition-none">
            <MessageAction
              className="size-6 rounded-[6px] text-oreo-tertiary hover:text-foreground"
              label={copied ? "已复制" : "复制回复"}
              onClick={() => void handleCopy()}
              tooltip={copied ? "已复制" : "复制"}
            >
              {copied ? (
                <CheckIcon className="size-3.5 text-status-success" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
            </MessageAction>
            {onQuote && (
              <MessageAction
                label="引用回复"
                tooltip="引用到输入框"
                onClick={() => onQuote(text)}
              >
                <QuoteIcon className="size-3.5" />
              </MessageAction>
            )}
            {onRegenerate && (
              <MessageAction
                className="size-6 rounded-[6px] text-oreo-tertiary hover:text-foreground"
                label="重新生成"
                onClick={onRegenerate}
                tooltip="重新生成"
              >
                <RefreshCwIcon className="size-3.5" />
              </MessageAction>
            )}
          </MessageActions>

          {copyError && (
            <span role="alert" className="text-xs text-status-error">
              复制失败，请手动选择文字
            </span>
          )}
        </div>
      ) : null}
    </Message>
  );
}
