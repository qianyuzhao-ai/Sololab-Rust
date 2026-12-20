import type { NoteLinkMeta } from "@sololab/shared-types";

export type LinkChipKind = "linear" | "figma" | "github" | "notion" | "docs" | "web";

export interface ParsedLinkChip {
  url: string;
  title: string;
  badge: string;
  kind: LinkChipKind;
}

const metaCache = new Map<string, NoteLinkMeta>();

export function getCachedLinkMeta(url: string): NoteLinkMeta | undefined {
  return metaCache.get(url);
}

export function cacheLinkMeta(meta: NoteLinkMeta) {
  if (metaCache.size > 200) {
    const oldest = metaCache.keys().next().value;
    if (oldest) metaCache.delete(oldest);
  }
  metaCache.set(meta.url, meta);
}

/** Returns a normalized http(s) URL if the pasted text is a single standalone URL. */
export function isSingleHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function humanizeSlug(slug: string): string {
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // Keep original slug when malformed.
  }
  const cleaned = slug.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return /^[a-z]/.test(cleaned) ? cleaned[0].toUpperCase() + cleaned.slice(1) : cleaned;
}

export function parseSmartUrl(rawUrl: string): ParsedLinkChip {
  const normalized = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { url: normalized, title: normalized, badge: "", kind: "web" };
  }

  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);

  // Linear: https://linear.app/<org>/issue/ENG-482/slash-menu-inline-preview
  if (host === "linear.app") {
    const issueIdx = segments.indexOf("issue");
    const issueId = issueIdx >= 0 ? segments[issueIdx + 1] : undefined;
    const slug = issueIdx >= 0 ? segments[issueIdx + 2] : undefined;
    if (issueId && /^[A-Z][A-Z0-9]+-\d+$/i.test(issueId)) {
      const title = slug ? humanizeSlug(slug) : issueId.toUpperCase();
      return { url: parsed.toString(), title, badge: issueId.toUpperCase(), kind: "linear" };
    }
    return { url: parsed.toString(), title: segments.at(-1) ? humanizeSlug(segments.at(-1)!) : "Linear", badge: "Linear", kind: "linear" };
  }

  // Figma: https://www.figma.com/design/<key>/<Name>?node-id=...
  if (host === "figma.com" || host.endsWith(".figma.com")) {
    const fileType = segments[0];
    const nameSegment = ["design", "file", "board", "slides", "proto", "deck"].includes(fileType)
      ? segments[2]
      : segments.at(-1);
    const title = nameSegment ? humanizeSlug(nameSegment) : "Figma 文件";
    return { url: parsed.toString(), title, badge: "Figma", kind: "figma" };
  }

  // GitHub: https://github.com/<owner>/<repo>/(pull|issues)/<num>
  if (host === "github.com") {
    const [owner, repo, section, id] = segments;
    if (owner && repo && (section === "pull" || section === "issues") && id && /^\d+$/.test(id)) {
      return { url: parsed.toString(), title: `${owner}/${repo}`, badge: `#${id}`, kind: "github" };
    }
    if (owner && repo) {
      return { url: parsed.toString(), title: `${owner}/${repo}`, badge: "GitHub", kind: "github" };
    }
    return { url: parsed.toString(), title: owner || "GitHub", badge: "GitHub", kind: "github" };
  }

  // Notion
  if (host === "notion.so" || host.endsWith(".notion.site")) {
    const last = segments.at(-1)?.replace(/-[0-9a-f]{32}$/i, "") ?? "";
    return { url: parsed.toString(), title: last ? humanizeSlug(last) : "Notion", badge: "Notion", kind: "notion" };
  }

  // Docs / MDN / Google Docs
  if (host === "docs.google.com" || host === "developer.mozilla.org" || host.startsWith("docs.")) {
    const last = segments.at(-1);
    const title = last ? humanizeSlug(last) : host;
    return { url: parsed.toString(), title, badge: host, kind: "docs" };
  }

  // Generic web link
  const last = segments.at(-1);
  const title = last && last.length > 1 && !/^\d+$/.test(last)
    ? humanizeSlug(last.replace(/\.(html?|php|aspx?)$/i, ""))
    : host;
  return { url: parsed.toString(), title: title || host, badge: title === host ? "" : host, kind: "web" };
}

function stripRedundantSiteSuffix(title: string, suffixCandidates: string[]): string {
  let result = title.trim();
  for (const candidate of suffixCandidates) {
    const clean = candidate.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = result.replace(new RegExp(`\\s*[\\-|·—–|:]\\s*${escaped}$`, "i"), "").trim();
    if (stripped.length >= 2) result = stripped;
  }
  return result;
}

export function mergeRemoteLinkMeta(local: ParsedLinkChip, remote: NoteLinkMeta): ParsedLinkChip {
  const remoteTitle = remote.title?.trim();
  const remoteSite = remote.siteName?.trim();
  if (!remoteTitle) {
    return remoteSite && !local.badge ? { ...local, badge: remoteSite } : local;
  }

  let badge = local.badge || remoteSite || "";
  if (local.kind === "linear" || local.kind === "figma" || (local.kind === "github" && local.badge.startsWith("#"))) {
    badge = local.badge;
  }

  const title = stripRedundantSiteSuffix(remoteTitle, [
    badge,
    remoteSite ?? "",
    local.kind === "figma" ? "Figma" : "",
    local.kind === "linear" ? "Linear" : "",
    local.kind === "github" ? "GitHub" : "",
  ]);

  return {
    ...local,
    title: title || local.title,
    badge,
  };
}
