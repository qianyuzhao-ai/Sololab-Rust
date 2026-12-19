import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stringify } from "yaml";
import { cn } from "../../packages/ui/src/lib/utils";
import { cssPath, generateTheme, readDesign, resolveColors, swiftPath } from "./theme";

const design = readDesign();

test("all published themes are reproducible, including the native palette", () => {
  const output = generateTheme(design);
  for (const [path, code] of Object.entries(output)) {
    assert.equal(readFileSync(path, "utf8"), code, `Regenerate ${path} with pnpm ds:theme`);
  }
  assert.match(output[cssPath], /:root\[data-theme="dark"\]/);
  assert.match(output[swiftPath], /static let dark = SoloLabTheme/);
  const updated = structuredClone(design);
  updated.typography.ui.fontSize = "15px";
  updated.motion.pane.duration = "325ms";
  const native = generateTheme(updated)[swiftPath];
  assert.match(native, /fontUI: CGFloat = 15/);
  assert.match(native, /paneDuration: TimeInterval = 0\.325/);
  assert.notEqual(resolveColors(design, "light")["surface-base"], resolveColors(design, "dark")["surface-base"]);
});

test("a missing reference, mode or alias cannot silently ship", () => {
  const invalid = structuredClone(design);
  invalid.colors.light["surface-base"] = "{colors.scale.missing}";
  assert.throws(() => generateTheme(invalid), /surface-base/);
  delete invalid.colors.light["surface-base"];
  assert.throws(() => readDesign(`---\n${stringify(invalid)}---\n`), /missing light.surface-base/);
  const alias = structuredClone(design);
  alias["x-sololab"].deprecated["oreo-bg-base"] = "color-missing";
  assert.throws(() => generateTheme(alias), /unknown --color-missing/);
});

test("contrast is checked in both modes even when light mode is unchanged", () => {
  const invalid = structuredClone(design);
  invalid.colors.dark["content-primary"] = invalid.colors.dark["surface-panel"];
  assert.throws(() => readDesign(`---\n${stringify(invalid)}---\n`), /dark content-primary .*contrast/);
});

test("Tailwind merging keeps typography separate from color", () => {
  assert.equal(cn("text-ui text-content-secondary", "text-body"), "text-content-secondary text-body");
  assert.equal(cn("rounded-oreo-control rounded-panel rounded-compact"), "rounded-compact");
  assert.equal(cn("shadow-panel shadow-overlay"), "shadow-overlay");
  assert.equal(cn("h-control-md h-7"), "h-7");
});
