import type { TimelineEntry } from "../../stores/workbenchStore";
import type { ReactLayer } from "./designChannel";

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Camera extends Point { zoom: number }
export interface ReactSource {
  entry: string;
  exportName: string;
  appDir: string;
  css: string;
  provider: string;
}
export interface StyleEdit {
  file: string;
  line: number;
  column: number;
  target: string;
  styles: Record<string, string>;
}
export interface ReactBundle {
  texts?: Record<string, string>;
  js: string;
  styles: string;
  sources: Record<string, string>;
}
export interface ReactPreview {
  edits?: StyleEdit[];
  source: ReactSource;
  props: Record<string, unknown>;
  theme: "light" | "dark";
  centered: boolean;
  bundle: ReactBundle;
}
export interface Connection {
  trigger: "click" | "submit" | "hash";
  selector: string;
  target: string;
  transition: "instant" | "fade" | "slide";
}

export function validLinks(links: unknown): links is Connection[] {
  return Array.isArray(links) && links.length <= 48 && links.every((link) =>
    link && Object.keys(link).every((key) => ["trigger", "selector", "target", "transition"].includes(key)) &&
    ["click", "submit", "hash"].includes(link.trigger) && (link.trigger !== "hash" || validRoute(link.selector)) &&
    typeof link.selector === "string" && link.selector.trim() && link.selector.length <= 256 &&
    typeof link.target === "string" && link.target && link.target.length <= 128 &&
    ["instant", "fade", "slide"].includes(link.transition));
}

export function validRoute(route: unknown): route is string {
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
  react?: ReactPreview;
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

export function shareState(frames: Frame[], source: Frame, state: Page) {
  const shareId = source.shareId ?? crypto.randomUUID();
  const linked = frames.map((f) => f.id === source.id ? { ...source, shareId } : f);
  return appendPages(linked, [{ ...state, shareId }]);
}

export function validateProps(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || JSON.stringify(value).length > 65536) {
    throw new Error("Props 需填写 JSON 对象，最多 65536 个字符");
  }
}

// Copies and variants share the compiled code. Never persist a generated iframe document.
export function writeFrames(frames: Frame[]) {
  const bundles = new Map<ReactBundle, number>();
  const records = frames.map((frame) => {
    if (!frame.react) return frame;
    const { bundle, ...settings } = frame.react;
    if (!bundles.has(bundle)) bundles.set(bundle, bundles.size);
    return { ...frame, react: { ...settings, bundle: bundles.get(bundle) } };
  });
  return JSON.stringify({ version: 1, frames: records, bundles: [...bundles.keys()] });
}

