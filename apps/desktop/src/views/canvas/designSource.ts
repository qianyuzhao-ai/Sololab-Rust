import type { Property } from "./designChannel";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { parse as parseCss, type Declaration } from "postcss";

export interface Layer {
  id: number;
  parent: number | null;
  depth: number;
  tag: string;
  label: string;
  line: number;
  column: number;
  style: string | null;
  openEnd: number;
  from: number;
  to: number;
  close: number | null;
  text: string | null;
  start: number;
  end: number;
}

const skip = new Set(["head", "script", "style", "title", "link", "meta", "template", "noscript", "base"]);

// Source offsets always refer to the unmodified HTML. The sandbox receives a separate
// copy with transient IDs and no inline style attributes, so edits need no reload.
export function designSource(html: string, marker: string) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const layers: Layer[] = [];
  const edits: { start: number; end: number; text: string }[] = [];
  const visited = new Set<number>();
  function visit(node: DefaultTreeAdapterTypes.ParentNode, parent: number | null) {
    for (const child of node.childNodes) {
      if (!("tagName" in child) || skip.has(child.tagName)) continue;
      const loc = child.sourceCodeLocation?.startTag;
      if (!loc || child.tagName === "html") {
        visit(child, parent);
        continue;
      }
      if (visited.has(loc.startOffset)) continue;
      visited.add(loc.startOffset);
      const attr = (key: string) => child.attrs.find((item) => item.name === key)?.value;
      const name = attr("aria-label") || attr("id") || attr("alt") ||
        child.childNodes.flatMap((n) => "value" in n ? [n.value] : []).join(" ").trim() ||
        attr("class")?.split(/\s+/)[0];
      const id = layers.length;
      const insert = loc.startOffset + (html.slice(loc.startOffset, loc.endOffset).match(/^<[^\s/>]+/)?.[0].length ?? 0);
      const close = child.sourceCodeLocation?.endTag?.startOffset ?? null;
      const only = child.childNodes[0];
      const styleLoc = child.sourceCodeLocation?.attrs?.style;
      const start = styleLoc ? styleLoc.startOffset - Number(html[styleLoc.startOffset - 1] === " ") : insert;
      const end = styleLoc?.endOffset ?? insert;
      layers.push({
        id, parent, depth: parent === null ? 0 : layers[parent].depth + 1,
        tag: child.tagName, label: name?.slice(0, 64) ?? "", line: loc.startLine, column: loc.startCol,
        from: loc.startOffset, openEnd: loc.endOffset, to: child.sourceCodeLocation!.endOffset, close,
        text: close !== null && child.childNodes.length === 1 && "value" in only ? only.value :
          close !== null && child.childNodes.length === 0 && !containers.has(child.tagName) ? "" : null,
        start, end, style: attr("style") ?? null,
      });
      edits.push({ start: insert, end: insert, text: ` ${marker}="${id}"` });
      if (styleLoc) edits.push({ start, end, text: "" });
      visit(child, id);
    }
  }
  visit(doc, null);
  let cursor = 0;
  let template = "";
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    template += html.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return { layers, template: template + html.slice(cursor) };
}

export function styleDeclarations(style: string | null) {
  const root = parseCss(style || "", { map: false });
  const fields = new Map<string, Declaration>();
  for (const node of root.nodes) {
    if (node.type === "comment") continue;
    if (node.type !== "decl") throw new Error("无法解析内联声明");
    const key = node.prop.toLowerCase();
    if (node.important || !fields.get(key)?.important) fields.set(key, node);
  }
  return { root, fields };
}

export function changeStyle(layer: Layer, prop: Property, value: string) {
  return changeStyles(layer, { [prop]: value });
}

export type StyleChanges = Partial<Record<Property, string>>;

