import { readFileSync } from "node:fs";
import { parse as isNamedColor } from "culori";
import postcss from "postcss";
import ts from "typescript";
import { type Catalog, type Finding, inFolder } from "./catalog";
import { colorLiteral, createRules, cssVariable, type Issue, restyle, type Rules } from "./rules";

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
type Report = (offset: number, source: string, issue?: Issue) => void;
const localDefinition = /--([\w-]+)["']?\s*:|(?:@property\s+|setProperty\(\s*["'])--([\w-]+)/g;

function declarations(text: string) {
  return Array.from(text.matchAll(localDefinition), (m) => m[1] ?? m[2]);
}

function literal(node: ts.Node | undefined): string | undefined {
  if (!node) return;
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isNumericLiteral(node)) return node.text;
  if (ts.isJsxExpression(node)) return literal(node.expression);
}

// Unbound class strings occur in style maps and return statements. Avoid treating
// CSP directives or sentences with a dash as utility lists.
function likelyClasses(value: string) {
  if (/(?:^|\s)[\w-]+:(?:\s|$)/.test(value)) return false;
  return /^[\w:[\]!#%()./,&*+=\\@>~\s-]+$/.test(value) && /(?:^|[:\s!])[\w-]+-(?:[a-z]|\[)/.test(value);
}

function scanJSX(
  file: string, text: string, internal: boolean, catalog: Catalog, report: Report,
  checkClass: (value: string, offset: number, component?: string) => void,
  checkValue: (value: string, offset: number, colorContext?: boolean) => void,
) {
  const root = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const names = new Map<string, string>();
  const constants = new Map<string, ts.Expression | undefined>();
  const counts = new Map<string, number>();
  const seen = new Set<ts.Node>();

  function collect(node: ts.Node) {
    if (ts.isImportSpecifier(node)) {
      names.set(node.name.text, (node.propertyName ?? node.name).text);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const id = node.name.text;
      // Ambiguous bindings in different scopes are not static evidence.
      constants.set(id, constants.has(id) ? undefined : node.initializer);
    }
    ts.forEachChild(node, collect);
  }
  collect(root);

  function props(node: ts.Node | undefined, kind: "className" | "style", component?: string, stack = new Set<ts.Node>()) {
    if (!node || stack.has(node)) return;
    stack.add(node);
    const walk = (child: ts.Node | undefined) => props(child, kind, component, stack);
    if (ts.isIdentifier(node)) walk(constants.get(node.text));
    else if (ts.isJsxExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
      || ts.isParenthesizedExpression(node) || ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) {
      walk(node.expression);
    } else if (ts.isConditionalExpression(node)) {
      walk(node.whenTrue);
      walk(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) walk(node.left);
      walk(node.right);
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(walk);
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const member of node.properties) {
        if (ts.isSpreadAssignment(member)) walk(member.expression);
        else if (member.name) {
          const name = literal(member.name) ?? member.name.getText(root);
          if (kind === "style") {
            const meta = component && catalog.components.get(component);
            if (component && meta && !internal && !meta.allowedStyles?.some((key) => key === name)) {
              report(member.getStart(root), member.getText(root), restyle(meta, component, name, "style"));
            }
          } else if (ts.isStringLiteralLike(member.name)) walk(member.name);
        }
      }
    } else if (kind === "className") {
      if (ts.isCallExpression(node) && /^(cn|twMerge|clsx|classNames|cx)$/.test(node.expression.getText(root))) {
        node.arguments.forEach(walk);
      } else if (ts.isTemplateExpression(node)) {
        walk(node.head);
        for (const span of node.templateSpans) {
          walk(span.expression);
          walk(span.literal);
        }
      } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
        seen.add(node);
        checkClass(node.text, node.getStart(root) + 1, component);
      }
    }
  }

  function attributes(node: Opening) {
    const result = new Map<string, ts.Node | undefined>();
    const seenObjects = new Set<ts.Node>();
    function spread(expr?: ts.Node) {
      if (!expr || seenObjects.has(expr)) return;
      seenObjects.add(expr);
      if (ts.isIdentifier(expr)) spread(constants.get(expr.text));
      else if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isParenthesizedExpression(expr)) {
        spread(expr.expression);
      } else if (ts.isObjectLiteralExpression(expr)) {
        for (const item of expr.properties) {
          if (ts.isSpreadAssignment(item)) spread(item.expression);
          else if (ts.isShorthandPropertyAssignment(item)) result.set(item.name.text, item.name);
          else if (ts.isPropertyAssignment(item)) result.set(literal(item.name) ?? item.name.getText(root), item.initializer);
        }
      }
    }
    for (const attr of node.attributes.properties) {
      if (ts.isJsxAttribute(attr)) result.set(attr.name.getText(root), attr.initializer);
      else spread(attr.expression);
    }
    return result;
  }

  function opening(node: Opening) {
    const local = node.tagName.getText(root);
    const name = names.get(local) ?? local.split(".").at(-1)!;
    const meta = catalog.components.get(name);
    const replacement = catalog.replaces.get(local);
    const start = node.getStart(root);
    if (!internal && replacement) {
      report(start, node.getText(root), {
        rule: "raw-element",
        message: `原生 <${local}> 绕过共享样式，请使用 <${replacement.component}>。${replacement.description}`,
      });
    }
    const attrs = attributes(node);
    props(attrs.get("className"), "className", meta && name);
    props(attrs.get("style"), "style", meta && name);
    if (internal || !meta || meta.component !== name) return;
    const { maxLabelChars, maxPerView } = meta.limits;
    if (maxLabelChars !== undefined) {
      const children = ts.isJsxElement(node.parent) ? node.parent.children : [];
      const label = (literal(attrs.get("children")) ?? children.map(literal).join("")).trim().replace(/\s+/g, " ");
      if (Array.from(label).length > maxLabelChars) {
        report(start, label, {
          rule: "max-label-chars", message: `${name} 的标签过长，请缩短到 ${maxLabelChars} 个字符以内。`,
        });
      }
    }
    if (maxPerView) {
      const { prop, value, max } = maxPerView;
      const attr = attrs.get(prop);
      if (!attrs.has(prop) || (attr ? literal(attr) : "true") !== value) return;
      const count = (counts.get(name) ?? 0) + 1;
      counts.set(name, count);
      if (count > max) report(start, node.getText(root), {
        rule: "max-per-view", message: `本文件最多保留 ${max} 个 ${name} ${prop}="${value}"，请调整其余操作。`,
      });
    }
  }

  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) opening(node);
    if (ts.isCallExpression(node) && /^(cn|clsx|classNames|cx|twMerge|cva)$/.test(node.expression.getText(root))) {
      props(node.expression.getText(root) === "cva" ? node.arguments[0] : node, "className");
    }
    ts.forEachChild(node, visit);
  }
  visit(root);

  // Also inspect literals in variant tables, CSS-in-JS, and imperative DOM code.
  function remaining(node: ts.Node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      if (seen.has(node)) return;
      const value = node.text;
      const start = node.getStart(root) + 1;
      const parent = ts.isJsxExpression(node.parent) ? node.parent.parent : node.parent;
      const key = ts.isPropertyAssignment(parent) || ts.isJsxAttribute(parent) ? parent.name.getText(root) : "";
      if (ts.isCallExpression(parent) && /(?:^|\.)(?:getPropertyValue|token)$/.test(parent.expression.getText(root))) {
        checkValue(`var(${value})`, start - 4);
      } else if (likelyClasses(value)) {
        checkClass(value, start);
      } else if (!/^(href|id|src|to)$/.test(key) && !ts.isThrowStatement(parent.parent)) {
        checkValue(value, start, /color|background|fill|stroke|shadow/i.test(key));
      }
      return;
    }
    ts.forEachChild(node, remaining);
  }
  remaining(root);
}

