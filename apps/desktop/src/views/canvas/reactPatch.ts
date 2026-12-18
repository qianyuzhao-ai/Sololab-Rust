import { parse } from "@babel/parser";
import type { JSXOpeningElement, Node } from "@babel/types";
import { parse as parseCSS, type Rule } from "postcss";
import type { ReactPreview, StyleEdit } from "./model";

type Position = Pick<StyleEdit, "file" | "line" | "column">;
type Replacement = { start: number; end: number; text: string };
type Target = { key: string; label: string; file: string; replace: (styles: StyleEdit["styles"]) => Replacement[] };

function jsxAt(text: string, position: Position) {
  const ast = parse(text, { sourceType: "module", plugins: ["jsx", "typescript"] });
  let found: JSXOpeningElement | undefined;
  function visit(node: Node) {
    if (node.type === "JSXOpeningElement" && node.loc?.start.line === position.line &&
      node.loc.start.column + 1 === position.column) found = node;
    if (found) return;
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === "object" && typeof child.type === "string") visit(child);
      }
    }
  }
  visit(ast.program);
  if (!found) throw Error("坐标与源码不匹配，请重新构建");
  return { opening: found as JSXOpeningElement, imports: ast.program.body.filter((n) => n.type === "ImportDeclaration") };
}

function inline(opening: JSXOpeningElement, styles: StyleEdit["styles"]): Replacement[] {
  const values = new Map(Object.entries(styles).map(([name, value]) => [
    name.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), JSON.stringify(value),
  ]));
  const fields = () => [...values].map(([key, value]) => key + ": " + value).join(", ");
  const attrs = opening.attributes;
  const attr = attrs.find((a) => a.type === "JSXAttribute" && a.name.name === "style");
  if (!attr) {
    const end = opening.end! - (opening.selfClosing ? 2 : 1);
    const spreads = attrs.filter((a) => a.type === "JSXSpreadAttribute");
    if (spreads.length > 1 || spreads.some((s) => s.argument.type !== "Identifier")) throw Error("多重或动态展开属性需手动修改");
    const spread = spreads[0]?.argument;
    const prefix = spread?.type === "Identifier" ? "..." + spread.name + ".style, " : "";
    return [{ start: end, end, text: " style={{ " + prefix + fields() + " }}" }];
  }
  if (attr.type !== "JSXAttribute" || attr.value?.type !== "JSXExpressionContainer" ||
    attr.value.expression.type !== "ObjectExpression" || attrs.slice(attrs.indexOf(attr) + 1).some((a) => a.type === "JSXSpreadAttribute")) {
    throw Error("动态 style 或后置展开属性无法安全修改，请选择样式表或手动修改");
  }
  const object = attr.value.expression;
  const replacements: Replacement[] = [];
  for (const prop of object.properties) {
    if (prop.type !== "ObjectProperty" || prop.computed || prop.shorthand) throw Error("动态样式对象无法安全修改");
    const key = prop.key.type === "Identifier" ? prop.key.name : prop.key.type === "StringLiteral" ? prop.key.value : "";
    if (!values.has(key)) continue;
    if (!["StringLiteral", "NumericLiteral"].includes(prop.value.type)) throw Error(key + " 使用动态表达式，请手动修改");
    replacements.push({ start: prop.value.start!, end: prop.value.end!, text: values.get(key)! });
    values.delete(key);
  }
  if (values.size) {
    const last = object.properties.at(-1);
    const end = last?.end ?? object.start! + 1;
    replacements.push({ start: end, end, text: (last ? ", " : " ") + fields() });
  }
  return replacements;
}

