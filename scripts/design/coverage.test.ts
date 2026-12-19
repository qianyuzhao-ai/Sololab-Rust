import { strict as assert } from "node:assert";
import { test } from "node:test";
import { type Catalog, type ComponentMeta } from "./catalog";
import { galleryCoverage } from "./coverage";
import { readDesign } from "./theme";
import { dialogMeta } from "../../packages/ui/src/ui/dialog.meta";
import { buttonMeta } from "../../packages/ui/src/ui/button.meta";

const design = readDesign();
const { gallery, componentDirs } = design["x-sololab"];
const components = new Map<string, ComponentMeta>([
  ["DialogContent", dialogMeta], ["DialogOverlay", dialogMeta], ["Button", buttonMeta],
]);
const control = componentDirs[0] + "/dialog.tsx";
const page = gallery + "/Overlays.tsx";
const catalog: Catalog = {
  design, files: [control, page], generated: {}, components, replaces: new Map(),
};

function check(example: string, extra = "") {
  const body = `
    import { CircleIcon } from "lucide-react";
    export { CircleIcon };
    export function DialogContent() { return <><DialogOverlay /><Button /></> }
    export function DialogOverlay() { return <div /> }
    ${extra}`;
  return galleryCoverage(catalog, (file) => file === page ? example : body);
}

test("gallery requires a real import in JSX and follows only the owning control's rendered parts", () => {
  const code = 'import { DialogContent as Modal, Button } from "@sololab/ui"; const demo = <Modal />;';
  assert.deepEqual(check(code).map((entry) => entry.source), ["Button"]);
  assert.deepEqual(check(code + "const save = <Button />;"), []);
  assert.deepEqual(check('import * as UI from "@sololab/ui"; const demo = <UI.DialogContent><UI.Button /></UI.DialogContent>;'), []);
  for (const example of [
    'import type { Button } from "@sololab/ui"; const save = <Button />;',
    'import { Button } from "./copy"; const save = <Button />;',
    'import { Button } from "@sololab/ui"; // <Button />',
  ]) {
    assert.equal(check(example).length, components.size);
  }
});

test("a new public control in an existing module cannot escape metadata and gallery checks", () => {
  const code = 'import { DialogContent, Button } from "@sololab/ui"; const demo = <DialogContent><Button /></DialogContent>;';
  const issues = check(code, 'export const ExtraField = () => <input />;');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].source, "ExtraField");
  assert.equal(issues[0].rule, "component-meta");
});
