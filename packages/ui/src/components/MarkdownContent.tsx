import { useMemo } from "react";
import { RefreshCwIcon } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { MessageImage, messageRemarkPlugins } from "./message/MessageImage";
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
    <Message from="assistant" className="group/reply">
      <MessageContent data-message-body="">
        <MessageResponse
          remarkPlugins={messageRemarkPlugins}
          components={components}
          isAnimating={streaming}
        >
          {normalizedMarkdown}
        </MessageResponse>
        {stopped && <span role="status">已停止生成</span>}
      </MessageContent>
      {showActions && (
        <TextActions
          className="pointer-events-none opacity-0 transition-opacity group-hover/reply:pointer-events-auto group-hover/reply:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 motion-reduce:transition-none"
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
