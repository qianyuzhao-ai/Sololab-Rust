import { useMemo } from "react";
import { FileCode2 } from "lucide-react";
import { defaultComponents, type Components } from "streamdown";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "../ai-elements/message";

export interface MarkdownContentProps {
  text: string;
  streaming?: boolean;
  onClickFileRef?: (filePath: string) => void;
}

const FILE_SCHEME_PREFIX = "streamdown://file/";

/**
 * Rewrites `file://...` links to `streamdown://file/...` before Streamdown's
 * rehype-sanitize pass (which allows the `streamdown:` scheme by default).
 */
function preserveFileProtocolLinks(markdown: string): string {
  return markdown.replace(
    /\]\(file:\/\/([^)]+)\)/g,
    (_m, rest: string) => `](${FILE_SCHEME_PREFIX}${rest})`,
  );
}

export function MarkdownContent({
  text,
  streaming = false,
  onClickFileRef,
}: MarkdownContentProps) {
  const normalizedMarkdown = useMemo(
    () => preserveFileProtocolLinks(text),
    [text],
  );

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children, node: _node, ...rest }) => {
        const rawHref = typeof href === "string" ? href : "";
        const labelText =
          typeof children === "string"
            ? children
            : Array.isArray(children)
              ? children
                  .map((c) => (typeof c === "string" ? c : ""))
                  .join("")
              : "";

        const isFileCitation =
          rawHref.startsWith(FILE_SCHEME_PREFIX) ||
          rawHref.startsWith("file://") ||
          rawHref.startsWith("/") ||
          /\.[a-z0-9]{1,6}(:\d+|#L\d+)?$/i.test(labelText);

        if (isFileCitation) {
          const targetPath =
            labelText ||
            rawHref
              .replace(FILE_SCHEME_PREFIX, "")
              .replace(/^file:\/\//, "");

          return (
            <button
              type="button"
              onClick={() => onClickFileRef?.(targetPath)}
              className="mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-[5px] border border-border bg-[var(--color-bg-code)] px-1.5 py-0.5 align-baseline font-mono text-xs text-[var(--color-text-code-accent)] transition-colors hover:border-[var(--color-border-strong)]"
            >
              <FileCode2 className="size-3 shrink-0" />
              <span>{children}</span>
            </button>
          );
        }

        const DefaultAnchor = defaultComponents.a;
        return (
          <DefaultAnchor href={href} {...rest}>
            {children}
          </DefaultAnchor>
        );
      },
    }),
    [onClickFileRef],
  );

  return (
    <Message from="assistant">
      <MessageContent>
        <MessageResponse
          animated={streaming ? { animation: "fadeIn", duration: 130 } : false}
          components={components}
          isAnimating={streaming}
          lineNumbers={false}
          linkSafety={{ enabled: false }}
          shikiTheme={["github-light", "github-dark"]}
        >
          {normalizedMarkdown}
        </MessageResponse>
      </MessageContent>
    </Message>
  );
}
