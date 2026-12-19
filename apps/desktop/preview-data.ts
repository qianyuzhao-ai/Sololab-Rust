import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import type { Design } from "../../scripts/design/theme";

const id = "virtual:sololab-design";
const resolved = "\0" + id;

export interface PreviewData {
  design: Design;
  jobs: Record<string, string>;
  icons: Record<string, string>;
}

// Collect named Lucide imports, including aliased symbols and icons passed to menus.
// Prefer the most frequent explicit size, then the shared default icon size.
async function productIcons(root: string, design: Design) {
  const { default: ts } = await import("typescript");
  const { sources, gallery } = design["x-sololab"];
  const sizes = new Map<string, Map<string, number>>();
  for (const dir of sources) {
    for (const path of readdirSync(resolve(root, dir), { recursive: true, encoding: "utf8" })) {
      const file = resolve(root, dir, path);
      if (!file.endsWith(".tsx") || file.startsWith(resolve(root, gallery))) continue;
      const text = readFileSync(file, "utf8");
      if (!text.includes("lucide-react")) continue;
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
      const imports = new Map<string, string>();
      for (const node of source.statements) {
        if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) ||
          node.moduleSpecifier.text !== "lucide-react" || node.importClause?.isTypeOnly) continue;
        const bindings = node.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        for (const symbol of bindings.elements) {
          if (symbol.isTypeOnly) continue;
          const name = (symbol.propertyName ?? symbol.name).text;
          imports.set(symbol.name.text, name);
          if (!sizes.has(name)) sizes.set(name, new Map());
        }
      }
      function visit(node: import("typescript").Node): void {
        if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
          const name = imports.get(node.tagName.getText(source));
          if (!name) return ts.forEachChild(node, visit);
          let size: string | undefined;
          for (const attr of node.attributes.properties) {
            if (!ts.isJsxAttribute(attr) || !attr.initializer) continue;
            const key = attr.name.getText(source);
            const value = attr.initializer.getText(source);
            if (key === "size" && /^[{"']\d+(\.\d+)?[}"']$/.test(value)) {
              size = value.slice(1, -1) + "px";
            }
            if (key === "className") {
              const step = /\bsize-(icon-\w+|\d+(?:\.\d+)?)\b/.exec(value)?.[1];
              if (step) size = step.startsWith("icon-")
                ? `var(--spacing-${step})` : `calc(var(--spacing) * ${step})`;
            }
          }
          if (size) {
            const counts = sizes.get(name)!;
            counts.set(size, (counts.get(size) ?? 0) + 1);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  return Object.fromEntries([...sizes].sort(([a], [b]) => a.localeCompare(b)).map(([name, counts]) =>
    [name, [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "var(--spacing-icon-md)"],
  ));
}

/** The production app never fetches a token catalog or imports Node-only tooling. */
export function previewData(): Plugin {
  let root: string;
  return {
    name: "sololab-design-preview",
    apply: "serve",
    configResolved(config) { root = resolve(config.root, "../.."); },
    resolveId(source) { if (source === id) return resolved; },
    async load(source) {
      if (source !== resolved) return;
      const { readDesign } = await import("../../scripts/design/theme");
      const file = resolve(root, "DESIGN.md");
      this.addWatchFile(file);
      const markdown = readFileSync(file, "utf8");
      const design = readDesign(markdown);
      const jobs = Object.fromEntries(Array.from(markdown.matchAll(/^- \*\*([^*]+)\*\*\s*(.+)$/gm),
        ([, key, job]) => [key, job]));
      const icons = await productIcons(root, design);
      const data: PreviewData = { design, jobs, icons };
      const names = Object.keys(icons).join(",");
      return `import {${names}} from "lucide-react";
        export const glyphs = {${names}};
        export default ${JSON.stringify(data)};`;
    },
    handleHotUpdate({ file, server, modules }) {
      if (file !== resolve(root, "DESIGN.md") && !file.endsWith(".tsx")) return;
      const preview = server.moduleGraph.getModuleById(resolved);
      if (preview && !modules.includes(preview)) return [...modules, preview];
    },
  };
}
