import { readFileSync } from "node:fs";
import ts from "typescript";
import { inFolder, type Catalog, type Finding } from "./catalog";

function tags(root: ts.Node, source: ts.SourceFile) {
  const names = new Set<string>();
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      names.add(node.tagName.getText(source));
    }
    ts.forEachChild(node, visit);
  }
  visit(root);
  return names;
}

function examples(source: ts.SourceFile) {
  const rendered = tags(source, source);
  const used = new Set<string>();
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) ||
      node.moduleSpecifier.text !== "@sololab/ui" || node.importClause?.isTypeOnly) continue;
    const bindings = node.importClause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      const prefix = bindings.name.text + ".";
      for (const tag of rendered) if (tag.startsWith(prefix)) used.add(tag.slice(prefix.length));
    } else {
      for (const item of bindings.elements) {
        if (!item.isTypeOnly && rendered.has(item.name.text)) used.add((item.propertyName ?? item.name).text);
      }
    }
  }
  return used;
}

// An internal part rendered by its own compound control (e.g. DialogOverlay)
// needs no second, permanently open example. A Button inside it still needs one.
export function galleryCoverage(catalog: Catalog, read = (file: string) => readFileSync(file, "utf8")) {
  const { gallery, componentDirs } = catalog.design["x-sololab"];
  const used = new Set<string>();
  const parts = new Map<string, string[]>();
  const findings: Finding[] = [];
  for (const file of catalog.files) {
    if (!file.endsWith(".tsx") || !inFolder(file, [gallery, ...componentDirs])) continue;
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false);
    if (inFolder(file, [gallery])) {
      for (const example of examples(source)) used.add(example);
      continue;
    }
    const exported = new Set<string>();
    const defined = new Set<string>();
    for (const node of source.statements) {
      if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements) if (!item.isTypeOnly) exported.add((item.propertyName ?? item.name).text);
      }
      const direct = ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      const record = (name: string) => {
        defined.add(name);
        if (direct) exported.add(name);
      };
      if (ts.isVariableStatement(node)) {
        for (const { name, initializer } of node.declarationList.declarations) {
          if (!ts.isIdentifier(name) || !initializer) continue;
          if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer) || tags(initializer, source).size) record(name.text);
        }
      }
      if (!ts.isFunctionDeclaration(node) || !node.name) continue;
      record(node.name.text);
      const owner = catalog.components.get(node.name.text);
      if (!owner) continue;
      parts.set(node.name.text, [...tags(node, source)].filter((name) => owner.parts?.includes(name)));
    }
    for (const name of exported) {
      if (defined.has(name) && /^[A-Z]/.test(name) && !catalog.components.has(name)) {
        findings.push({
          file, line: 1, rule: "component-meta", source: name,
          message: `请在同名 .meta.ts 中登记 ${name}，并在 ${gallery} 中展示。`,
        });
      }
    }
  }
  for (const name of used) {
    for (const part of parts.get(name) ?? []) used.add(part);
  }
  for (const name of catalog.components.keys()) {
    if (!used.has(name)) {
      findings.push({
        file: gallery, line: 1, rule: "gallery-coverage", source: name,
        message: `预览缺少 ${name}，请从 @sololab/ui 导入并在 /kitchen-sink 中渲染真实示例。`,
      });
    }
  }
  return findings;
}
