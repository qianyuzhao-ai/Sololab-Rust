import type { Drawing } from "./drawing";

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export type Bounds = Point & Size;
export type Corner = "nw" | "ne" | "sw" | "se";
export interface Camera extends Point { zoom: number }
export interface Connection {
  trigger: "click" | "submit" | "hash";
  selector: string;
  target: string;
  transition: "instant" | "fade" | "slide";
}

function validLinks(links: unknown): links is Connection[] {
  return Array.isArray(links) && links.length <= 48 && links.every((link) =>
    link && Object.keys(link).every((key) => ["trigger", "selector", "target", "transition"].includes(key)) &&
    ["click", "submit", "hash"].includes(link.trigger) && (link.trigger !== "hash" || validRoute(link.selector)) &&
    typeof link.selector === "string" && link.selector.trim() && link.selector.length <= 256 &&
    typeof link.target === "string" && link.target && link.target.length <= 128 &&
    ["instant", "fade", "slide"].includes(link.transition));
}

function validRoute(route: unknown): route is string {
  return typeof route === "string" && (!route || /^#[^\s<>]{1,200}$/.test(route));
}

export interface Page extends Size {
  links?: Connection[];
  shareId?: string;
  route?: string;
  name: string;
  html: string;
  // Missing on legacy boards and imports until the user chooses a preview mode.
  previewScripts?: boolean;
}
export interface Frame extends Page, Point { id: string }

export const defaultPage: Page = { name: "", width: 390, height: 844, html: "" };
export const maxSize = 4096;
export const minSize = 100;
export const maxSource = 524288;
export const initialCamera: Camera = { x: 0, y: 0, zoom: 1 };

export function zoomAt(view: Camera, point: Point, scale: number): Camera {
  const zoom = Math.min(4, Math.max(0.02, scale));
  return {
    zoom,
    x: point.x - (point.x - view.x) * zoom / view.zoom,
    y: point.y - (point.y - view.y) * zoom / view.zoom,
  };
}

// Resize the viewport, keeping the opposite corner at its world position.
// HTML uses integer CSS pixels even when the canvas is zoomed out.
export function resizeFrame(frame: Frame, corner: Corner, delta: Point, proportional: boolean): Frame {
  const left = corner.endsWith("w"), top = corner.startsWith("n");
  let w = frame.width + delta.x * (left ? -1 : 1);
  let h = frame.height + delta.y * (top ? -1 : 1);
  if (proportional) {
    const lower = minSize / Math.min(frame.width, frame.height);
    const upper = maxSize / Math.max(frame.width, frame.height);
    const scale = Math.min(upper, Math.max(lower, w / frame.width, h / frame.height));
    w = frame.width * scale;
    h = frame.height * scale;
  }
  const clamp = (n: number) => Math.max(minSize, Math.min(maxSize, Math.round(n)));
  const width = clamp(w), height = clamp(h);
  if (width === frame.width && height === frame.height) return frame;
  return {
    ...frame, width, height,
    x: left ? frame.x + frame.width - width : frame.x,
    y: top ? frame.y + frame.height - height : frame.y,
  };
}

export function fit(items: Bounds[], size: Size): Camera {
  if (!items.length || !size.width || !size.height) return initialCamera;
  const left = Math.min(...items.map((f) => f.x));
  const top = Math.min(...items.map((f) => f.y));
  const width = Math.max(1, Math.max(...items.map((f) => f.x + f.width)) - left);
  const height = Math.max(1, Math.max(...items.map((f) => f.y + f.height)) - top);
  const zoom = Math.max(0.02, Math.min(1, (size.width - 64) / width, (size.height - 132) / height));
  return {
    zoom,
    x: (size.width - width * zoom) / 2 - left * zoom,
    y: (size.height - height * zoom) / 2 - top * zoom - 10,
  };
}

export function appendPages(frames: Frame[], pages: Page[], drawings: Bounds[] = []): Frame[] {
  const items = [...frames, ...drawings];
  let x = items.length ? Math.max(...items.map((f) => f.x + f.width)) + 80 : 0;
  const y = frames[0]?.y ?? (drawings.length ? Math.min(...drawings.map((d) => d.y)) : 0);
  const next = [...frames];
  for (const page of pages) {
    next.push({
      ...page, id: crypto.randomUUID(), x, y,
      name: page.name.trim() || `画板 ${next.length + 1}`,
    });
    x += page.width + 80;
  }
  return next;
}

function shareState(frames: Frame[], source: Frame, state: Page, drawings?: Bounds[]) {
  const shareId = source.shareId ?? crypto.randomUUID();
  const linked = frames.map((f) => f.id === source.id ? { ...source, shareId } : f);
  return appendPages(linked, [{ ...state, shareId }], drawings);
}

export function writeFrames(frames: Frame[]) {
  return JSON.stringify({ version: 1, frames });
}

export function readFrames(raw: string | null): Frame[] {
  if (raw === null) return [];
  return frameRecords(JSON.parse(raw));
}

export function frameRecords(doc: { version: number; frames: Frame[] }): Frame[] {
  const frames = doc?.frames;
  if (doc?.version !== 1 || !Array.isArray(frames) || !frames.every((f) =>
    f && typeof f.id === "string" && typeof f.name === "string" && typeof f.html === "string" &&
    (f.route === undefined || validRoute(f.route)) && (f.links === undefined || validLinks(f.links)) &&
    (f.shareId === undefined || typeof f.shareId === "string") &&
    (f.previewScripts === undefined || typeof f.previewScripts === "boolean") &&
    Number.isFinite(f.x) && Number.isFinite(f.y) &&
    [f.width, f.height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)
  ) || new Set(frames.map((f) => f.id)).size !== frames.length) {
    throw new Error("无法读取画布数据");
  }
  // Old mixed documents can contain opaque component records. Keep them
  // out of the renderer, selection, prompts and MCP responses.
  return frames.filter((frame) => !Object.hasOwn(frame, "react"));
}

export function chatPrompt(frame?: Frame, drawings: Drawing[] = []) {
  const format = "请用 SoloLab 画布工具 canvas_list 查看画板，调用 frame_create 并排创建新方案，保留原稿。使用单文件 HTML，包含 title、内嵌 CSS 和必要的原生 JS。首屏尽量直接写成可编辑的 HTML 和 CSS，JS 用于交互。不依赖外部资源，不写入项目文件。";
  if (drawings.length) {
    // Only an explicit draft insertion shares sketch contents with the chat.
    const sketch = drawings.map((item) => {
      const { kind, x, y, width, height, color, size } = item;
      const geometry = { kind, x, y, width, height, color, size };
      if (item.kind === "text") return { ...geometry, text: item.text };
      if ("filled" in item) return { ...geometry, filled: item.filled, text: item.text };
      const points = item.points.length <= 64 ? item.points
        : Array.from({ length: 64 }, (_, i) => item.points[Math.round(i * (item.points.length - 1) / 63)]);
      return { ...geometry, points };
    });
    const json = JSON.stringify(sketch, (_, value) => typeof value === "number" ? Math.round(value * 10) / 10 : value);
    return `请根据我在画布上选中的草图制作可交互的 HTML 原型。${format}\n草图数据（x、y 为左上角，points 相对此位置，长笔迹已采样）：\n${json}\n补充需求：`;
  }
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

// Resolve entrance animations to their end state so initially transparent
// elements remain visible in the overview. This style never enters saved HTML.
const stillStyle = `<style>
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    animation-fill-mode: forwards !important;
    animation-play-state: paused !important;
    transition: none !important;
    scroll-behavior: auto !important;
    caret-color: transparent !important;
  }
</style>`;

export function framePreview(frame: Frame, active: boolean, play: boolean, style = "", runtime = "") {
  const interactive = active && play;
  const scripts = active && (interactive || frame.previewScripts === true);
  const head = (interactive ? "" : stillStyle) + (style ? `<style>${style}</style>` : "") + (scripts ? runtime : "");
  return {
    sandbox: scripts ? "allow-scripts" : "",
    srcDoc: previewDocument(head + frame.html, scripts),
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

type ToolContext = {
  board?: { id: string; name: string; tokens: Record<string, string> };
  sessionId?: string;
  workspaceId: string | null;
  frames: Frame[];
  drawings?: Bounds[];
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
const updateKeys = ["requestId", "frameId", "expectedRevision", ...pageKeys, "duplicate", "state", "route", "links"];
function pageFromArgs(args: unknown, base?: Frame): Page {
  object(args, base ? updateKeys : pageKeys);
  const { name, html, width, height } = { ...(base ?? defaultPage), ...args };
  if (typeof name !== "string" || !name.trim() || name.length > 120 ||
    typeof html !== "string" || html.length > maxSource || (!base && !("html" in args)) ||
    ![width, height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)) {
    throw new Error("Expected a named HTML page, at most 524288 characters, dimensions 100–4096");
  }
  return { name: name.trim(), html, width, height };
}

function summary({ id, name, x, y, width, height, route, links, shareId }: Frame) {
  return {
    id, name, x, y, width, height, ...(links && { links }), ...(route && { route }), ...(shareId && { shareId }),
  };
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
        revision: this.revision, canvas: context.board, selectedFrameId: selected?.id ?? null,
        frames: frames.map(summary),
      };
    }
    if (name === "frame_read") {
      object(args, ["frameId"]);
      identifier(args.frameId);
      const frame = frames.find((item) => item.id === args.frameId);
      if (!frame) throw new Error("Frame not found");
      return { revision: this.revision, frame };
    }
    if (name === "frame_create") object(args, ["requestId", "pages", "expectedRevision"]);
    else if (name === "frame_update") object(args, updateKeys);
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
      if ("expectedRevision" in args && args.expectedRevision !== this.revision) {
        throw new Error("Revision conflict. Check the active canvas before creating frames");
      }
      if (!Array.isArray(args.pages) || !args.pages.length || args.pages.length > 8) throw new Error("Expected 1–8 pages");
      next = appendPages(frames, args.pages.map((page) => ({
        ...pageFromArgs(page), previewScripts: true,
      })), context.drawings);
      changed = next.slice(frames.length);
    } else {
      identifier(args.frameId);
      if (args.expectedRevision !== this.revision) throw new Error("Revision conflict. Read the frame again before editing");
      const frame = frames.find((item) => item.id === args.frameId);
      if (!frame) throw new Error("Frame not found");
      if ("duplicate" in args && typeof args.duplicate !== "boolean") throw new Error("Invalid duplicate flag");
      if ("state" in args && (args.duplicate || (args.state !== "share" && args.state !== "fork"))) {
        throw new Error("Choose state=share, state=fork or duplicate");
      }
      if (args.state === "share" && "html" in args) throw new Error("A shared state must use the original HTML");
      if (![...pageKeys, "links", "route", "state"].some((key) => key in args) && !args.duplicate) throw new Error("Missing frame changes");
      const updated = { ...frame, ...pageFromArgs(args, frame) };
      if ("route" in args) {
        if (!validRoute(args.route)) throw new Error("Expected an empty string or hash route");
        updated.route = args.route;
      }
      if ("links" in args) {
        if (!validLinks(args.links) || args.links.some((link) => link.target === frame.id ||
          !frames.some((other) => other.id === link.target))) {
          throw new Error("Invalid prototype connection or target");
        }
        if (typeof document !== "undefined") {
          const fragment = document.createDocumentFragment();
          for (const link of args.links) {
            if (link.trigger !== "hash") fragment.querySelector(link.selector);
          }
        }
        updated.links = args.links;
      }
      if (args.state === "share") {
        if (!("name" in args)) updated.name = (frame.name.slice(0, 117) + " 状态");
        if (!("links" in args)) updated.links = [];
        next = shareState(frames, frame, updated, context.drawings);
        changed = [next[next.length - 1]];
      } else if (args.duplicate) {
        next = appendPages(frames, [{ ...updated, shareId: undefined }], context.drawings);
        changed = [next[next.length - 1]];
      } else {
        if (args.state === "fork") updated.shareId = undefined;
        next = frames.map((item) => item === frame ? updated : item);
        changed = [updated];
      }
    }
    context.commit(next, changed[changed.length - 1].id);
    const result = { revision: this.revision, frames: changed.map(summary) };
    if (this.recent.size >= 16) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(key, { body, result });
    return result;
  }
}
