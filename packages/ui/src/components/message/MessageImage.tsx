import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { defaultComponents, defaultRemarkPlugins } from "streamdown";

type ImageProps = ComponentProps<typeof defaultComponents.img> & {
  loadImage?: (path: string) => Promise<Blob>;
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
      /^(?:streamdown:\/\/file\/|file:\/\/)(?=\/)/i,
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

// Changing the Markdown renderer type unmounts loaded images and briefly
// collapses history while their object URLs are recreated.
export function useMessageImageComponents(loadImage: ImageProps["loadImage"]) {
  return useMemo(
    () => ({
      img: (props: ComponentProps<typeof defaultComponents.img>) => (
        <MessageImage {...props} loadImage={loadImage} />
      ),
    }),
    [loadImage],
  );
}

function MessageImage({ loadImage, ...props }: ImageProps) {
  const src = typeof props.src === "string" ? props.src : "";
  const inline = src.startsWith(inlinePrefix)
    ? src.slice(inlinePrefix.length)
    : "";
  const path = loadImage && !inline ? localPath(src) : undefined;
  const result = useLocalImage(path, loadImage);
  const Image = defaultComponents.img;
  if (raster.test(inline)) return <Image {...props} src={inline} />;
  if (!path) return <Image {...props} />;
  if (result?.path !== path) return <span role="status">正在加载图片…</span>;
  if (!result.url)
    return (
      <span className="text-content-secondary text-body" title={path}>
        {result.error || "无法加载图片"} · {props.alt || path.split("/").pop()}
      </span>
    );
  return <Image {...props} src={result.url} />;
}

export function resolveLocalImagePath(src: string): string | undefined {
  if (src.startsWith("data:image/")) return undefined;
  return src.startsWith("file:///") ? localPath(src.slice(7)) : src;
}

export function useLocalImage(
  path: string | undefined,
  loadImage: ImageProps["loadImage"],
) {
  const [result, setResult] = useState<{
    path: string;
    url?: string;
    error?: string;
  }>();
  useEffect(() => {
    if (!path || !loadImage) return;
    let disposed = false;
    let url: string | undefined;
    loadImage(path)
      .then((blob) => {
        if (disposed) return;
        url = URL.createObjectURL(blob);
        setResult({ path, url });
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
  }, [path, loadImage]);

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
  const result = useLocalImage(path, loadImage);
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
