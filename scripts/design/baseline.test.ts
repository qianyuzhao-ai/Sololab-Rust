import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { compareBaseline, readBaseline } from "./baseline";
import { editedPaths } from "./hook";
import { cssPath, generateTheme, readDesign } from "./theme";

const screen = "apps/desktop/src/views/A.tsx";
const other = "apps/desktop/src/views/B.tsx";
const entry = { "no-restyle": { "px-8": 1 } };
const accepted = { [screen]: entry, [other]: entry };
const issue = { file: screen, rule: "no-restyle", line: 4, source: "px-8", message: "diagnostic" };

test("a finding can move but cannot multiply, change source, or cross files", () => {
  const moved = { ...issue, line: 32 };
  const changed = { ...issue, source: "px-4" };
  const duplicate = { ...issue, line: 99 };
  const elsewhere = { ...issue, file: "C.tsx" };
  const result = compareBaseline(accepted, [moved, changed, duplicate, elsewhere]);
  assert.deepEqual(result.fresh, [changed, duplicate, elsewhere]);
  assert.equal(result.stale.length, 1);
  assert.deepEqual(compareBaseline(accepted, [], new Set([screen])).next, { [other]: entry });
  assert.deepEqual(compareBaseline(accepted, []).next, {});
});

test("hook paths handle absolute paths, working directories, renames and deletions", () => {
  assert.deepEqual(editedPaths({ tool_input: { file_path: resolve(screen) } }), new Set([screen]));
  const cwd = resolve("apps/desktop/src/views");
  const command = `*** Begin Patch
*** Update File: A.tsx
*** Move to: B.tsx
*** Delete File: Old.css
*** Add File: ../C.tsx
*** Update File: vite.config.ts
*** Add File: Notes.md
*** Add File: data.json
*** End Patch`;
  assert.deepEqual([...editedPaths({ cwd, tool_input: { command } })], [
    screen, other, "apps/desktop/src/views/Old.css", "apps/desktop/src/C.tsx",
  ]);
});

test("CLI returns hook diagnostics, shrinks only successful runs and keeps CI read-only", (t) => {
  // Exercise the real command in a minimal, disposable project. No working files are mutated.
  const root = mkdtempSync(join(tmpdir(), "sololab-ds-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const path = (name: string) => join(root, name);
  const put = (name: string, text: string) => {
    mkdirSync(dirname(path(name)), { recursive: true });
    writeFileSync(path(name), text);
  };
  const baseline = path("ds-baseline.json");
  const run = (args: string[], input?: object) => spawnSync(process.execPath,
    ["--import", "tsx", resolve("scripts/ds-validate.ts"), ...args], {
      cwd: root, encoding: "utf8", env: { ...process.env, CI: "" }, input: JSON.stringify(input),
    });
  symlinkSync(resolve("node_modules"), path("node_modules"), "junction");
  const skip = run(["--hook"], { tool_input: { file_path: "README.md" } });
  assert.equal(skip.status, 0, skip.stderr);
  cpSync("DESIGN.md", path("DESIGN.md"));
  cpSync("packages/ui/src/ui/button.meta.ts", path("packages/ui/src/ui/button.meta.ts"), { recursive: true });
  cpSync("packages/ui/src/component-meta.ts", path("packages/ui/src/component-meta.ts"));
  const generated = generateTheme(readDesign());
  for (const [name, contents] of Object.entries(generated)) put(name, contents);
  put("ds-baseline.json", JSON.stringify(accepted));
  put(screen, '<Button className="px-8" />');
  put(other, '<Button className="px-8" />');
  const example = "apps/desktop/src/kitchen-sink/Controls.tsx";
  put(example, 'import { Button } from "@sololab/ui";');
  const missing = run(["--hook"], { tool_input: { file_path: path(example) } });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /gallery-coverage .*Button/);
  put(example, 'import { Button } from "@sololab/ui"; const save = <Button>保存</Button>;');
  const clean = run(["--ci"]);
  assert.equal(clean.status, 0, clean.stderr);
  put(screen, '<Button />');
  put(other, '<Button className="px-8 px-8" />');
  const broken = run(["--hook"], { cwd: root, tool_input: {
    command: `*** Begin Patch\n*** Update File: ${screen}\n*** Update File: ${other}\n*** End Patch`,
  } });
  assert.equal(broken.status, 2, broken.stderr);
  assert.match(broken.stderr, /B.tsx:1 no-restyle .*size/);
  assert.deepEqual(readBaseline(baseline), accepted);
  const ci = run(["--ci"]);
  assert.equal(ci.status, 1);
  assert.match(ci.stderr, /stale-baseline/);
  assert.match(ci.stderr, /no-restyle/);
  assert.equal(readFileSync(baseline, "utf8"), JSON.stringify(accepted));
  const scoped = run(["--hook"], { tool_input: { file_path: path(screen) } });
  assert.equal(scoped.status, 0, scoped.stderr);
  assert.deepEqual(readBaseline(baseline), { [other]: entry });
  rmSync(path(other));
  put(cssPath, "/* out of date */");
  const drift = run([]);
  assert.equal(drift.status, 1, drift.stderr);
  assert.match(drift.stderr, /theme-drift .*pnpm ds:theme/);
  assert.deepEqual(readBaseline(baseline), { [other]: entry });
  put(cssPath, generated[cssPath]);
  const fixed = run([]);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.deepEqual(readBaseline(baseline), {});
  put(screen, '<Button className="px-8" />');
  assert.equal(run([]).status, 1);
});
