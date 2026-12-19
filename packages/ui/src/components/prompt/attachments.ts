import type { PromptAttachment } from "@sololab/shared-types";

export const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_INLINE_TEXT_BYTES = 512 * 1024;

const INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const EXTENSION_IMAGE_MIMES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

const PREVIEW_IMAGE_EXTENSIONS = new Set([
  ...Object.keys(EXTENSION_IMAGE_MIMES),
  "avif",
]);

export interface OversizedAttachmentContext {
  file: File;
  isImage: boolean;
}

export interface ReadAttachmentOptions {
  resolveOversizedPath?: (
    ctx: OversizedAttachmentContext,
  ) => Promise<string | null | undefined>;
  createImagePreviewUrl?: (file: File) => string | undefined;
}

function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function resolveInlineImageMime(file: Pick<File, "name" | "type">): string | null {
  if (INLINE_IMAGE_MIMES.has(file.type)) return file.type;
  if (!file.type) {
    return EXTENSION_IMAGE_MIMES[fileExtension(file.name)] ?? null;
  }
  return null;
}

export function isPreviewableImageFile(file: Pick<File, "name" | "type">): boolean {
  if (INLINE_IMAGE_MIMES.has(file.type) || file.type === "image/avif") return true;
  return PREVIEW_IMAGE_EXTENSIONS.has(fileExtension(file.name));
}

export function isOversizedAttachment(file: Pick<File, "name" | "type" | "size">): boolean {
  const isInlineImage = resolveInlineImageMime(file) !== null;
  return file.size > (isInlineImage ? MAX_INLINE_IMAGE_BYTES : MAX_INLINE_TEXT_BYTES);
}

function formatAttachmentBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1).replace(/\.0$/, "") : Math.round(kb)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1).replace(/\.0$/, "")} MB`;
  }
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(2).replace(/\.?0+$/, "")} GB`;
}

export function formatPathReferenceText({
  name,
  path,
  size,
  isImage,
}: {
  name: string;
  path: string;
  size: number;
  isImage: boolean;
}): string {
  const formattedSize = formatAttachmentBytes(size);
  const sizeNote = formattedSize ? `大小 ${formattedSize}，` : "";
  if (isImage) {
    return `图片附件 ${name}（${sizeNote}超出 4 MB 内联限制，未直接附加图片数据；请按路径自行读取）：${path}`;
  }
  return `附件 ${name}（${sizeNote}超出 512 KB 内联限制，未直接附加内容；请按路径自行读取）：${path}`;
}

export function createPathReferenceAttachment({
  name,
  size,
  path,
  isImage,
  previewImageUrl,
}: {
  name: string;
  size: number;
  path: string;
  isImage: boolean;
  previewImageUrl?: string;
}): PromptAttachment {
  return {
    name,
    size,
    path,
    ...(previewImageUrl ? { previewImageUrl } : {}),
    content: {
      type: "text",
      text: formatPathReferenceText({ name, path, size, isImage }),
    },
  };
}

function defaultImagePreviewUrl(file: File): string | undefined {
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return URL.createObjectURL(file);
  }
  return undefined;
}

export async function readAttachment(
  file: File,
  options?: ReadAttachmentOptions,
): Promise<PromptAttachment> {
  const name = file.name;
  const inlineImageMime = resolveInlineImageMime(file);
  const previewableImage = inlineImageMime !== null || isPreviewableImageFile(file);

  if (inlineImageMime !== null) {
    if (file.size > MAX_INLINE_IMAGE_BYTES) {
      const resolvedPath = await options?.resolveOversizedPath?.({
        file,
        isImage: true,
      });
      if (!resolvedPath) {
        throw Error(name + " 超出 4 MB 限制");
      }
      const previewImageUrl = options?.createImagePreviewUrl
        ? options.createImagePreviewUrl(file)
        : defaultImagePreviewUrl(file);
      return createPathReferenceAttachment({
        name,
        size: file.size,
        path: resolvedPath,
        isImage: true,
        previewImageUrl,
      });
    }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(Error("读取图片失败"));
      reader.readAsDataURL(file);
    });
    return {
      name,
      size: file.size,
      content: { type: "image", data, mimeType: inlineImageMime },
    };
  }

  if (file.size > MAX_INLINE_TEXT_BYTES) {
    const resolvedPath = await options?.resolveOversizedPath?.({
      file,
      isImage: previewableImage,
    });
    if (!resolvedPath) {
      throw Error(
        file.size > MAX_INLINE_IMAGE_BYTES
          ? name + " 超出 4 MB 限制"
          : name + " 超出文本附件 512 KB 限制",
      );
    }
    const previewImageUrl = previewableImage
      ? options?.createImagePreviewUrl
        ? options.createImagePreviewUrl(file)
        : defaultImagePreviewUrl(file)
      : undefined;
    return createPathReferenceAttachment({
      name,
      size: file.size,
      path: resolvedPath,
      isImage: previewableImage,
      previewImageUrl,
    });
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw Error(name + " 不是可读取的 UTF-8 文件");
  }
  if (text.includes("\0") || !text.trim())
    throw Error(name + " 为空或不支持该格式");
  return {
    name,
    size: file.size,
    content: { type: "text", text: "附件 " + name + "\n" + text },
  };
}
