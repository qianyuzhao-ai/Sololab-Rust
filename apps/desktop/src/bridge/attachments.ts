import { invoke } from "@tauri-apps/api/core";
import type { PromptAttachment } from "@sololab/shared-types";
import {
  isOversizedAttachment,
  readAttachment,
  type AttachmentSource,
} from "@sololab/ui";

interface PreparedDesktopAttachment {
  name: string;
  size: number;
  path: string;
  isImage: boolean;
  content: PromptAttachment["content"];
}

interface PickAttachmentsResponse {
  attachments: PreparedDesktopAttachment[];
  issues: string[];
}

function detectImageBlobMime(bytes: Uint8Array): string | undefined {
  const mimeByFirstByte: Record<number, string> = {
    0x89: "image/png",
    0xff: "image/jpeg",
    0x47: "image/gif",
    0x52: "image/webp",
    0x00: "image/avif",
  };
  return mimeByFirstByte[bytes[0]];
}

async function loadAttachmentImagePreviewUrl(
  path: string,
): Promise<string | undefined> {
  try {
    const buffer = await invoke<ArrayBuffer>("read_attachment_image", { path });
    const bytes = new Uint8Array(buffer);
    const blob = new Blob([bytes], { type: detectImageBlobMime(bytes) });
    return URL.createObjectURL(blob);
  } catch {
    return undefined;
  }
}

export async function pickDesktopAttachments(
  maxCount: number,
): Promise<{ attachments: PromptAttachment[]; issues?: string[] } | null> {
  const response = await invoke<PickAttachmentsResponse | null>(
    "pick_attachment_files",
    { maxCount },
  );
  if (!response) return null;

  const attachments = await Promise.all(
    response.attachments.map(async (item): Promise<PromptAttachment> => {
      const previewImageUrl =
        item.isImage && item.content.type !== "image"
          ? await loadAttachmentImagePreviewUrl(item.path)
          : undefined;
      return {
        name: item.name,
        size: item.size,
        path: item.path,
        ...(previewImageUrl ? { previewImageUrl } : {}),
        content: item.content,
      };
    }),
  );

  return { attachments, issues: response.issues };
}

async function stageOversizedFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  return invoke<string>("stage_oversized_attachment", buffer, {
    headers: {
      "x-attachment-name": encodeURIComponent(file.name || "attachment"),
    },
  });
}

export async function readDesktopAttachments(
  files: File[],
  source: AttachmentSource,
): Promise<PromiseSettledResult<PromptAttachment>[]> {
  let matchedPaths: (string | null)[] = files.map(() => null);
  const hasOversized = files.some((file) => isOversizedAttachment(file));
  if (hasOversized && (source === "drop" || source === "paste")) {
    try {
      matchedPaths = await invoke<(string | null)[]>(
        "resolve_pasteboard_file_paths",
        {
          source: source === "drop" ? "drag" : "clipboard",
          files: files.map((file) => ({ name: file.name, size: file.size })),
        },
      );
    } catch {
      matchedPaths = files.map(() => null);
    }
  }

  return Promise.allSettled(
    files.map((file, index) =>
      readAttachment(file, {
        resolveOversizedPath: async () => {
          const nativePath = matchedPaths[index];
          if (nativePath) return nativePath;
          return stageOversizedFile(file);
        },
      }),
    ),
  );
}
