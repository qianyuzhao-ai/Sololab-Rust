import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { ComponentMeta } from "../../packages/ui/src/component-meta";
import { type Design, generateTheme, readDesign } from "./theme";

export type { ComponentMeta };
export type Finding = { file: string; line: number; rule: string; source: string; message: string };
export type Catalog = {
  design: Design;
  components: Map<string, ComponentMeta>;
  replaces: Map<string, ComponentMeta>;
  generated: Record<string, string>;
  files: string[];
};

export const inFolder = (file: string, folders: string[]) =>
  folders.some((dir) => file.startsWith(dir + "/"));

export function projectPath(path: string, cwd = process.cwd()) {
  // macOS can spell the same worktree as /var/... and /private/var/....
  // A delete/move may already have removed the file or its parent.
  const absolute = resolve(cwd, path);
  let parent = absolute;
  while (!existsSync(parent) && parent !== dirname(parent)) parent = dirname(parent);
  const canonical = resolve(realpathSync(parent), relative(parent, absolute));
  return relative(process.cwd(), canonical).split(sep).join("/");
}

export function isSource(file: string) {
  return /\.(?:[cm]?[jt]sx?|css)$/.test(file) && !/\.(?:d|meta|config)\.[cm]?[jt]s$/.test(file);
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isFile()) return [path];
    return entry.isDirectory() && entry.name !== "node_modules" ? walk(path) : [];
  });
}

export async function loadCatalog(): Promise<Catalog> {
  const design = readDesign();
  const { sources, componentDirs } = design["x-sololab"];
  const generated = generateTheme(design);
  const all = [...new Set(sources.flatMap(walk))].sort();
  const components = new Map<string, ComponentMeta>();
  const replaces = new Map<string, ComponentMeta>();
  for (const file of all) {
    if (!inFolder(file, componentDirs)) continue;
    if (file.endsWith(".tsx") && !existsSync(file.replace(/\.tsx$/, ".meta.ts"))) {
      throw Error(`${file}:1 component-meta 请为共享组件补充同名 .meta.ts`);
    }
    if (!file.endsWith(".meta.ts")) continue;
    const exports = await import(pathToFileURL(resolve(file)).href);
    const metas = Object.values(exports).filter((value): value is ComponentMeta =>
      !!value && typeof value === "object" && "component" in value,
    );
    if (!metas.length) throw Error(`${file}:1 component-meta 请导出组件的 ComponentMeta`);
    for (const meta of metas) {
      if (!meta.allowedClasses || !meta.allowedStyles || !meta.example || !meta.description) {
        throw Error(`${file}:1 component-meta 请提供用法、示例和样式约束`);
      }
      for (const name of [meta.component, ...(meta.parts ?? [])]) {
        if (components.has(name)) throw Error(`${file}:1 component-meta 重复声明 ${name}`);
        components.set(name, meta);
      }
      for (const tag of meta.replaces) {
        if (replaces.has(tag)) throw Error(`${file}:1 component-meta ${tag} 已指定替代组件`);
        replaces.set(tag, meta);
      }
    }
  }
  if (!components.size) throw Error("DESIGN.md:1 component-meta 请检查 componentDirs 路径");
  const files = all.filter((file) => isSource(file) && !Object.hasOwn(generated, file));
  return { design, generated, components, replaces, files };
}

export function generatedDrift(generated: Catalog["generated"]): Finding[] {
  return Object.entries(generated).flatMap(([file, expected]) => {
    const actual = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (actual === expected) return [];
    const lines = actual.split("\n");
    const index = expected.split("\n").findIndex((text, i) => text !== lines[i]);
    return [{
      file, line: index < 0 ? lines.length : index + 1, rule: "theme-drift", source: file,
      message: "生成文件与 DESIGN.md 不一致，请运行 pnpm ds:theme。",
    }];
  });
}
