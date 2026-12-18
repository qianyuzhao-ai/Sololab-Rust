import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { appendPages, defaultPage, readFrames, writeFrames } from "../src/views/canvas/model.ts";
import { prototypeScript, shareChanges } from "../src/views/canvas/prototype.ts";

const page = { ...defaultPage, name: "Start", html: "<button>Go</button>", shareId: "group" };
const link = { trigger: "click", selector: "button", target: "next", transition: "slide" };

test("shared HTML survives reload, detaching and deleting a target preserve independent content", () => {
  const pages = appendPages([], [page, { ...page, route: "#detail" }, { ...page, shareId: undefined }]);
  pages[1].links = [{ ...link, target: pages[0].id }];
  const before = readFrames(writeFrames(pages));
  const after = shareChanges(before, [{ ...before[0], html: "new" }, before[1], before[2]]);
  assert.equal(after[1].html, "new");
  assert.equal(after[1].route, "#detail");
  assert.deepEqual(after[1].links, pages[1].links);
  assert.equal(after[2].html, page.html);
  const detached = shareChanges(after, [after[0], { ...after[1], shareId: undefined }, after[2]]);
  const independent = shareChanges(detached, [{ ...detached[0], html: "changed" }, ...detached.slice(1)]);
  assert.equal(independent[1].html, "new");
  assert.deepEqual(shareChanges(independent, independent.slice(1))[0].links, []);
  assert.equal(independent[1].links.length, 1);
});

test("shared React drafts and rebuilds keep personal dimensions, props and theme", () => {
  const bundle = { js: "mount()", styles: "", sources: { "View.tsx": "hash" } };
  const source = { entry: "View.tsx", exportName: "default", appDir: "", css: "", provider: "" };
  const react = { source, bundle, props: {}, centered: false, theme: "light" };
  const state = { ...page, html: "", react };
  const other = { ...state, width: 640, react: { ...react, theme: "dark", props: { open: true } } };
  const before = readFrames(writeFrames(appendPages([], [state, other])));
  const edits = [{ file: "View.tsx", line: 2, column: 1, styles: { color: "red" }, target: "jsx" }];
  const after = shareChanges(before, [{ ...before[0], react: { ...before[0].react, edits } }, before[1]]);
  assert.deepEqual(after[1].react.edits, edits);
  assert.equal(after[1].width, 640);
  assert.equal(after[1].react.theme, "dark");
  assert.deepEqual(after[1].react.props, { open: true });
  const next = { ...after[1].react, edits: [], bundle: { ...bundle, styles: "button{color:red}" } };
  const synced = shareChanges(after, [after[0], { ...after[1], react: next }]);
  assert.equal(synced[0].react.bundle, next.bundle);
  assert.deepEqual(synced[0].react.edits, []);
  assert.equal(synced[0].react.theme, "light");
  assert.equal(JSON.parse(writeFrames(synced)).bundles.length, 1);
});

test("starting hash does not navigate, later hash changes send only the matching link index", () => {
  const script = prototypeScript({ route: "#start", links: [
    { ...link, trigger: "hash", selector: "#start" },
    { ...link, trigger: "hash", selector: "#done" },
    { ...link, selector: "</script>" },
  ] });
  assert.equal(script.match(/<\/script>/g).length, 1);
  const handlers = {};
  const sent = [];
  const location = { hash: "", href: "about:srcdoc" };
  runInNewContext(script.slice(8, -9), {
    URL, location, addEventListener(name, handler) { handlers[name] = handler; },
    parent: { postMessage(data) { sent.push({ ...data }); } },
  });
  assert.equal(location.hash, "#start");
  const change = (hash) => handlers.hashchange({
    type: "hashchange", newURL: location.href + hash, preventDefault() {}, stopImmediatePropagation() {},
  });
  change("#start");
  assert.equal(sent.length, 0);
  change("#done");
  assert.deepEqual(sent, [{ type: "sololab-prototype", index: 1 }]);
});
