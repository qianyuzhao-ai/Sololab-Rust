import { readFileSync } from "node:fs";
import { compareBaseline, readBaseline, updateBaseline } from "./design/baseline";
import { generatedDrift, inFolder, loadCatalog } from "./design/catalog";
import { galleryCoverage } from "./design/coverage";
import { editedPaths } from "./design/hook";

const hook = process.argv.includes("--hook");
const ci = process.argv.includes("--ci") || !!process.env.CI && process.env.CI !== "false";
const failure = hook ? 2 : 1;

async function main() {
  const edited = hook ? editedPaths(JSON.parse(readFileSync(0, "utf8"))) : undefined;
  if (edited?.size === 0) return;
  const catalog = await loadCatalog();
  if (edited && ![...edited].some((path) => inFolder(path, catalog.design["x-sololab"].sources))) return;
  const files = edited ? catalog.files.filter((file) => edited.has(file)) : catalog.files;
  const { checkFiles } = await import("./design/scan");
  const findings = await checkFiles(catalog, files);
  const { fresh, stale, next } = compareBaseline(readBaseline(), findings, edited);
  const { componentDirs, gallery } = catalog.design["x-sololab"];
  const checkGallery = !edited || [...edited].some((path) => inFolder(path, [gallery, ...componentDirs]));
  const errors = [
    ...generatedDrift(catalog.generated),
    ...(checkGallery ? galleryCoverage(catalog) : []),
    ...fresh, ...(ci ? stale : []),
  ];

  if (errors.length) {
    for (const { file, line, rule, message } of errors) console.error(`${file}:${line} ${rule} ${message}`);
    process.exitCode = failure;
    return;
  }
  if (stale.length && !ci) updateBaseline(next);
  if (!hook) {
    console.log(`设计系统校验通过，检查了 ${files.length} 个文件、${catalog.components.size} 个组件及子部件，基线剩余 ${findings.length} 项。`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = failure;
});