export function readFrames(raw: string | null): Frame[] {
  if (raw === null) return [];
  const doc = JSON.parse(raw);
  if (doc?.version !== 1 || !Array.isArray(doc.frames) || !doc.frames.every((f: Frame) =>
    f && typeof f.id === "string" && typeof f.name === "string" && typeof f.html === "string" &&
    (f.route === undefined || validRoute(f.route)) && (f.links === undefined || validLinks(f.links)) &&
    (f.shareId === undefined || typeof f.shareId === "string") &&
    (f.previewScripts === undefined || typeof f.previewScripts === "boolean") &&
    Number.isFinite(f.x) && Number.isFinite(f.y) &&
    [f.width, f.height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)
  ) || new Set(doc.frames.map((f: Frame) => f.id)).size !== doc.frames.length) {
    throw new Error("无法读取画布数据");
  }
  for (const frame of doc.frames) {
    if (frame.react === undefined) continue;
    const { source, props, theme, bundle } = frame.react;
    validateProps(props);
    const code = doc.bundles?.[bundle];
    if (!Number.isInteger(bundle) || !Array.isArray(doc.bundles) ||
      typeof code?.js !== "string" || typeof code.styles !== "string" ||
      typeof code.sources?.[source?.entry] !== "string" ||
      !["entry", "exportName", "appDir", "css", "provider"].every((key) => typeof source[key] === "string") ||
      !["light", "dark"].includes(theme) || typeof frame.react.centered !== "boolean" ||
      frame.html !== "") throw new Error("无效的 React 画板");
    frame.react.bundle = code;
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
  if (frame?.react) {
    const { source, props, theme } = frame.react;
    return `请用 frame_read 读取 React 画板「${frame.name}」(frameId ${frame.id})，用 frame_update 修改 props 或 theme。需要并排比较时传 duplicate=true。保留项目文件。\n组件 ${source.entry} · ${source.exportName}\n当前主题 ${theme}，Props ${JSON.stringify(props)}\n修改需求：`;
  }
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

export function draftCss(edits: StyleEdit[] = []) {
  return edits.map(({ file, line, column, styles }) => {
    const marker = JSON.stringify(JSON.stringify([file, line, column]));
    const declarations = Object.entries(styles).map(([key,value]) => key + ":" + value + " !important").join(";");
    return "[data-sololab-jsx=" + marker + "]{" + declarations + "}";
  }).join("\n").replaceAll("<", "\\3c ");
}

// Keep pan and zoom independent of the size of the component bundle.
const documents = new WeakMap<ReactPreview, string>();
export function reactDocument(preview: ReactPreview, inspector?: string, head = "") {
  const cacheable = !inspector && !head;
  const cached = cacheable && documents.get(preview);
  if (cached) return cached;
  const { bundle, props, theme } = preview;
  const data = JSON.stringify(props).replaceAll("<", "\\u003c");
  const script = bundle.js.replace(/<\/script/gi, (tag) => "<\\/" + tag.slice(2));
  const css = bundle.styles.replace(/<\/style/gi, (tag) => "<\\/" + tag.slice(2));
  const html = previewDocument(`${head}<style>body{margin:0;color:var(--foreground);background:var(--background)}
    #root{min-height:100vh;${preview.centered ? "display:grid;place-items:center" : ""}}
    pre[role=alert]{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px}</style>
    <style id="sololab-bundle">${css}</style><body><div id="root"></div>
    ${inspector || preview.edits?.length ? `<style id="sololab-draft">${draftCss(preview.edits)}</style>` : ""}
    ${inspector ? `<script>${inspector}</script>` : preview.edits?.length ? "<script>window.__sololabInspect=true</script>" : ""}
    <script type="application/json" id="preview-props">${data}</script>
    <script>document.documentElement.dataset.theme="${theme}";document.documentElement.classList.add("${theme}");
    window.addEventListener("error",function(e){const el=document.createElement("pre");el.role="alert";el.textContent=e.message;document.body.replaceChildren(el)})</script>
    <script>${script}</script>`, true);
  if (cacheable) documents.set(preview, html);
  return html;
}

export function framePreview(frame: Frame, active: boolean, play: boolean, style = "", runtime = "") {
  const interactive = active && play;
  const scripts = active && (interactive || !!frame.react || frame.previewScripts === true);
  const head = (style ? `<style>${style}</style>` : "") + (scripts ? runtime : "");
  return {
    sandbox: scripts ? "allow-scripts" : "",
    srcDoc: active && frame.react ? reactDocument(frame.react, undefined, head) : previewDocument(head + frame.html, scripts),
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

export type CanvasElement = {
  info: { id: number; computed: Record<string, string> } & (
    { tag: string; label: string; line: number; column: number } |
    (ReactLayer & { kind: "react"; readOnly: boolean; documentId: string })
  );
  editReact?: (styles: Record<string, unknown>) => ReactPreview;
  edit?: (styles: Record<string, unknown>) => string;
};

type ToolContext = {
  board?: { id: string; name: string; tokens: Record<string, string> };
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
const updateKeys = ["requestId", "frameId", "expectedRevision", ...pageKeys, "props", "theme", "duplicate", "state", "route", "links"];
function pageFromArgs(args: unknown, base?: Frame): Page {
  object(args, base ? updateKeys : pageKeys);
  const { name, html, width, height } = { ...(base ?? defaultPage), ...args };
  if (typeof name !== "string" || !name.trim() || name.length > 120 ||
    typeof html !== "string" || html.length > 524288 || (!base && !("html" in args)) ||
    ![width, height].every((n) => Number.isInteger(n) && n >= minSize && n <= maxSize)) {
    throw new Error("Expected a named HTML page, at most 524288 characters, dimensions 100–4096");
  }
  const page = { name: name.trim(), html, width, height };
  if (base?.react) {
    if ("html" in args) throw new Error("Cannot replace a React frame with HTML");
    const { props, theme } = { ...base.react, ...args };
    validateProps(props);
    if (theme !== "light" && theme !== "dark") throw new Error("Expected light or dark");
    return { ...page, react: { ...base.react, props, theme } };
  }
  if ("theme" in args || "props" in args) throw new Error("Expected a React frame");
  return page;
}

function summary({ id, name, x, y, width, height, react, route, links, shareId }: Frame) {
  return {
    id, name, x, y, width, height, ...(links && { links }), ...(route && { route }), ...(shareId && { shareId }),
    ...(react && { kind: "react", component: react.source.exportName }),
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
        selectedElement: context.element?.info ?? null, frames: frames.map(summary),
      };
    }
    if (name === "frame_read") {
      object(args, ["frameId"]);
      identifier(args.frameId);
      const frame = frames.find((item) => item.id === args.frameId);
      if (!frame) throw new Error("Frame not found");
      if (frame.react) {
        const { source, props, theme, edits } = frame.react;
        return { revision: this.revision, frame: { ...summary(frame), source, props, theme, edits } };
      }
      return { revision: this.revision, frame };
    }
    if (name === "frame_create") object(args, ["requestId", "pages", "expectedRevision"]);
    else if (name === "frame_update") object(args, updateKeys);
    else if (name === "element_update") object(args, ["requestId", "frameId", "expectedRevision", "elementId", "styles", "documentId", "shared"]);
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
        if (frame.react && !element?.editReact) throw new Error("React layer is read-only. Rebuild the preview or use frame_update");
        if (!element || selected?.id !== frame.id || element.info.id !== args.elementId) {
          throw new Error("Selection changed. Inspect canvas_list again");
        }
        const styles = args.styles;
        if (!styles || typeof styles !== "object" || Array.isArray(styles) || !Object.keys(styles).length) {
          throw new Error("Expected a non-empty styles object");
        }
        if (frame.react) {
          if (!("documentId" in element.info) || element.info.documentId !== args.documentId ||
            !element.editReact || !element.info.source) throw new Error("React selection changed. Read canvas_list again");
          if (element.info.source.count > 1 && args.shared !== true) throw new Error("Shared JSX. Pass shared=true to style all instances");
          updated = { ...frame, react: element.editReact(styles as Record<string, unknown>) };
        } else {
          if (!element.edit) throw new Error("Element cannot be edited");
          updated = { ...frame, html: element.edit(styles as Record<string, unknown>) };
        }
      } else {
        if ("duplicate" in args && typeof args.duplicate !== "boolean") throw new Error("Invalid duplicate flag");
        if ("state" in args && (args.duplicate || (args.state !== "share" && args.state !== "fork"))) {
          throw new Error("Choose state=share, state=fork or duplicate");
        }
        if (args.state === "share" && "html" in args) throw new Error("A shared state must use the original HTML");
        if (![...pageKeys, "props", "theme", "links", "route", "state"].some((key) => key in args) && !args.duplicate) throw new Error("Missing frame changes");
        updated = { ...frame, ...pageFromArgs(args, frame) };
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
      }
      if (args.state === "share") {
        if (!("name" in args)) updated.name = (frame.name.slice(0, 117) + " 状态");
        if (!("links" in args)) updated.links = [];
        next = shareState(frames, frame, updated);
        changed = [next[next.length - 1]];
      } else if (args.duplicate) {
        next = appendPages(frames, [{ ...updated, shareId: undefined }]);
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