const utilities: Record<string, string> = {
  width: "w", height: "h", "border-radius": "rounded", "font-size": "text",
  color: "text", "background-color": "bg", gap: "gap", padding: "p",
};
function tailwind(classes: string, styles: StyleEdit["styles"]) {
  let tokens = classes.split(/\s+/);
  for (const [prop, value] of Object.entries(styles)) {
    const prefix = utilities[prop];
    if (!prefix || /["'<>\[\]\\]/.test(value)) throw Error("该值不支持转换为 Tailwind 工具类，请切换 JSX 样式");
    const isFont = (token: string) => /^text-(xs|sm|base|lg|xl|\d+xl|\[length:|\[\d)/.test(token);
    tokens = tokens.filter((token) => {
      if (prop === "font-size") return !isFont(token);
      if (prop === "color" && (isFont(token) || /^text-(left|right|center|justify|wrap|nowrap|ellipsis|clip)$/.test(token))) return true;
      if (prefix === "bg" && /^bg-(cover|contain|center|no-repeat|fixed|gradient|linear|url|\[url)/.test(token)) return true;
      return token !== prefix && !token.startsWith(prefix + "-");
    });
    const hint = prop === "font-size" ? "length:" : prop === "color" ? "color:" : "";
    tokens.push(prefix + "-[" + hint + value.replace(/\s+/g, "_") + "]");
  }
  return tokens.join(" ");
}

function cssTarget(file: string, rule: Rule): Target {
  return {
    key: file + "#" + rule.source!.start!.offset, label: file.split("/").pop() + " · " + rule.selector, file,
    replace(styles) {
      const start = rule.source!.start!.offset;
      const result = rule.clone();
      result.raws.before = "";
      for (const [prop, value] of Object.entries(styles)) {
        const decl = [...result.nodes].reverse().find((node) => node.type === "decl" && node.prop === prop);
        if (decl?.type === "decl") decl.value = value;
        else result.append({ prop, value });
      }
      return [{ start, end: rule.source!.end!.offset, text: result.toString() }];
    },
  };
}

export function targets(preview: ReactPreview, position: Position): Target[] {
  const { file } = position;
  const texts = preview.bundle.texts;
  const text = texts?.[file];
  if (!text || !texts) return [];
  const { opening, imports } = jsxAt(text, position);
  const choices: Target[] = [{ key: "jsx", label: "JSX · 内联样式", file, replace: (styles) => inline(opening, styles) }];
  const attr = opening.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
  if (attr?.type !== "JSXAttribute") return choices;
  const value = attr.value;
  let classes: string[] = [];
  let module: string | undefined;
  if (value?.type === "StringLiteral") {
    classes = value.value.split(/\s+/);
    if (Object.values(texts).some((css) => /@(?:tailwind|import\s+["']tailwindcss)/.test(css))) {
      choices.push({ key: "tailwind", label: "Tailwind · className", file, replace: (styles) => [{
        start: value.start!, end: value.end!, text: JSON.stringify(tailwind(value.value, styles)),
      }] });
    }
  } else if (value?.type === "JSXExpressionContainer" && value.expression.type === "MemberExpression") {
    const { object, property, computed } = value.expression;
    if (computed || object.type !== "Identifier" || property.type !== "Identifier") return choices;
    const spec = imports.find((i) => i.specifiers.some((s) => s.local.name === object.name))?.source.value;
    if (!spec?.startsWith(".") || !spec.endsWith(".module.css")) return choices;
    const parts = file.split("/").slice(0, -1);
    for (const part of spec.split("/")) {
      if (part === "..") parts.pop();
      else if (part !== ".") parts.push(part);
    }
    module = parts.join("/");
    classes = [property.name];
  }
  const references = new Map<string, string>();
  for (const [path, css] of Object.entries(texts)) {
    if (!path.endsWith(".css") || (module ? module !== path : path.endsWith(".module.css"))) continue;
    for (const rule of parseCSS(css, { from: undefined }).nodes) {
      if (rule.type !== "rule" || !classes.some((name) => rule.selector === "." + name)) continue;
      choices.push(cssTarget(path, rule));
      for (const decl of rule.nodes) {
        if (decl.type !== "decl") continue;
        const token = decl.value.match(/^var\((--[\w-]+)\)$/)?.[1];
        if (token) references.set(token, decl.prop);
      }
    }
  }
  // A token is a separate, explicitly chosen shared target. Never rewrite an
  // entire theme when the user only asked for a local override.
  for (const [path, css] of Object.entries(texts)) {
    if (!references.size || !path.endsWith(".css")) continue;
    for (const root of parseCSS(css, { from: undefined }).nodes) {
      if (root.type !== "rule" || root.selector !== ":root") continue;
      for (const decl of root.nodes) {
        if (decl.type !== "decl") continue;
        const prop = references.get(decl.prop);
        if (!prop) continue;
        const start = decl.source!.start!.offset;
        choices.push({
          key: path + "#" + start, label: "共享变量 · " + decl.prop + " · " + prop, file: path,
          replace(styles) {
            if (Object.keys(styles).length !== 1 || !styles[prop] || styles[prop].includes(decl.prop)) {
              throw Error("共享变量只支持单独修改 " + prop + "，且不能引用自身");
            }
            const end = decl.source!.end!.offset;
            return [{ start, end, text: decl.clone({ value: styles[prop] }).toString() + (css[end - 1] === ";" ? ";" : "") }];
          },
        });
      }
    }
  }
  return choices;
}

export function proposals(preview: ReactPreview) {
  const edits = new Map<string, Replacement[]>();
  for (const edit of preview.edits ?? []) {
    const choice = targets(preview, edit).find((option) => option.key === edit.target);
    if (!choice) throw Error("目标已失效，请重新选择样式来源");
    const list = edits.get(choice.file) ?? [];
    list.push(...choice.replace(edit.styles));
    edits.set(choice.file, list);
  }
  return [...edits].map(([file, replacements]) => {
    const base = preview.bundle.texts![file];
    let proposed = base;
    let cursor = base.length + 1;
    for (const { start, end, text } of replacements.sort((a,b) => b.start - a.start)) {
      if (end > cursor || start === cursor) throw Error(file + " 存在重叠修改，请先合并共享样式");
      proposed = proposed.slice(0, start) + text + proposed.slice(end);
      cursor = start;
    }
    return { file, base, digest: preview.bundle.sources[file], proposed };
  });
}
