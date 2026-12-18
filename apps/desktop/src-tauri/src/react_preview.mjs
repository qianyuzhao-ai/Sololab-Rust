// Run by the desktop host in a fresh temporary directory after an explicit build.
// Nothing generated here is installed, served over HTTP or written to the project.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const [root, config] = process.argv.slice(2);
const { entry, exportName, appDir, css, provider } = JSON.parse(config);
const copy = resolve("project");
const changes = existsSync("patch.json") ? JSON.parse(readFileSync("patch.json", "utf8")) : {};
const app = resolve(copy, appDir);
const skip = new Set(["dist", "out", "build", "target", "coverage", "vendor"]);
const files = new Map();
let bytes = 0;

function snapshot(dir) {
  mkdirSync(join(copy, dir), { recursive: true });
  for (const file of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = file.name;
    if (name.startsWith(".") || skip.has(name) || file.isSymbolicLink()) continue;
    const path = join(dir, name);
    const original = join(root, path);
    const target = join(copy, path);
    if (name === "node_modules") {
      if (file.isDirectory()) symlinkSync(original, target, "junction");
    } else if (file.isDirectory()) {
      snapshot(path);
    } else if (file.isFile() && /\.(?:[cm]?[jt]sx?|css|svg|png|webp|jpe?g|gif|woff2?|ttf|otf)$|^(?:package|tsconfig(?:\.[\w-]+)?)\.json$/i.test(name)) {
      bytes += statSync(original).size;
      if (bytes > 96 * 1024 * 1024 || files.size >= 20000) throw Error("项目过大，请选择较小的工作区");
      const data = Object.hasOwn(changes, path) ? Buffer.from(changes[path]) : readFileSync(original);
      writeFileSync(target, data);
      files.set(path, createHash("sha256").update(data).digest("hex"));
    }
  }
}

function source(path) {
  if (!files.has(path)) throw Error("无法在预览副本中找到 " + path);
  return JSON.stringify("./" + relative(app, resolve(copy, path)).split(sep).join("/"));
}

