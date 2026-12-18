import test from "node:test";
import assert from "node:assert/strict";
import { proposals, targets } from "../src/views/canvas/reactPatch.ts";

function fixture(jsx, other = {}) {
  const file = "src/Test.tsx";
  const texts = { [file]: jsx, ...other };
  const styles = { "border-radius": "12px", color: "var(--accent)" };
  const line = jsx.split("\n").length;
  const column = jsx.split("\n").at(-1).indexOf("<") + 1;
  return { bundle: { texts, sources: { [file]: "hash" } }, edits: [{ file, line, column, styles, target: "jsx" }] };
}
test("JSX minimal changes retain unrelated expressions, spread values and CSS variables", () => {
  const preview = fixture('export const A = () => <div style={{ margin: n, color: "red" }} />');
  assert.match(proposals(preview)[0].proposed, /margin: n, color: "var\(--accent\)", borderRadius: "12px"/);
  const spread = fixture('const A = props => <button {...props}>Hello</button>');
  assert.match(proposals(spread)[0].proposed, /style=\{\{ \.\.\.props.style, borderRadius/);
  assert.throws(() => proposals(fixture("const A = () => <span style={style} />")), /动态/);
  assert.throws(() => proposals(fixture("const A = () => <span style={{color: getColor()}} />")), /动态/);
});
test("CSS Modules and simple classes update only the chosen rule", () => {
  for (const module of [true, false]) {
    const file = module ? "src/Test.module.css" : "global.css";
    const jsx = module ? 'import s from "./Test.module.css";\nconst A = () => <button className={s.root}/>' :
      'const A = () => <button className="base root"/>';
    const preview = fixture(jsx, { [file]: "/* top */\n.root { color: red; }\n.other { margin: 0 }\n" });
    const edit = preview.edits[0];
    edit.target = targets(preview,edit).at(-1).key;
    const [change] = proposals(preview);
    assert.equal(change.file, file);
    assert.equal(change.proposed, "/* top */\n.root { color: var(--accent); border-radius: 12px; }\n.other { margin: 0 }\n");
  }
});
test("Tailwind edits retain modifiers, unrelated utilities, and font size", () => {
  const preview = fixture('const A = () => <button className="rounded-sm text-sm text-red-500 hover:text-red-600"/>', { "theme.css": '@import "tailwindcss";' });
  preview.edits[0].target = "tailwind";
  assert.equal(proposals(preview)[0].proposed,
    'const A = () => <button className="text-sm hover:text-red-600 rounded-[12px] text-[color:var(--accent)]"/>');
});

test("shared tokens require opting into a distinct destination", () => {
  const preview = fixture('export const A = () => <div className="box"/>',
    { "a.css": ":root { --fg: red; }\n.box{color:var(--fg)}" });
  const edit = preview.edits[0];
  edit.target = targets(preview,edit).find((t) => t.label.includes("--fg")).key;
  assert.throws(() => proposals(preview));
  edit.styles = { color: "blue" };
  assert.equal(proposals(preview)[0].proposed, ":root { --fg: blue; }\n.box{color:var(--fg)}");
});
