import type { TimelineEntry } from "../../stores/workbenchStore";

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Camera extends Point { zoom: number }
export interface Page extends Size {
  name: string;
  html: string;
  // Missing on legacy boards and imports until the user chooses a preview mode.
  previewScripts?: boolean;
}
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
    (f.previewScripts === undefined || typeof f.previewScripts === "boolean") &&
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

export function chatPrompt(frame?: Frame, create = true) {
  const format = create ? "请用 SoloLab 画布工具 canvas_list 查看画板，调用 frame_create 并排创建新方案，保留原稿。工具不可用时，每个方案回复一个完整的 html 代码块。使用单文件 HTML，包含 title、内嵌 CSS 和必要的原生 JS。首屏尽量直接写成可编辑的 HTML 和 CSS，JS 用于交互。不依赖外部资源，不写入项目文件。" : "保留其余内容，不写入项目文件。";
  if (!frame) return `我要在 SoloLab 画布上比较页面原型。${format}\n设计需求：`;
  const fence = "`".repeat(Math.max(3, (frame.html.match(/`+/g) ?? []).reduce((n, s) => Math.max(n, s.length + 1), 0)));
  return `请修改画板「${frame.name}」(${frame.width} × ${frame.height})。${format}\n${fence}html\n${frame.html}\n${fence}\n修改需求：`;
}

export function needsPreviewChoice(frame: Frame) {
  return frame.previewScripts === undefined && /<script[\s/>]|\sonload\s*=/i.test(frame.html);
}

export function previewDocument(html: string, scripts: boolean) {
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    "style-src 'unsafe-inline'", "font-src data:", "img-src data: blob:",
    scripts ? "script-src 'unsafe-inline'" : "script-src 'none'",
  ].join("; ");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${html}`;
}

export function framePreview(frame: Frame, active: boolean, play: boolean) {
  const interactive = active && play;
  const scripts = active && (interactive || frame.previewScripts === true);
  return {
    sandbox: scripts ? "allow-scripts" : "",
    srcDoc: previewDocument(frame.html, scripts),
    inert: !interactive,
    tabIndex: interactive ? 0 : -1,
  };
}

export interface CanvasRequest {
  id: string;
  sessionId: string;
  workspaceId: string | null;
  deadline: number;
  name: string;
  args: unknown;
}

export interface CanvasElement {
  info: { id: number; tag: string; label: string; line: number; column: number; computed: Record<string, string> };
  edit: (styles: Record<string, unknown>) => string;
}

type ToolContext = {
  element?: CanvasElement;
  sessionId?: string;
  workspaceId: string | null;
  frames: Frame[];
  selected?: Frame;
  busy: boolean;
  commit: (frames: Frame[], selection: string) => void;
};

function object(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))) throw new Error("Invalid canvas arguments");
}

function identifier(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 128) throw new Error("Invalid or missing ID");
}

const pageKeys = ["name", "html", "width", "height"];
function pageFromArgs(args: unknown, base?: Frame): Page {
  object(args, base ? ["requestId", "frameId", "expectedRevision", ...pageKeys] : pageKeys);
  const { name, html, width, height } = { ...(base ?? defaultPage), ...args };
  if (typeof name !== "string" || !name.trim() || name.length > 120 ||
    typeof html !== "string" || html.length > 524288 || (!base && !("html" in args)) ||
    ![width, height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)) {
    throw new Error("Expected a named HTML page, at most 524288 characters, dimensions 100–4096");
  }
  return { name: name.trim(), html, width, height };
}

function summary({ id, name, x, y, width, height }: Frame) {
  return { id, name, x, y, width, height };
}

// A revision covers the entire visible canvas. Undo, redo and a remount also
// invalidate a pending update, even if the page happens to look identical.
export class CanvasTools {
  revision = crypto.randomUUID();
  private recent = new Map<string, { body: string; result: object }>();

  changed() {
    this.revision = crypto.randomUUID();
  }

  run(request: CanvasRequest, context: ToolContext): object {
    const { name, args, sessionId, workspaceId } = request;
    if (!sessionId || sessionId !== context.sessionId || workspaceId !== context.workspaceId) {
      throw new Error("Canvas access requires the active conversation in this workspace");
    }
    if (!Number.isFinite(request.deadline) || request.deadline < Date.now()) throw new Error("Canvas request expired");
    const { frames, selected } = context;
    if (name === "canvas_list") {
      object(args, []);
      return {
        revision: this.revision, selectedFrameId: selected?.id ?? null,
        selectedElement: context.element?.info ?? null, frames: frames.map(summary),
      };
    }
    if (name === "frame_read") {
      object(args, ["frameId"]);
      identifier(args.frameId);
      const frame = frames.find((item) => item.id === args.frameId);
      if (!frame) throw new Error("Frame not found");
      return { revision: this.revision, frame };
    }
    if (name === "frame_create") object(args, ["requestId", "pages"]);
    else if (name === "frame_update") object(args, ["requestId", "frameId", "expectedRevision", ...pageKeys]);
    else if (name === "element_update") object(args, ["requestId", "frameId", "expectedRevision", "elementId", "styles"]);
    else throw new Error("Unknown canvas tool");
    identifier(args.requestId);
    const key = JSON.stringify([sessionId, args.requestId]);
    const body = JSON.stringify([name, args]);
    const cached = this.recent.get(key);
    if (cached) {
      if (cached.body !== body) throw new Error("requestId reused with different arguments");
      return cached.result;
    }
    if (context.busy) throw new Error("Canvas is busy or cannot save. Finish editing or stop playback before retrying");
    let next: Frame[];
    let changed: Frame[];
    if (name === "frame_create") {
      if (!Array.isArray(args.pages) || !args.pages.length || args.pages.length > 8) throw new Error("Expected 1–8 pages");
      next = appendPages(frames, args.pages.map((page) => ({
        ...pageFromArgs(page), previewScripts: true,
      })));
      changed = next.slice(frames.length);
    } else {
      identifier(args.frameId);
      if (args.expectedRevision !== this.revision) throw new Error("Revision conflict. Read the frame again before editing");
      const frame = frames.find((item) => item.id === args.frameId);
      if (!frame) throw new Error("Frame not found");
      let updated: Frame;
      if (name === "element_update") {
        const element = context.element;
        if (!element || selected?.id !== frame.id || element.info.id !== args.elementId) {
          throw new Error("Selection changed. Inspect canvas_list again");
        }
        const styles = args.styles;
        if (!styles || typeof styles !== "object" || Array.isArray(styles) || !Object.keys(styles).length) {
          throw new Error("Expected a non-empty styles object");
        }
        updated = { ...frame, html: element.edit(styles as Record<string, unknown>) };
      } else {
        if (!pageKeys.some((key) => key in args)) throw new Error("Missing frame changes");
        updated = { ...frame, ...pageFromArgs(args, frame) };
      }
      next = frames.map((item) => item === frame ? updated : item);
      changed = [updated];
    }
    context.commit(next, changed[changed.length - 1].id);
    const result = { revision: this.revision, frames: changed.map(summary) };
    if (this.recent.size >= 16) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(key, { body, result });
    return result;
  }
}
