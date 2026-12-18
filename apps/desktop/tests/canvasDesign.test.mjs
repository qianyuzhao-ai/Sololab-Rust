import assert from "node:assert/strict";
import test from "node:test";
import { changeStyle, designSource, patchStyle, styleDeclarations } from "../src/views/canvas/designSource.ts";
import { properties, readBounds, readReactLayers } from "../src/views/canvas/designChannel.ts";

const parse = (html) => designSource(html, "data-test");

test("layers map nested and repeated nodes to their source, skipping scripts and synthetic nodes", () => {
  const markup = '<style>p{color:red}</style>\n<main><button>同名</button><button>同名</button></main>';
  const html = markup + '<script>let a = "<button></button>"</script>';
  const { layers, template } = parse(html);
  assert.deepEqual(layers.map((item) => [item.tag, item.parent, item.depth, item.line]), [
    ["main", null, 0, 2], ["button", 0, 1, 2], ["button", 0, 1, 2],
  ]);
  assert.ok(layers[2].column > layers[1].column);
  const modified = patchStyle(html, layers[2], changeStyle(layers[2], "border-radius", "20px"));
  assert.equal(modified, html.replace("</button><button>", '</button><button style="border-radius: 20px">'));
  assert.equal(parse(modified).template, template);
  assert.equal(patchStyle(modified, parse(modified).layers[2], null), html);
});

test("an edit preserves CSS comments, custom properties, quoted values, important and source outside style", () => {
  const html = "<div id='a' style='--text: &quot;x&amp;y;&quot;; /* note */ COLOR: red !important; color: blue;' hidden>x</div>";
  const { layers, template } = parse(html);
  const next = patchStyle(html, layers[0], changeStyle(layers[0], "color", "#505050"));
  assert.equal(parse(next).template, template);
  assert.ok(next.startsWith("<div id='a' "));
  assert.ok(next.endsWith(" hidden>x</div>"));
  assert.equal(parse(next).layers[0].style, layers[0].style.replace("red", "#505050"));
  assert.equal(changeStyle(layers[0], "color", ""), '--text: "x&y;"; /* note */');
});

test("unparseable style and nested CSS rules cannot be written through the property panel", () => {
  assert.throws(() => styleDeclarations("color: rgb("));
  assert.throws(() => styleDeclarations("body { padding: 0 }"));
});

test("sandbox reports only select known layer IDs with finite dimensions and matching style values", () => {
  const box = { id: 0, x: -12.5, y: 12, width: 90, height: 50 };
  const selection = { ...box, values: properties.map(() => "16px") };
  const data = { type: "bounds", hover: box, selection };
  assert.equal(readBounds(data, 1).selection.computed.width, "16px");
  assert.equal(readBounds(data, 0), null);
  assert.equal(readBounds({ ...data, type: "edit" }, 1), null);
  assert.equal(readBounds({ ...data, hover: { ...box, x: Infinity } }, 1), null);
  assert.equal(readBounds({ ...data, selection: { ...selection, values: [] } }, 1), null);
  assert.equal(readBounds(null, 1), null);
});

test("React instances at the same JSX location keep distinct identities and reflect DOM order", () => {
  const sources = { "src/List.tsx": "hash", "src/Child.tsx": "hash" };
  const item = { tag: "button", label: "Save", instance: 7, depth: 0, source: ["src/List.tsx", 10, 5] };
  const raw = [
    item, { ...item, instance: 10, depth: 1, source: ["src/Child.tsx", 10, 5] },
    { ...item, instance: 5 }, { ...item, instance: 11, source: ["src/List.tsx", 10, 19] },
  ];
  const layers = readReactLayers(raw, sources);
  assert.deepEqual(layers.map((layer) => [layer.instance, layer.source.occurrence, layer.source.count]),
    [[7, 1, 2], [10, 1, 1], [5, 2, 2], [11, 1, 1]]);
  const reordered = readReactLayers([raw[2], item], sources);
  assert.equal(reordered[0].source.occurrence, 1);
  assert.equal(reordered[0].instance, 5);
});

test("React layer reports reject invalid identities and omit unverified JSX references", () => {
  const sources = { "src/List.tsx": "hash" };
  const item = { tag: "div", instance: 1, depth: 0, label: "title" };
  for (const source of [null, ["__proto__", 1, 2], ["../other.tsx", 1, 1],
    ["src/List.tsx", Infinity, 7], ["src/List.tsx", 1, -1]]) {
    assert.equal(readReactLayers([{ ...item, source }], sources)[0].source, null);
  }
  for (const invalid of [{ instance: 0 }, { label: "a".repeat(81) }, { depth: 1 }, { tag: "<iframe>" }]) {
    assert.equal(readReactLayers([{ ...item, ...invalid }], sources), null);
  }
  assert.equal(readReactLayers([item, item], sources), null);
  assert.equal(readReactLayers(new Array(1501), sources), null);
});
