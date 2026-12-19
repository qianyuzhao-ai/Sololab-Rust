import {
  Children,
  isValidElement,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { RefreshCwIcon } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import { ImageLightbox, type ImageLightboxItem } from "./AttachmentCards";
import {
  LocalImageLinkCard,
  messageRemarkPlugins,
  resolveLocalImageLinkPath,
  useMessageImageComponents,
} from "./message/MessageImage";
import { resolveLocalVideoLinkPath } from "./message/toolImages";
import { LocalVideoCard } from "./message/LocalVideoCard";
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
  loadVideo?: (path: string) => Promise<Blob>;
  loadImage?: (path: string) => Promise<Blob>;
  streaming?: boolean;
  stopped?: boolean;
  showActions?: boolean;
  changes?: StreamChange[];
  onOpenUrl?: (url: string) => void;
  onJump?: (changeId: string) => void;
  onQuote?: (text: string) => void;
  onRegenerate?: () => void;
  onResumeStopped?: () => void;
}

function isWebAddress(value: string) {
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

interface MarkdownNode {
  type: string;
  value?: string;
  url?: string;
  children?: MarkdownNode[];
}

// Wrap standalone inline URLs without modifying fenced examples or nested links.
function linkInlineAddresses(node: MarkdownNode) {
  if (node.type === "link" || node.type === "linkReference") return;
  node.children?.forEach((child, index, children) => {
    if (child.type === "inlineCode" && child.value && isWebAddress(child.value)) {
      children[index] = { type: "link", url: child.value, children: [child] };
    } else {
      linkInlineAddresses(child);
    }
  });
}

const browserPlugins = [...messageRemarkPlugins, () => linkInlineAddresses];

const FILE_SCHEME_PREFIX = "streamdown://file/";
const GALLERY_SEPARATOR_RE = /^[\s·•・,|/、，;；-]+$/;

function preserveFileProtocolLinks(markdown: string): string {
  if (!markdown.includes("file://")) return markdown;
  return markdown.replace(
    /\]\(file:\/\/([^)]+)\)/g,
    (_m, rest: string) => `](${FILE_SCHEME_PREFIX}${rest})`,
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function collectImageGalleryItems(
  children: ReactNode,
  hasLoadImage: boolean,
): ReactNode[] | null {
  const items = Children.toArray(children);
  const visual: ReactNode[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      if (GALLERY_SEPARATOR_RE.test(item)) continue;
      return null;
    }
    if (isValidElement<{ href?: unknown; src?: unknown }>(item)) {
      if (typeof item.props.src === "string") {
        visual.push(item);
        continue;
      }
      if (
        hasLoadImage &&
        typeof item.props.href === "string" &&
        resolveLocalImageLinkPath(item.props.href)
      ) {
        visual.push(item);
        continue;
      }
    }
    return null;
  }
  return visual.length > 0 ? visual : null;
}

export const MarkdownContent = memo(function MarkdownContent({
  text,
  completedAt,
  loadImage,
  loadVideo,
  streaming = false,
  stopped = false,
  showActions = false,
  changes,
  onOpenUrl,
  onJump,
  onQuote,
  onRegenerate,
  onResumeStopped,
}: MarkdownContentProps) {
  const normalizedMarkdown = useMemo(
    () => preserveFileProtocolLinks(text),
    [text],
  );
  const [lightbox, setLightbox] = useState<ImageLightboxItem | null>(null);

  const changesRef = useRef(changes);
  changesRef.current = changes;

  const imageComponents = useMessageImageComponents(loadImage, setLightbox);
  const components = useMemo<Components>(
    () => ({
      ...imageComponents,
      p: ({ children, ...rest }) => {
        const gallery = collectImageGalleryItems(children, Boolean(loadImage));
        if (gallery) {
          return (
            <div className="my-2 flex flex-wrap items-start gap-2.5">
              {gallery}
            </div>
          );
        }
        const DefaultParagraph = defaultComponents.p;
        if (DefaultParagraph) {
          return <DefaultParagraph {...rest}>{children}</DefaultParagraph>;
        }
        return <p {...rest}>{children}</p>;
      },
      a: ({ href, children, onClick, ...rest }) => {
        const rawHref = typeof href === "string" ? href : "";
        const DefaultAnchor = defaultComponents.a;
        const video = loadVideo && resolveLocalVideoLinkPath(rawHref);
        if (video && loadVideo) {
          return <LocalVideoCard key={video} path={video} loadVideo={loadVideo} />;
        }
        const localImage = loadImage ? resolveLocalImageLinkPath(rawHref) : undefined;
        if (localImage && loadImage) {
          return (
            <LocalImageLinkCard
              path={localImage}
              label={extractText(children)}
              loadImage={loadImage}
              onPreview={setLightbox}
            />
          );
        }
        if (onOpenUrl && isWebAddress(rawHref)) {
          return (
            <a href={rawHref} className="break-all text-selected-content underline decoration-content-tertiary underline-offset-2 transition-colors hover:decoration-selected-content"
              title="在内置浏览器打开" onClick={(event) => {
                event.preventDefault();
                onOpenUrl(rawHref);
              }}>{children}</a>
          );
        }
        if (rawHref.startsWith(FILE_SCHEME_PREFIX)) {
          const targetRef = rawHref.slice(FILE_SCHEME_PREFIX.length);
          if (!onJump || !targetRef) return <span title="在右侧 Git 面板查看文件变更">{children}</span>;
          return (
            <a
              {...rest}
              href="#"
              onClick={(event) => {
                event.preventDefault();
                const change = findChange(changesRef.current ?? [], targetRef);
                onJump(change?.filePath ?? targetRef);
              }}
              className="cursor-pointer text-selected-content underline decoration-content-tertiary underline-offset-2 transition-colors hover:decoration-selected-content"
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
    [onJump, imageComponents, loadImage, loadVideo, onOpenUrl],
  );

  return (
    <MessageRow>
      <MessageBody>
        <div data-message-body="" className="min-w-0">
          <MessageResponse
            mode={streaming ? "streaming" : "static"}
            parseIncompleteMarkdown={streaming}
            remarkPlugins={onOpenUrl ? browserPlugins : messageRemarkPlugins}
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
        <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
      </MessageBody>
    </MessageRow>
  );
});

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
