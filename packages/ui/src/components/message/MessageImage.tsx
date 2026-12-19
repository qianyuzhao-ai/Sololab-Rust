import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { Image as ImageIcon, ImageOff, ZoomIn } from "lucide-react";
import { defaultComponents, defaultRemarkPlugins } from "streamdown";
import type { ImageLightboxItem } from "../AttachmentCards";
import { Button } from "../../ui/button";
import { resolveLocalImageLinkPath } from "./toolImages";

export { resolveLocalImageLinkPath };

type ImageProps = ComponentProps<typeof defaultComponents.img> & {
  loadImage?: (path: string) => Promise<Blob>;
  onPreview?: (item: ImageLightboxItem) => void;
};

// Normalize Markdown image nodes before Streamdown sanitizes URLs. Keep the
// default sanitizer for links, raw HTML and unsupported data formats.
const inlinePrefix = "./__sololab_inline__/";
const raster =
  /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-zA-Z0-9+/]+=*$/i;

interface MarkdownNode {
  type: string;
  url?: string;
  children?: MarkdownNode[];
}

function normalizeImages(node: MarkdownNode) {
  if (node.type === "image" && node.url) {
    node.url = node.url.replace(
      /^(?:streamdown:\/\/file\/|file:\/\/)(?:localhost)?(?=\/)/i,
      "",
    );
    if (raster.test(node.url)) node.url = inlinePrefix + node.url;
  }
  node.children?.forEach(normalizeImages);
}

export const messageRemarkPlugins = [
  ...Object.values(defaultRemarkPlugins),
  () => normalizeImages,
];