async function compile() {
  snapshot("");
  if (!existsSync(join(app, "package.json"))) throw Error("请选择含有 package.json 的应用目录");
  const input = join(app, ".sololab-preview.jsx");
  writeFileSync(input, `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { ${exportName} as Component } from ${source(entry)};
    ${css ? "import " + source(css) + ";" : ""}
    ${provider ? "import Provider from " + source(provider) + ";" : "const Provider = React.Fragment;"}
    const props = JSON.parse(document.getElementById("preview-props").textContent);
    class Boundary extends React.Component {
      state = { error: null };
      static getDerivedStateFromError(error) { return { error: String(error) }; }
      render() { return this.state.error ? <pre role="alert">{this.state.error}</pre> : this.props.children; }
    }
    createRoot(document.getElementById("root")).render(<Boundary><Provider><Component {...props} /></Provider></Boundary>);
  `);

  // Resolve the toolchain from this app, including pnpm workspace dependencies.
  const loader = join(app, ".sololab-build.mjs");
  writeFileSync(loader, `
    import * as vite from "vite";
    export const { build, transformWithEsbuild } = vite;
    export const tailwind = () => import("@tailwindcss/vite");
  `);
  const { build, transformWithEsbuild, tailwind } = await import(pathToFileURL(loader));
  // esbuild supplies the original JSX coordinates. Forward production JSX calls
  // without passing instrumentation props into user components or providers.
  const jsxRuntime = join(app, ".sololab-jsx.js");
  writeFileSync(jsxRuntime, `
    import { jsx, jsxs } from "react/jsx-runtime";
    export { createElement } from "react";
    export { Fragment } from "react/jsx-runtime";
    export function jsxDEV(type, props, key, multiple, location) {
      if (typeof type === "string" && location && window.__sololabInspect) {
        const { fileName, lineNumber, columnNumber } = location;
        props = { ...props, "data-sololab-jsx": JSON.stringify([fileName, lineNumber, columnNumber]) };
      }
      return (multiple ? jsxs : jsx)(type, props, key);
    }
  `);
  const plugins = [];
  if (css && /@(?:import\s+["']tailwindcss|theme\b|tailwind\b)/.test(readFileSync(resolve(copy, css), "utf8"))) {
    plugins.push((await tailwind()).default());
  }
  const sources = {};
  plugins.push({
    name: "sololab-snapshot",
    enforce: "pre",
    async resolveId(id, importer) {
      // A key after a spread makes esbuild fall back to createElement.
      if (id === "sololab-preview/jsx-dev-runtime" || id === "sololab-preview") return jsxRuntime;
      // pnpm workspace links can resolve back to the original source tree.
      // Redirect them to the same file in this build's copy before loading.
      if (!importer || !importer.startsWith(copy + sep) || !/^[@\w]/.test(id)) return;
      const resolved = await this.resolve(id, importer, { skipSelf: true });
      if (!resolved) return;
      const key = relative(root, resolved.id);
      return files.has(key) ? { ...resolved, id: join(copy, key) } : resolved;
    },
    load(id) {
      if (id.startsWith("\0")) return;
      const path = id.split("?")[0];
      if (!isAbsolute(path) || !existsSync(path)) return;
      const abs = realpathSync(path);
      if (!abs.startsWith(copy + sep) &&
          !(abs.startsWith(root + sep) && abs.includes(sep + "node_modules" + sep))) {
        throw Error("预览依赖超出项目副本 " + path);
      }
      const key = relative(copy, abs);
      if (files.has(key)) sources[key] = files.get(key);
    },
    async transform(code, id) {
      if (!transformWithEsbuild || !/\.[jt]sx$/.test(id) || !id.startsWith(copy + sep)) return;
      const key = relative(copy, id);
      if (!files.has(key)) return;
      return transformWithEsbuild(code, key, {
        jsx: "automatic", jsxDev: true, jsxImportSource: "sololab-preview",
        tsconfigRaw: { compilerOptions: { jsx: "react-jsxdev" } },
      });
    },
  });
  const result = await build({
    root: app, configFile: false, envFile: false, publicDir: false, logLevel: "silent",
    cacheDir: resolve("cache"), plugins, css: { postcss: { plugins: [] } },
    resolve: { alias: { "@": join(app, "src") }, dedupe: ["react", "react-dom"] },
    define: { "process.env.NODE_ENV": '"production"' },
    esbuild: { jsx: "automatic" },
    build: {
      write: false, target: "es2020", cssCodeSplit: false, minify: "esbuild",
      lib: { entry: input, formats: ["iife"], name: "SoloLabPreview" },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const js = output.find((part) => part.type === "chunk" && part.isEntry)?.code;
  if (!js) throw Error("未生成预览脚本");
  if (!sources[entry]) throw Error("无法定位入口源码，请检查路径大小写");
  const styles = output.filter((part) => part.fileName.endsWith(".css")).map((part) => part.source).join("\n");
  // Only capture editable dependencies, never the whole workspace or node_modules.
  const texts = {};
  let remaining = 768 * 1024;
  for (const file of new Set([entry, css, ...Object.keys(sources)])) {
    if (!sources[file] || !/\.(tsx|jsx|css)$/.test(file)) continue;
    const text = readFileSync(join(copy, file), "utf8");
    const length = Buffer.byteLength(text);
    if (length > remaining) continue;
    texts[file] = text;
    remaining -= length;
  }
  const payload = JSON.stringify({ js, styles, sources, texts });
  if (Buffer.byteLength(payload) > 3 * 1024 * 1024) throw Error("预览超过 3 MB，请选择更小的组件入口");
  writeFileSync("preview.json", payload);
}
compile().catch((error) => {
  writeFileSync("error.txt", String(error.message).replaceAll(copy + sep, "").slice(0, 1800));
  process.exitCode = 1;
});
