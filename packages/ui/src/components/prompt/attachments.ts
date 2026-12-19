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

const MIME_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const GENERIC_PASTED_IMAGE_NAME =
  /^(?:image|blob|screenshot|pasted[-_ ]?image)(?:\.(?:png|jpe?g|webp|gif|avif|bmp|tiff?))?$/i;

export type AttachmentMergeSource = "paste" | "drop" | "picker";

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
  const inlineImageMime = resolveInlineImageMime(file);
  const previewableImage = inlineImageMime !== null || isPreviewableImageFile(file);
  const rawName = file.name.trim();
  const name =
    rawName ||
    (inlineImageMime
      ? `image.${MIME_IMAGE_EXTENSIONS[inlineImageMime] ?? "png"}`
      : "attachment");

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

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function resolveAttachmentImageExtension(attachment: PromptAttachment): string {
  const ext = fileExtension(attachment.name);
  if (ext && PREVIEW_IMAGE_EXTENSIONS.has(ext)) {
    return ext === "jpeg" ? "jpg" : ext;
  }
  if (attachment.content.type === "image") {
    return MIME_IMAGE_EXTENSIONS[attachment.content.mimeType] ?? "png";
  }
  return "png";
}

function isImageAttachment(attachment: PromptAttachment): boolean {
  if (attachment.content.type === "image") return true;
  if (attachment.previewImageUrl) return true;
  return PREVIEW_IMAGE_EXTENSIONS.has(fileExtension(attachment.name));
}

export function isGenericPastedImageName(name: string): boolean {
  const trimmed = name.trim();
  return !trimmed || GENERIC_PASTED_IMAGE_NAME.test(trimmed);
}

export function formatPastedImageName(
  ext = "png",
  now: Date = new Date(),
): string {
  const cleanExt = ext.replace(/^\.+/, "").toLowerCase() || "png";
  const hh = pad2(now.getHours());
  const mm = pad2(now.getMinutes());
  const ss = pad2(now.getSeconds());
  return `截图-${hh}-${mm}-${ss}.${cleanExt}`;
}

function splitFilename(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) {
    return { stem: name, ext: "" };
  }
  return { stem: name.slice(0, dot), ext: name.slice(dot) };
}

function nextUniqueAttachmentName(baseName: string, usedNames: Set<string>): string {
  if (!usedNames.has(baseName)) return baseName;
  const { stem, ext } = splitFilename(baseName);
  let index = 2;
  while (usedNames.has(`${stem}-${index}${ext}`)) {
    index += 1;
  }
  return `${stem}-${index}${ext}`;
}

function renameAttachment(
  attachment: PromptAttachment,
  nextName: string,
): PromptAttachment {
  if (attachment.name === nextName) return attachment;
  if (attachment.content.type === "text") {
    const oldName = attachment.name;
    let text = attachment.content.text;
    if (text.startsWith(`附件 ${oldName}\n`)) {
      text = `附件 ${nextName}\n${text.slice(`附件 ${oldName}\n`.length)}`;
    } else if (text.startsWith(`图片附件 ${oldName}（`)) {
      text = `图片附件 ${nextName}（${text.slice(`图片附件 ${oldName}（`.length)}`;
    } else if (text.startsWith(`附件 ${oldName}（`)) {
      text = `附件 ${nextName}（${text.slice(`附件 ${oldName}（`.length)}`;
    }
    return { ...attachment, name: nextName, content: { type: "text", text } };
  }
  return { ...attachment, name: nextName };
}

function isSameAttachmentContent(
  a: PromptAttachment,
  b: PromptAttachment,
): boolean {
  if (a.content.type !== b.content.type) return false;
  if (a.content.type === "image" && b.content.type === "image") {
    return (
      a.content.mimeType === b.content.mimeType &&
      a.content.data === b.content.data
    );
  }
  if (a.content.type === "text" && b.content.type === "text") {
    return a.content.text === b.content.text;
  }
  return false;
}

export function mergePromptAttachments(
  existing: PromptAttachment[],
  incoming: PromptAttachment[],
  options: {
    maxAttachments: number;
    source?: AttachmentMergeSource;
    initialIssues?: string[];
    now?: Date;
  },
): { files: PromptAttachment[]; issues: string[] } {
  const next = [...existing];
  const issues = [...(options.initialIssues ?? [])];
  const usedNames = new Set(next.map((f) => f.name));
  const source = options.source ?? "picker";
  const now = options.now ?? new Date();

  for (const attachment of incoming) {
    if (next.length >= options.maxAttachments) {
      issues.push(`每条消息最多 ${options.maxAttachments} 个附件`);
      break;
    }

    if (attachment.path && next.some((f) => f.path === attachment.path)) {
      issues.push("已添加附件 " + attachment.name);
      continue;
    }

    if (
      source !== "paste" &&
      !attachment.path &&
      next.some(
        (f) => f.name === attachment.name && isSameAttachmentContent(f, attachment),
      )
    ) {
      issues.push("已添加附件 " + attachment.name);
      continue;
    }

    const baseName =
      source === "paste" &&
      isImageAttachment(attachment) &&
      isGenericPastedImageName(attachment.name)
        ? formatPastedImageName(resolveAttachmentImageExtension(attachment), now)
        : attachment.name;

    const uniqueName = nextUniqueAttachmentName(baseName, usedNames);
    usedNames.add(uniqueName);
    next.push(renameAttachment(attachment, uniqueName));
  }

  return { files: next, issues };
}
