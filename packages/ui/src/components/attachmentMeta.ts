import type { PromptAttachment } from "@sololab/shared-types";

const CODE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "rs",
  "css",
  "scss",
  "less",
  "html",
  "htm",
  "json",
  "toml",
  "yaml",
  "yml",
  "py",
  "go",
  "swift",
  "sh",
  "zsh",
  "bash",
  "sql",
  "xml",
  "vue",
  "svelte",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "java",
  "kt",
  "rb",
  "php",
]);

export function fileExtensionLabel(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "FILE";
  const ext = base.slice(dot + 1).toUpperCase();
  return ext.length <= 6 ? ext : ext.slice(0, 6);
}

export function isCodeFilename(name: string): boolean {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return false;
  return CODE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

export function formatBytes(bytes: number): string {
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

export function estimateBase64Bytes(base64: string): number {
  const clean = base64.trim();
  if (!clean) return 0;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

export function estimateAttachmentBytes(
  attachment: PromptAttachment,
): number | undefined {
  if (typeof attachment.size === "number" && attachment.size >= 0) {
    return attachment.size;
  }
  if (attachment.content.type === "image") {
    return estimateBase64Bytes(attachment.content.data);
  }
  const prefix = `附件 ${attachment.name}\n`;
  const raw = attachment.content.text.startsWith(prefix)
    ? attachment.content.text.slice(prefix.length)
    : attachment.content.text;
  return new TextEncoder().encode(raw).byteLength;
}

export function formatFileAttachmentMeta(
  name: string,
  sizeBytes?: number,
): string {
  const ext = fileExtensionLabel(name);
  const size = sizeBytes != null ? formatBytes(sizeBytes) : "";
  return size ? `${ext} · ${size}` : ext;
}

export function formatImageLightboxMeta(
  dimensions?: { width: number; height: number } | null,
  sizeBytes?: number,
): string {
  const parts: string[] = [];
  if (dimensions && dimensions.width > 0 && dimensions.height > 0) {
    parts.push(`${dimensions.width} × ${dimensions.height}`);
  }
  if (sizeBytes != null) {
    const formatted = formatBytes(sizeBytes);
    if (formatted) parts.push(formatted);
  }
  return parts.join(" · ");
}
