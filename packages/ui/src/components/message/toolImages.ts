import type { ToolCallSnapshot } from "@sololab/shared-types";

const imageFile = /\.(?:png|jpe?g|gif|webp|avif|icns)$/i;

export function resolveLocalImageLinkPath(href: string) {
  return resolveLocalLinkPath(href, imageFile);
}

export function resolveLocalVideoLinkPath(href: string) {
  return resolveLocalLinkPath(href, /\.(?:mp4|mov|m4v)$/i);
}

function resolveLocalLinkPath(href: string, extension: RegExp): string | undefined {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return undefined;
  const stripped = trimmed.replace(
    /^(?:streamdown:\/\/file\/|file:\/\/)(?:localhost)?(?=\/)/i,
    "",
  );
  if (/^(?:\/\/|[a-z][\w+.-]*:)/i.test(stripped)) return undefined;
  let cleaned: string;
  try {
    cleaned = decodeURIComponent(stripped.split(/[?#]/)[0]);
  } catch {
    return undefined;
  }
  if (!cleaned || !extension.test(cleaned) || cleaned.startsWith("//")) return undefined;
  return cleaned;
}

export function toolImages(tool: ToolCallSnapshot): string[] {
  if (tool.imageUrls?.length) return tool.imageUrls;
  if (tool.status !== "completed") return [];

  const titlePath = tool.title?.match(/^view[_ ]image\s*:?\s+(.+)$/i)?.[1];
  if (tool.kind !== "read" && !titlePath) return [];
  const paths = tool.locations
    .map(({ path }) => path)
    .filter((path) => imageFile.test(path));
  if (paths.length) return [...new Set(paths)];

  const input = tool.rawInput;
  if (input && typeof input === "object") {
    for (const key of [
      "path",
      "file_path",
      "filePath",
      "image_path",
      "imagePath",
    ]) {
      const value = (input as Record<string, unknown>)[key];
      if (typeof value === "string" && imageFile.test(value)) return [value];
    }
  }

  // Some ACP history entries only retain "View Image <absolute path>".
  const path = titlePath?.trim().replace(/^["'\x60]|["'\x60]$/g, "");
  return path && imageFile.test(path) ? [path] : [];
}
