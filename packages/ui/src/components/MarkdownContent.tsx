import { useMemo, useEffect, useState } from "react";
import { RefreshCwIcon } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { MessageImage, messageRemarkPlugins } from "./message/MessageImage";
import { TextActions } from "./message/TextActions";
import { findChange, type StreamChange } from "./message/results";
import {
  MessageAction,
  MessageActions,
  MessageResponse,
} from "../ai-elements/message";

import { MessageRow, MessageBody, MessageFooter } from "../ui/message";

export interface MarkdownContentProps {
  completedAt?: number;
  text: string;
  loadImage?: (path: string) => Promise<Blob>;
  streaming?: boolean;
  stopped?: boolean;
  showActions?: boolean;
  changes?: StreamChange[];
  onJump?: (changeId: string) => void;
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
  changes,
  onJump,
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
        if (rawHref.startsWith(FILE_SCHEME_PREFIX)) {
          const targetRef = rawHref.slice(FILE_SCHEME_PREFIX.length);
          const change = findChange(changes ?? [], targetRef);
          const jumpPath = change?.filePath ?? targetRef;
          if (!onJump || !jumpPath) return <span title="在右侧 Git 面板查看文件变更">{children}</span>;
          return (
            <a
              {...rest}
              href="#"
              onClick={(event) => {
                event.preventDefault();
                onJump(jumpPath);
              }}
              className="cursor-pointer text-selected-content underline underline-offset-2"
            >
              {children}
            </a>
          );
        }
        return (
          <DefaultAnchor href={href} onClick={onClick} {...rest}>
            {children}
          </DefaultAnchor>
        );
      },
    }),
    [changes, onJump, loadImage],
  );

  return (
    <MessageRow>
      <MessageBody>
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
          <MessageFooter reveal>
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
      </MessageBody>
    </MessageRow>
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