export function checkSource(
  catalog: Catalog, rules: Rules, file: string, text: string, sharedVariables: string[] = [],
) {
  const internal = inFolder(file, catalog.design["x-sololab"].componentDirs);
  const locals = new Set([...sharedVariables, ...declarations(text)]);
  const issues = new Map<number, Finding>();
  const report: Report = (offset, source, issue) => {
    if (!issue || issues.has(offset)) return;
    const line = text.slice(0, offset).split("\n").length;
    issues.set(offset, { ...issue, file, line, source });
  };
  function checkClass(value: string, offset: number, component?: string) {
    for (const match of value.matchAll(/\S+/g)) {
      report(offset + match.index, match[0], rules.classIssue(match[0], internal, locals, component));
    }
  }
  function checkValue(value: string, offset: number, colorContext = false) {
    for (const match of value.matchAll(colorLiteral)) {
      report(offset + match.index, match[0], rules.raw(match[0]));
    }
    if (colorContext && /^[a-z]+$/i.test(value) && !/^(transparent|currentColor)$/i.test(value)) {
      if (isNamedColor(value)) report(offset, value, rules.raw(value));
    }
    for (const match of value.matchAll(cssVariable)) {
      report(offset + match.index + match[0].indexOf("--"), "--" + match[1], rules.variable(match[1], locals));
    }
  }
  if (file.endsWith(".css")) {
    const root = postcss.parse(text, { from: file });
    root.walkDecls((decl) => {
      const offset = decl.source!.start!.offset! + decl.prop.length + decl.raws.between!.length;
      checkValue(decl.value, offset, /color|background|fill|stroke|shadow/i.test(decl.prop));
    });
    root.walkAtRules("apply", (at) => {
      checkClass(at.params, at.source!.start!.offset! + 6 + at.raws.afterName!.length);
    });
  } else scanJSX(file, text, internal, catalog, report, checkClass, checkValue);
  return [...issues.values()].sort((a, b) => a.line - b.line);
}

export async function checkFiles(catalog: Catalog, files = catalog.files) {
  const rules = await createRules(catalog);
  const sources = new Map(catalog.files.map((file) => [file, readFileSync(file, "utf8")]));
  const variables = [...sources.values()].flatMap(declarations);
  return files.flatMap((file) => checkSource(catalog, rules, file, sources.get(file)!, variables));
}
