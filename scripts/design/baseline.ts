import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Finding } from "./catalog";

export type Baseline = Record<string, Record<string, Record<string, number>>>;
const baselinePath = "ds-baseline.json";

export function readBaseline(file = baselinePath): Baseline {
  const baseline = JSON.parse(readFileSync(file, "utf8"));
  const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value);
  if (!object(baseline) || !Object.values(baseline).every((rules) => object(rules)
    && Object.values(rules as object).every((entries) => object(entries)
      && Object.values(entries).every((count) => Number.isSafeInteger(count) && Number(count) > 0)))) {
    throw Error(`${file}:1 baseline 格式错误，预期 文件 → 规则 → 源码 → 正整数次数。`);
  }
  return baseline;
}

// A moved line is still the same debt. A duplicate or a changed literal is new.
export function compareBaseline(accepted: Baseline, findings: Finding[], edited?: Set<string>) {
  const next: Baseline = {};
  const fresh: Finding[] = [];
  const stale: Finding[] = [];
  for (const finding of findings) {
    const { file, rule, source } = finding;
    const entries = (next[file] ??= {})[rule] ??= Object.create(null);
    const count = entries[source] = (entries[source] ?? 0) + 1;
    if (count > (accepted[file]?.[rule]?.[source] ?? 0)) fresh.push(finding);
  }
  for (const [file, rules] of Object.entries(accepted)) {
    if (edited && !edited.has(file)) {
      next[file] = rules;
      continue;
    }
    for (const [rule, sources] of Object.entries(rules)) {
      for (const [source, count] of Object.entries(sources)) {
        const remaining = next[file]?.[rule]?.[source] ?? 0;
        if (count > remaining) stale.push({
          file: baselinePath, line: 1, rule: "stale-baseline", source,
          message: `${file} 的 ${rule} 已从 ${count} 降到 ${remaining}，请运行 pnpm ds:check 并提交缩减后的基线。`,
        });
      }
    }
  }
  return { next, fresh, stale };
}

export function updateBaseline(next: Baseline, file = baselinePath) {
  // Re-read at write time so a second hook never replenishes a pruned entry.
  const current = readBaseline(file);
  for (const [path, rules] of Object.entries(current)) {
    for (const [rule, sources] of Object.entries(rules)) {
      for (const [source, count] of Object.entries(sources)) {
        const remaining = Math.min(count, next[path]?.[rule]?.[source] ?? 0);
        if (remaining) sources[source] = remaining;
        else delete sources[source];
      }
      if (!Object.keys(sources).length) delete rules[rule];
    }
    if (!Object.keys(rules).length) delete current[path];
  }
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(current, null, 2) + "\n");
  renameSync(temporary, file);
}
