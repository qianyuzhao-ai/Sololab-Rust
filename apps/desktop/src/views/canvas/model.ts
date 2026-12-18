import type { TimelineEntry } from "../../stores/workbenchStore";

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Camera extends Point { zoom: number }
export interface Page extends Size { name: string; html: string }
export interface Frame extends Page, Point { id: string }

export const defaultPage: Page = { name: "", width: 390, height: 844, html: "" };
export const maxSize = 4096;
export const minSize = 100;
export const initialCamera: Camera = { x: 0, y: 0, zoom: 1 };

export function zoomAt(view: Camera, point: Point, scale: number): Camera {
  const zoom = Math.min(4, Math.max(0.02, scale));
  return {
    zoom,
    x: point.x - (point.x - view.x) * zoom / view.zoom,
    y: point.y - (point.y - view.y) * zoom / view.zoom,
  };
}

export function fit(frames: Frame[], size: Size): Camera {
  if (!frames.length || !size.width || !size.height) return initialCamera;
  const left = Math.min(...frames.map((f) => f.x));
  const top = Math.min(...frames.map((f) => f.y));
  const width = Math.max(...frames.map((f) => f.x + f.width)) - left;
  const height = Math.max(...frames.map((f) => f.y + f.height)) - top;
  const zoom = Math.max(0.02, Math.min(1, (size.width - 64) / width, (size.height - 132) / height));
  return {
    zoom,
    x: (size.width - width * zoom) / 2 - left * zoom,
    y: (size.height - height * zoom) / 2 - top * zoom - 10,
  };
}

export function appendPages(frames: Frame[], pages: Page[]): Frame[] {
  let x = frames.length ? Math.max(...frames.map((f) => f.x + f.width)) + 80 : 0;
  const next = [...frames];
  for (const page of pages) {
    next.push({
      ...page, id: crypto.randomUUID(), x, y: 0,
      name: page.name.trim() || `画板 ${next.length + 1}`,
    });
    x += page.width + 80;
  }
  return next;
}

export function readFrames(raw: string | null): Frame[] {
  if (raw === null) return [];
  const doc = JSON.parse(raw);
  if (doc?.version !== 1 || !Array.isArray(doc.frames) || !doc.frames.every((f: Frame) =>
    f && typeof f.id === "string" && typeof f.name === "string" && typeof f.html === "string" &&
    Number.isFinite(f.x) && Number.isFinite(f.y) &&
    [f.width, f.height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)
  ) || new Set(doc.frames.map((f: Frame) => f.id)).size !== doc.frames.length) {
    throw new Error("无法读取画布数据");
  }
  return doc.frames;
}

// Only accept completed blocks from the latest turn. Never execute a streamed fragment.
export function replyPages(entries: TimelineEntry[]): Page[] {
  const replies: string[] = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.kind === "user") break;
    if (entry.kind === "assistant") {
      if (entry.streaming || entry.stopped) return [];
      replies.unshift(entry.text);
    }
  }
  const pages: Page[] = [];
  for (const match of replies.join("\n").matchAll(/^[ \t]*(`{3,}|~{3,})html?[ \t]*\r?\n([\s\S]*?)^[ \t]*\1[ \t]*\r?$/gim)) {
    const html = match[2].trim();
    const title = html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1].trim();
    if (html) pages.push({ ...defaultPage, name: title || "", html });
  }
  return pages;
}

export function chatPrompt(frame?: Frame) {
  const format = "请直接回复完整的单文件 HTML，每个方案各用一个 html 代码块，包含 title、内嵌 CSS 和必要的原生 JS，不依赖外部资源，不写入项目文件。";
  if (!frame) return `我要在 SoloLab 画布上比较页面原型。${format}\n设计需求：`;
  const fence = "`".repeat(Math.max(3, (frame.html.match(/`+/g) ?? []).reduce((n, s) => Math.max(n, s.length + 1), 0)));
  return `请修改画板「${frame.name}」(${frame.width} × ${frame.height})。${format}\n${fence}html\n${frame.html}\n${fence}\n修改需求：`;
}

export function previewDocument(html: string, play: boolean) {
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    "style-src 'unsafe-inline'", "font-src data:", "img-src data: blob:",
    play ? "script-src 'unsafe-inline'" : "script-src 'none'",
  ].join("; ");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${html}`;
}