function localPath(src: string) {
  if (/^(?:\/\/|[a-z][\w+.-]*:)/i.test(src)) return;
  try {
    return decodeURIComponent(src.split(/[?#]/)[0]);
  } catch {
    return;
  }
}

function displayImageLabel(label: string | undefined, path: string): string {
  const trimmed = label?.trim() ?? "";
  const basename = path.split("/").pop() || "图片";
  if (!trimmed || trimmed === path || trimmed === `file://${path}`) {
    return basename;
  }
  return trimmed;
}

// Changing the Markdown renderer type unmounts loaded images and briefly
// collapses history while their object URLs are recreated.
export function useMessageImageComponents(
  loadImage: ImageProps["loadImage"],
  onPreview?: ImageProps["onPreview"],
) {
  return useMemo(
    () => ({
      img: (props: ComponentProps<typeof defaultComponents.img>) => (
        <MessageImage {...props} loadImage={loadImage} onPreview={onPreview} />
      ),
    }),
    [loadImage, onPreview],
  );
}

function MessageImagePreviewCard({
  src,
  alt,
  caption,
  title,
  sizeBytes,
  onPreview,
  onError,
}: {
  src: string;
  alt: string;
  caption?: string;
  title?: string;
  sizeBytes?: number;
  onPreview: (item: ImageLightboxItem) => void;
  onError?: () => void;
}) {
  const name = caption || alt || "图片";
  return (
    <span className="group/img inline-flex w-44 shrink-0 flex-col align-top">
      <Button
        size="preview"
        variant="outline"
        type="button"
        title={title ?? name}
        aria-label={`放大预览 ${name}`}
        onClick={() => onPreview({ src, name, sizeBytes })}
      >
        <span className="relative flex h-28 w-full items-center justify-center overflow-hidden bg-surface-panel p-1">
          <img
            src={src}
            alt={alt}
            loading="lazy"
            onError={onError}
            className="size-full object-contain"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-overlay opacity-0 transition-opacity duration-toggle group-hover/img:opacity-100 group-focus-within/img:opacity-100"
          >
            <span className="grid size-7 place-items-center rounded-pill bg-overlay-strong text-on-overlay ring-1 ring-inset ring-on-overlay/25">
              <ZoomIn className="size-3.5" strokeWidth={2} />
            </span>
          </span>
        </span>
        {caption && (
          <span className="flex h-7 w-full items-center gap-1.5 border-t border-line-subtle bg-surface-raised px-2.5 text-left">
            <ImageIcon
              className="size-3 shrink-0 text-content-tertiary"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate text-caption font-medium text-content-primary">
              {caption}
            </span>
          </span>
        )}
      </Button>
    </span>
  );
}

function MessageImagePlaceholderCard({
  label,
  title,
  error,
}: {
  label: string;
  title: string;
  error?: string;
}) {
  return (
    <span
      role={error ? undefined : "status"}
      aria-label={error ? undefined : `正在加载图片 ${label}`}
      title={error ? `${error} · ${title}` : title}
      className="inline-flex w-44 shrink-0 flex-col overflow-hidden rounded-card border border-line bg-surface-raised align-top"
    >
      <span
        className={
          error
            ? "flex h-28 w-full flex-col items-center justify-center gap-1.5 bg-surface-panel px-2 text-center text-content-tertiary"
            : "h-28 w-full motion-safe:animate-pulse bg-surface-panel"
        }
      >
        {error && (
          <>
            <ImageOff className="size-4" aria-hidden="true" />
            <span className="max-w-full truncate text-meta">{error}</span>
          </>
        )}
      </span>
      <span className="flex h-7 w-full items-center gap-1.5 border-t border-line-subtle bg-surface-raised px-2.5 text-left">
        <ImageIcon
          className="size-3 shrink-0 text-content-tertiary"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-caption font-medium text-content-secondary">
          {label}
        </span>
      </span>
    </span>
  );
}

export function LocalImageLinkCard({
  path,
  label,
  loadImage,
  onPreview,
}: {
  path: string;
  label?: string;
  loadImage: (path: string) => Promise<Blob>;
  onPreview: (item: ImageLightboxItem) => void;
}) {
  const result = useLocalMedia(path, loadImage);
  const [failed, setFailed] = useState<string>();
  const name = displayImageLabel(label, path);

  if (result?.path !== path) {
    return <MessageImagePlaceholderCard label={name} title={path} />;
  }
  if (!result.url || result.url === failed) {
    return (
      <MessageImagePlaceholderCard
        label={name}
        title={path}
        error={result.error || "无法加载图片"}
      />
    );
  }
  return (
    <MessageImagePreviewCard
      src={result.url}
      alt={name}
      caption={name}
      title={path}
      sizeBytes={result.sizeBytes}
      onPreview={onPreview}
      onError={() => setFailed(result.url)}
    />
  );
}

function MessageImage({ loadImage, onPreview, ...props }: ImageProps) {
  const src = typeof props.src === "string" ? props.src : "";
  const inline = src.startsWith(inlinePrefix)
    ? src.slice(inlinePrefix.length)
    : "";
  const path = loadImage && !inline ? localPath(src) : undefined;
  const result = useLocalMedia(path, loadImage);
  const [failed, setFailed] = useState<string>();
  const Image = defaultComponents.img;
  const alt = typeof props.alt === "string" ? props.alt : "";

  if (raster.test(inline)) {
    if (onPreview) {
      return (
        <MessageImagePreviewCard
          src={inline}
          alt={alt}
          caption={alt || undefined}
          onPreview={onPreview}
        />
      );
    }
    return <Image {...props} src={inline} />;
  }
  if (!path) {
    if (onPreview && src) {
      return (
        <MessageImagePreviewCard
          src={src}
          alt={alt}
          caption={alt || undefined}
          onPreview={onPreview}
        />
      );
    }
    return <Image {...props} />;
  }
  const name = displayImageLabel(alt, path);
  if (result?.path !== path) {
    return <MessageImagePlaceholderCard label={name} title={path} />;
  }
  if (!result.url || result.url === failed) {
    return (
      <MessageImagePlaceholderCard
        label={name}
        title={path}
        error={result.error || "无法加载图片"}
      />
    );
  }
  if (onPreview) {
    return (
      <MessageImagePreviewCard
        src={result.url}
        alt={alt || name}
        caption={name}
        title={path}
        sizeBytes={result.sizeBytes}
        onPreview={onPreview}
        onError={() => setFailed(result.url)}
      />
    );
  }
  return <Image {...props} src={result.url} />;
}

export function resolveLocalImagePath(src: string): string | undefined {
  if (src.startsWith("data:image/")) return undefined;
  return src.startsWith("file:///") ? localPath(src.slice(7)) : src;
}

export function useLocalMedia(
  path: string | undefined,
  loadMedia: ((path: string) => Promise<Blob>) | undefined,
) {
  const [result, setResult] = useState<{
    path: string;
    url?: string;
    sizeBytes?: number;
    error?: string;
  }>();
  useEffect(() => {
    if (!path || !loadMedia) return;
    let disposed = false;
    let url: string | undefined;
    loadMedia(path)
      .then((blob) => {
        if (disposed) return;
        url = URL.createObjectURL(blob);
        setResult({ path, url, sizeBytes: blob.size });
      })
      .catch((error) => {
        if (!disposed)
          setResult({
            path,
            error: typeof error === "string" ? error : undefined,
          });
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, loadMedia]);

  return result?.path === path ? result : undefined;
}

export function ImagePreview({
  src,
  alt,
  loadImage,
}: {
  src: string;
  alt: string;
  loadImage?: ImageProps["loadImage"];
}) {
  const inline = src.startsWith("data:image/");
  const path = inline
    ? undefined
    : src.startsWith("file:///")
      ? localPath(src.slice(7))
      : src;
  const result = useLocalMedia(path, loadImage);
  const url = inline ? src : result?.url;
  const [failed, setFailed] = useState<string>();
  if (!inline && path && loadImage && !result)
    return <span role="status">正在加载图片…</span>;
  if (!url || url === failed)
    return (
      <span className="text-caption text-content-secondary">
        {result?.error || "无法加载图片"} · {alt}
      </span>
    );
  return (
    <img
      src={url}
      alt={alt}
      title={alt}
      loading="lazy"
      onError={() => setFailed(url)}
      className="block max-h-80 max-w-full rounded-card object-contain"
    />
  );
}
