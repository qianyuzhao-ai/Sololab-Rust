import { useMemo } from "react";
import { RefreshCwIcon } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { TextActions } from "./message/TextActions";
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

  return (
    <Message from="assistant">
      <MessageContent data-message-body="">
        <MessageResponse components={components} isAnimating={streaming}>
          {normalizedMarkdown}
        </MessageResponse>
        {stopped && <span role="status">已停止生成</span>}
      </MessageContent>
      {showActions && (
        <TextActions
          text={text}
          onQuote={onQuote}
          onRegenerate={onRegenerate}
        />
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
    </Message>
  );
}
