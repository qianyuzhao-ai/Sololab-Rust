import test from "node:test";
import assert from "node:assert/strict";
import {
  changeStyles, designSource, insertLayer, moveLayer, replaceText,
} from "../src/views/canvas/designSource.ts";
import { dragOffsets, pinChanges, pinMode, snapAxis } from "../src/views/canvas/layout.ts";
import { readBounds, properties } from "../src/views/canvas/designChannel.ts";

function layers(html) {
  return designSource(html, "data-test").layers;
}

test("moving a container keeps its nested markup and returns the new selection", () => {
  const html = '<main><div class="card"><b>1</b></div><p>2</p></main>';
  const nodes = layers(html);
  const next = moveLayer(html, nodes, nodes[1], nodes[3], "after");
  assert.equal(next.html, '<main><p>2</p><div class="card"><b>1</b></div></main>');
  assert.equal(next.focus, 2);
  const moved = layers(next.html);
  assert.equal(moveLayer(next.html, moved, moved[2], moved[1], "before").html, html);
});

test("dropping into another container changes only the intended parent", () => {
  const html = '<div><button onclick="run()">A</button></div><section></section>';
  const nodes = layers(html);
  const next = moveLayer(html, nodes, nodes[1], nodes[2], "inside");
  assert.equal(next.html, '<div></div><section><button onclick="run()">A</button></section>');
  assert.equal(next.focus, 2);
  assert.equal(layers(next.html)[next.focus].parent, 1);
});

test("rejects cycles, missing end tags, and moves that break the HTML tree", () => {
  const html = "<div><section></section></div><button><span>X</span></button><button>B</button><p>unfinished";
  const nodes = layers(html);
  assert.equal(moveLayer(html, nodes, nodes[0], nodes[1], "inside"), null);
  assert.equal(moveLayer(html, nodes, nodes[5], nodes[0], "before"), null);
  assert.equal(moveLayer(html, nodes, nodes[4], nodes[3], "after"), null);
  const nested = "<form><div></div></form><form>2</form>";
  const forms = layers(nested);
  assert.equal(moveLayer(nested, forms, forms[2], forms[1], "inside"), null);
});

test("insertion and text edits preserve siblings and escape user content", () => {
  const html = '<article><b>1 > 0</b></article>';
  const [root, bold] = layers(html);
  assert.equal(replaceText(html, root, "x"), null);
  assert.equal(replaceText(html, bold, "<a>&").html, "<article><b>&lt;a&gt;&amp;</b></article>");
  const next = insertLayer(html, root, "button");
  assert.equal(next.focus, 2);
  assert.equal(layers(next.html)[next.focus].tag, "button");
  assert.equal(insertLayer(html, bold, "text"), null);
});

test("pin changes preserve current size and update opposing offsets in one edit", () => {
  const pick = { computed: { left: "10px", right: "30px", width: "100px", top: "0px", bottom: "30px" } };
  const values = pinChanges("horizontal", "end", pick);
  assert.deepEqual(values, { left: "auto", right: "30px", width: "100px" });
  assert.equal(pinMode("horizontal", values), "end");
  assert.deepEqual(dragOffsets(pick, values, 20, 0), { left: "auto", right: "10px" });
  const stretch = pinChanges("horizontal", "stretch", pick);
  assert.equal(stretch.width, "auto");
  assert.deepEqual(dragOffsets(pick, stretch, -3, 0), { left: "7px", right: "33px" });
  const style = changeStyles({ style: "color: red; left: 10px !important;" }, values);
  assert.equal(style, "color: red; left: auto !important; right: 30px; width: 100px;");
});

test("snapping uses screen tolerance and ignores a stationary axis", () => {
  assert.deepEqual(snapAxis(0, 30, 12, [50], 0.5), { delta: 20, line: 50 });
  assert.equal(snapAxis(0, 30, 12, [50], 1).delta, 12);
  assert.equal(snapAxis(0, 30, 0, [31], 1).delta, 0);
});

test("rejects unbounded or malformed alignment guides", () => {
  const selection = {
    id: 0, width: 20, height: 10, x: 10, y: 0,
    values: properties.map(() => "auto"),
    guides: { xs: [1], ys: [2] },
  };
  const report = { type: "bounds", selection, hover: null };
  assert.deepEqual(readBounds(report, 1).selection.guides, selection.guides);
  selection.guides.ys = [Infinity];
  assert.equal(readBounds(report, 1), null);
  selection.guides.xs = Array(350).fill(1);
  selection.guides.ys = [];
  assert.equal(readBounds(report, 1), null);
});
