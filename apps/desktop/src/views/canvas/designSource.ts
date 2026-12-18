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
      const insert = loc.startOffset + 1 + child.tagName.length;
      const styleLoc = child.sourceCodeLocation?.attrs?.style;
      const start = styleLoc ? styleLoc.startOffset - Number(html[styleLoc.startOffset - 1] === " ") : insert;
      const end = styleLoc?.endOffset ?? insert;
      layers.push({
        id, parent, depth: parent === null ? 0 : layers[parent].depth + 1,
        tag: child.tagName, label: name?.slice(0, 64) ?? "", line: loc.startLine, column: loc.startCol,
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
  const { root, fields } = styleDeclarations(layer.style);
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
  return root.toString().trim() || null;
}

export function patchStyle(html: string, layer: Layer, style: string | null) {
  if (style === layer.style) return html;
  const escaped = style?.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return html.slice(0, layer.start) + (escaped ? ` style="${escaped}"` : "") + html.slice(layer.end);
}
