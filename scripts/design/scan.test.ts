import { strict as assert } from "node:assert";
import { before, test } from "node:test";
import { type Catalog, loadCatalog } from "./catalog";
import { colorMatcher, createRules, type Rules, utilityName } from "./rules";
import { checkSource } from "./scan";

let catalog: Catalog;
let rules: Rules;
const screen = "apps/desktop/src/views/Example.tsx";
const control = "packages/ui/src/ui/example.tsx";
const scan = (text: string, file = screen) => checkSource(catalog, rules, file, text);
const codes = (text: string, file = screen) => scan(text, file).map((item) => item.rule);

before(async () => {
  catalog = await loadCatalog();
  rules = await createRules(catalog);
});

test("color recommendations are exact or within the approved OKLCH tolerance, with matching alpha", () => {
  const match = colorMatcher(catalog.design);
  assert.deepEqual(match("#fcfcfc"), ["surface-base"]);
  assert.deepEqual(match("rgb(252 252 252)"), ["surface-base"]);
  assert.deepEqual(match("#4d4d4d"), ["content-secondary"]);
  assert.deepEqual(match("#f000ff"), []);
  assert.deepEqual(match("#4d4d4d20"), []);
  const [issue] = scan('<div className="hover:bg-[#fff]" />');
  assert.equal(issue.rule, "raw-color");
  assert.match(issue.message, /按用途选择/);
  for (const role of match("#ffffff")) assert.ok(issue.message.includes(role));
  assert.match(scan('<div className="bg-[#fcfcfc]"/>')[0].message, /bg-surface-base/);
});

test("every component and compound part rejects visual overrides in product code", () => {
  for (const name of catalog.components.keys()) {
    const [issue] = scan(`<${name} className="mt-2 w-full px-8" />`);
    assert.equal(issue?.rule, "no-restyle", name);
    assert.equal(issue.source, "px-8");
    assert.ok(issue.message.includes(name));
  }
  assert.equal(utilityName("[&>svg:not(:first-child)]:hover:!text-body"), "text-body");
  assert.deepEqual(scan('<Button className="mx-auto shrink-0 md:w-full" style={{width: 240}}/>'), []);
});

test("aliases, cn, conditionals, templates and style object spreads retain caller restrictions", () => {
  const result = scan([
    'import { Button as Save } from "@sololab/ui";',
    'const shape = { margin: 12, borderRadius: 2 };',
    'const extra = "hover:h-12";',
    '<Save className={cn(active && extra, open ? "flex-1" : "text-ui", `mx-2 ${active && "p-3"}`)}',
    '  style={{ ...shape, padding: 4 }} />',
  ].join("\n"));
  assert.deepEqual(result.map((item) => item.source), ["borderRadius: 2", "hover:h-12", "text-ui", "p-3", "padding: 4"]);
  assert.ok(result.every((item) => item.rule === "no-restyle" && item.message.includes("size")));
  assert.equal(result[1].line, 3);
  assert.deepEqual(codes('<UI.DialogContent className="rounded-card" />'), ["no-restyle"]);
});

test("raw elements, restyling and arbitrary values are scoped, colors apply everywhere", () => {
  const snippet = '<button className="px-[15px] hover:bg-blue-500/80" />';
  assert.deepEqual(codes(snippet), ["raw-element", "arbitrary-value", "palette-color"]);
  assert.deepEqual(codes(snippet, control), ["palette-color"]);
  assert.deepEqual(codes('<Button className="p-[17px]" style={{padding: 8}}/>', control), []);
  assert.deepEqual(codes('<Button className="text-[#fcfcfd]" />'), ["raw-color"]);
  assert.deepEqual(codes('<div className="dark:bg-white data-[state=open]:bg-hover" />'), ["palette-color"]);
  assert.deepEqual(codes('<div className={cn({"bg-black": dark})}/>'), ["palette-color"]);
});

test("unknown and deprecated variables, Tailwind utilities and CSS are checked against the same theme", () => {
  const result = scan('<div className="bg-oreo-base/80 text-foreground rounded-md bg-forgotten text-sm rounded-missing" />');
  assert.deepEqual(result.map((x) => x.rule), [
    "deprecated-token", "deprecated-token", "deprecated-token", "unknown-token", "unknown-token", "unknown-token",
  ]);
  assert.match(result[0].message, /bg-surface-base\/80/);
  assert.deepEqual(codes('token("--oreo-bg-base"); s.getPropertyValue("--color-unknown")'), ["deprecated-token", "unknown-token"]);
  assert.deepEqual(codes('<div style={{background: "var(--color-not-a-role)"}}/>'), ["unknown-token"]);
  assert.deepEqual(codes('const x = "hover:bg-yellow-600";'), ["palette-color"]);
  assert.deepEqual(codes(`.box {
    @apply bg-surface-panel text-gray-700;
    --local: 3px;
    margin: var(--local);
    color: var(--color-error);
    border-color: var(--oreo-border-default);
    background: hsl(212 30% 80%);
    fill: white;
    stroke: oklch(0.70 0.13 221);
  }`, "styles.css"), ["palette-color", "unknown-token", "deprecated-token", "raw-color", "raw-color", "raw-color"]);
});

test("limits count Unicode characters and matching prop values in one file, independently", () => {
  const custom = new Map(catalog.components);
  const button = custom.get("Button")!;
  custom.set("Button", { ...button, limits: { maxLabelChars: 2, maxPerView: { prop: "variant", value: "default", max: 1 } } });
  const check = (code: string) => checkSource({ ...catalog, components: custom }, rules, screen, code);
  const result = check(`<>
    <Button variant="default">🛠好</Button>
    <Button variant="ghost">{"更改设置"}</Button>
    <Button variant={"default"}>{title}</Button>
  </>`);
  assert.deepEqual(result.map(({ rule, line }) => [rule, line]), [["max-label-chars", 3], ["max-per-view", 4]]);
  assert.deepEqual(check('<Button variant="default">确定</Button>'), []);
});

test("comments, local variables, content examples and variant selectors do not trigger style errors", () => {
  assert.deepEqual(scan(`// <button className="bg-red-100" />
    const csp = "font-src data:";
    const view = <div style={{ "--row-offset": "12px", top: "var(--row-offset)" }}
      className="[&>svg]:size-icon-sm data-[state=open]:bg-hover z-(--z-modal)">#abc</div>;
    throw Error("例如 { brand: '#285cf6' }");
  `), []);
});

test("static props spreads and explicit children get the same checks as direct attributes", () => {
  assert.deepEqual(codes(`const visual = { className: "h-6", style: { padding: 4 } } as const;
    const props = { ...visual, disabled: false };
    <Button {...props} children="一二三四五六七八九十一二三四五六七八九十一二三四五" />`),
    ["no-restyle", "no-restyle", "max-label-chars"]);
  assert.deepEqual(codes('<div className="font-ui-sans font-medium font-mono" />'), ["deprecated-token"]);
});

test("documented examples always satisfy the same contracts as real screens", () => {
  for (const meta of new Set(catalog.components.values())) {
    assert.deepEqual(scan(meta.example), [], meta.component);
  }
});