export function changeStyles(layer: Layer, changes: StyleChanges) {
  const { root, fields } = styleDeclarations(layer.style);
  for (const [prop, value] of Object.entries(changes)) {
    const field = fields.get(prop);
    if (!value) {
      root.walkDecls((node) => {
        if (node.prop.toLowerCase() === prop) node.remove();
      });
    } else if (field) {
      field.value = value;
    } else {
      root.append({ prop, value });
    }
  }
  return root.toString().trim() || null;
}

export function patchStyle(html: string, layer: Layer, style: string | null) {
  if (style === layer.style) return html;
  const escaped = style?.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return html.slice(0, layer.start) + (escaped ? ` style="${escaped}"` : "") + html.slice(layer.end);
}

export type DropSide = "before" | "after" | "inside";
export interface SourceEdit { html: string; focus: number }

const containers = new Set([
  "body", "main", "section", "article", "aside", "div", "header", "footer", "nav", "form",
  "fieldset", "figure", "dialog", "details", "li", "blockquote",
]);
const voidTags = new Set(["img", "input", "br", "hr", "wbr", "source", "area", "col", "embed", "track"]);

export function canContain(layer: Layer) {
  return containers.has(layer.tag) && layer.close !== null;
}

export function canMove(layer: Layer) {
  return layer.tag !== "body" && (layer.close !== null || voidTags.has(layer.tag));
}

export function moveLayer(
  html: string, layers: Layer[], source: Layer, target: Layer, side: DropSide,
): SourceEdit | null {
  if (!canMove(source) || target === source ||
    (target.from >= source.from && target.from < source.to)) return null;
  const parent = side === "inside" ? target.id : target.parent;
  if (side === "inside" && !canContain(target)) return null;
  if (side !== "inside" && !canMove(target)) return null;
  if (parent !== source.parent && (parent === null || !canContain(layers[parent]))) return null;
  const at = side === "before" ? target.from : side === "after" ? target.to : target.close!;
  if (at >= source.from && at <= source.to) return null;
  const fragment = html.slice(source.from, source.to);
  const rest = html.slice(0, source.from) + html.slice(source.to);
  const offset = at < source.from ? at : at - fragment.length;
  const next = rest.slice(0, offset) + fragment + rest.slice(offset);
  if (html === next) return null;

  // Browser error recovery can silently reparent invalid HTML. Verify the resulting
  // tree against the intended move, including nodes outside the moved subtree.
  const parsed = designSource(next, "data-verify").layers;
  const shifted = (pos: number) => {
    if (pos >= source.from && pos < source.to) return pos + offset - source.from;
    const remaining = pos < source.from ? pos : pos - fragment.length;
    return remaining >= offset ? remaining + fragment.length : remaining;
  };
  const byStart = new Map(parsed.map((node) => [node.from, node]));
  if (parsed.length !== layers.length) return null;
  for (const original of layers) {
    const node = byStart.get(shifted(original.from));
    const expected = original === source ? parent : original.parent;
    if (!node || node.tag !== original.tag || (expected === null
      ? node.parent !== null
      : node.parent === null || parsed[node.parent].from !== shifted(layers[expected].from))) return null;
  }
  return { html: next, focus: byStart.get(offset)!.id };
}

export function replaceText(html: string, layer: Layer, value: string): SourceEdit | null {
  if (layer.text === null || layer.close === null || value === layer.text) return null;
  const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return { html: html.slice(0, layer.openEnd) + escaped + html.slice(layer.close), focus: layer.id };
}

export const snippets = {
  text: '<p>新文本</p>',
  button: '<button type="button">按钮</button>',
  group: '<div style="display: flex; gap: 12px; padding: 16px; min-height: 48px"></div>',
};

export function insertLayer(html: string, layer: Layer, kind: keyof typeof snippets): SourceEdit | null {
  if (!canContain(layer)) return null;
  const at = layer.close!;
  const next = html.slice(0, at) + snippets[kind] + html.slice(at);
  const added = designSource(next, "data-verify").layers.find((item) => item.from === at);
  return added?.parent === layer.id ? { html: next, focus: added.id } : null;
}
