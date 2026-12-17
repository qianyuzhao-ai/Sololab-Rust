import { useMemo, useEffect, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { MessageImage, messageRemarkPlugins } from "./message/MessageImage";
import { TextActions } from "./message/TextActions";
import {
  MessageAction,
  MessageActions,
  MessageResponse,
} from "../ai-elements/message";

import { Message, MessageContent, MessageFooter } from "../ui/message";

export interface MarkdownContentProps {
  completedAt?: number;
  text: string;
  loadImage?: (path: string) => Promise<Blob>;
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
  completedAt,
  loadImage,
  streaming = false,
  stopped = false,
  showActions = false,
  onClickFileRef,
  onQuote,
  onRegenerate,
  onResumeStopped,
}: MarkdownContentProps) {
  const normalizedMarkdown = useMemo(
    () => preserveFileProtocolLinks(text),
    [text],
  );

  const components = useMemo<Components>(
    () => ({
      img: (props) => <MessageImage {...props} loadImage={loadImage} />,
      a: ({ href, children, onClick, ...rest }) => {
        const rawHref = typeof href === "string" ? href : "";
        const DefaultAnchor = defaultComponents.a;
        if (onClickFileRef && rawHref.startsWith(FILE_SCHEME_PREFIX)) {
          const targetPath = rawHref.slice(FILE_SCHEME_PREFIX.length);
          return (
            <DefaultAnchor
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
    [onClickFileRef, loadImage],
  );

  return (
    <Message className="group/reply">
      <MessageContent className="gap-3 leading-relaxed">
        <div data-message-body="" className="min-w-0">
          <MessageResponse
            remarkPlugins={messageRemarkPlugins}
            components={components}
            isAnimating={streaming}
          >
            {normalizedMarkdown}
          </MessageResponse>
        </div>
        {stopped && <span role="status">已停止生成</span>}
        {showActions && (
          <MessageFooter className="gap-2 px-0 [@media(hover:hover)]:opacity-0 group-hover/reply:opacity-100 group-focus-within/reply:opacity-100">
            <TextActions
              text={text}
              onQuote={onQuote}
              onRegenerate={onRegenerate}
            />
            {completedAt != null && <ReplyTime completedAtMs={completedAt} />}
          </MessageFooter>
        )}
        {stopped && onResumeStopped && (
          <MessageActions>
            <MessageAction
              label="继续生成"
              tooltip="继续生成"
              onClick={onResumeStopped}
            >
              <RefreshCwIcon />
            </MessageAction>
          </MessageActions>
        )}
      </MessageContent>
    </Message>
  );
}

function ReplyTime({ completedAtMs }: { completedAtMs: number }) {
  const intlLocale = "zh-CN";
  const [now, setNow] = useState(Date.now);
  const elapsedMinutes = Math.max(
    0,
    Math.floor((now - completedAtMs) / 60_000),
  );

  useEffect(() => {
    if (elapsedMinutes >= 60) return;
    const delay = Math.max(
      1,
      completedAtMs + (elapsedMinutes + 1) * 60_000 - Date.now(),
    );
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [completedAtMs, elapsedMinutes]);

  const time = new Date(completedAtMs);
  const label =
    elapsedMinutes === 0
      ? "刚刚"
      : elapsedMinutes < 60
        ? `${elapsedMinutes} 分钟前`
        : time.toLocaleTimeString(intlLocale, {
            hour: "2-digit",
            minute: "2-digit",
          });
  return (
    <time dateTime={time.toISOString()} title={time.toLocaleString(intlLocale)}>
      {label}
    </time>
  );
}
