import test from "node:test";
import assert from "node:assert/strict";
import { CanvasTools, chatPrompt, framePreview, needsPreviewChoice, readFrames, writeFrames } from "../src/views/canvas/model.ts";

function setup() {
  const tools = new CanvasTools();
  const context = {
    sessionId: "chat", workspaceId: "project", busy: false, frames: [], writes: 0,
    commit(frames, id) {
      this.frames = frames;
      this.selected = frames.find((item) => item.id === id);
      this.writes++;
      tools.changed();
    },
  };
  const call = (name, args = {}, extra = {}) => tools.run({
    name, args, id: "host", sessionId: "chat", workspaceId: "project", deadline: Date.now() + 10000, ...extra,
  }, context);
  return { tools, context, call };
}

const batch = {
  requestId: "build",
  pages: [{ name: "A", html: "<button>Go</button>" }, { name: "B", html: "<span>B</span>", width: 720 }],
};

test("MCP initializers run on the visible canvas without giving the page input or same-origin access", () => {
  const { call, context } = setup();
  const html = '<main></main><script>document.querySelector("main").textContent="ready"</script>';
  const { revision, frames } = call("frame_create", {
    requestId: "init", pages: [{ name: "A", html }, { name: "B", html }],
  });
  for (const frame of readFrames(JSON.stringify({ version: 1, frames: context.frames }))) {
    assert.equal(needsPreviewChoice(frame), false);
    const preview = framePreview(frame, true, false);
    assert.equal(preview.sandbox, "allow-scripts");
    assert.match(preview.srcDoc, /default-src 'none'.*form-action 'none'.*script-src 'unsafe-inline'/);
    assert.ok(preview.srcDoc.endsWith(html));
    assert.equal(preview.inert, true);
    assert.equal(preview.tabIndex, -1);
    assert.equal(framePreview(frame, true, true).inert, false);
    assert.equal(framePreview(frame, false, false).sandbox, "");
  }
  call("frame_update", { requestId: "update", frameId: frames[0].id, expectedRevision: revision, html: html + "!" });
  assert.equal(framePreview(context.frames[0], true, false).sandbox, "allow-scripts");
});

test("legacy and imported pages require a choice and MCP cannot override a disabled preview", () => {
  const { call, context, tools } = setup();
  call("frame_create", batch);
  const frame = context.frames[0];
  delete frame.previewScripts;
  assert.equal(needsPreviewChoice(frame), false);
  frame.html = "<SCRIPT>init()</SCRIPT>";
  assert.equal(needsPreviewChoice(frame), true);
  assert.equal(framePreview(frame, true, false).sandbox, "");
  assert.equal(framePreview(frame, true, true).sandbox, "allow-scripts");
  frame.previewScripts = false;
  assert.equal(needsPreviewChoice(frame), false);
  const args = { requestId: "change", frameId: frame.id, expectedRevision: tools.revision, html: "<body onload='init()'>" };
  assert.throws(() => call("frame_update", { ...args, previewScripts: true }), /Invalid/);
  call("frame_update", args);
  assert.match(framePreview(context.frames[0], true, false).srcDoc, /script-src 'none'/);
  assert.throws(() => readFrames(JSON.stringify({ version: 1, frames: [{ ...frame, previewScripts: "true" }] })));
});

test("create commits all pages once; retry cannot duplicate frames or overwrite a manual edit", () => {
  const { context, call, tools } = setup();
  const before = call("canvas_list");
  const result = call("frame_create", batch);
  assert.notEqual(result.revision, before.revision);
  assert.equal(result.frames.length, 2);
  assert.equal(result.frames[1].width, 720);
  assert.ok(result.frames[0].x + result.frames[0].width < result.frames[1].x);
  assert.equal(call("canvas_list").selectedFrameId, result.frames[1].id);
  tools.changed();
  assert.deepEqual(call("frame_create", batch), result);
  assert.equal(context.writes, 1);
  assert.throws(() => call("frame_create", { ...batch, pages: batch.pages.slice(1) }), /reused/);
});

test("partial update checks revision, preserves position and returns a readable result", () => {
  const { call, tools, context } = setup();
  const { frames, revision } = call("frame_create", batch);
  const frameId = frames[1].id;
  const update = { frameId, expectedRevision: revision, requestId: "edit", name: "new" };
  tools.changed();
  assert.throws(() => call("frame_update", update), /conflict/);
  const current = call("frame_read", { frameId });
  const result = call("frame_update", { ...update, expectedRevision: current.revision });
  assert.equal(context.writes, 2);
  assert.deepEqual(call("frame_read", { frameId }), {
    revision: result.revision, frame: { ...current.frame, name: "new" },
  });
});

test("scope, expiry, busy state and invalid page block the entire operation", () => {
  const { context, call } = setup();
  for (const change of [{ sessionId: "other" }, { workspaceId: null }, { deadline: 1 }]) {
    assert.throws(() => call("canvas_list", {}, change));
    assert.throws(() => call("frame_create", batch, change));
  }
  for (const page of [{ name: "A" }, { ...batch.pages[0], width: 0 }, { ...batch.pages[0], path: "out" }]) {
    assert.throws(() => call("frame_create", { ...batch, pages: [batch.pages[0], page] }));
  }
  context.busy = true;
  assert.throws(() => call("frame_create", batch), /busy/);
  assert.equal(context.writes, 0);
});

test("element edits require the original selection as well as the canvas revision", () => {
  const { call, context } = setup();
  const { frames, revision } = call("frame_create", batch);
  const update = { frameId: frames[1].id, requestId: "style", elementId: 0,
    expectedRevision: revision, styles: { color: "red" } };
  assert.throws(() => call("element_update", update), /Selection/);
  context.element = { info: { id: 0 }, edit: ({ color }) => '<span style="color:' + color + '">B</span>' };
  assert.equal(call("canvas_list").selectedElement.id, 0);
  assert.throws(() => call("element_update", { ...update, elementId: 1 }), /Selection/);
  call("element_update", update);
  assert.equal(context.frames[1].html, '<span style="color:red">B</span>');
  assert.equal(context.frames[0].html, batch.pages[0].html);
});

test("a failed save never records a successful request or advances the revision", () => {
  const { call, context, tools } = setup();
  const original = context.commit;
  const revision = tools.revision;
  context.commit = () => { throw new Error("quota"); };
  assert.throws(() => call("frame_create", batch), /quota/);
  assert.equal(tools.revision, revision);
  context.commit = original;
  call("frame_create", batch);
  assert.equal(context.writes, 1);
});

function reactFrame() {
  const source = { entry: "src/Button.tsx", exportName: "Button", css: "", appDir: "", provider: "" };
  const bundle = { js: 'console.log("bundle </script>")', styles: "/* </style> */", sources: { [source.entry]: "digest" } };
  return {
    id: "button", x: 0, y: 0, width: 390, height: 320, html: "", name: "Button",
    react: { source, props: { children: "Save" }, theme: "light", centered: true, bundle },
  };
}

test("MCP variants reuse React code without exposing or replacing the build", () => {
  const { call, context, tools } = setup();
  const original = reactFrame();
  context.frames = [original];
  const args = { frameId: original.id, requestId: "change", expectedRevision: tools.revision };
  assert.equal(call("canvas_list").frames[0].kind, "react");
  const result = call("frame_read", { frameId: original.id });
  assert.equal(result.frame.source.entry, original.react.source.entry);
  assert.ok(!JSON.stringify(result).includes("bundle"));
  for (const invalid of [{ props: [] }, { props: null }, { theme: "night" }, { source: {} }, { html: "<p>" }, { duplicate: 1 }]) {
    assert.throws(() => call("frame_update", { ...args, ...invalid }));
  }
  const update = { ...args, props: { children: "Cancel" }, duplicate: true, theme: "dark" };
  const copy = call("frame_update", update);
  assert.deepEqual(call("frame_update", update), copy);
  assert.equal(context.frames.length, 2);
  assert.equal(original.react.props.children, "Save");
  assert.equal(context.selected.react.theme, "dark");
  assert.equal(context.selected.react.props.children, "Cancel");
  assert.equal(context.selected.react.bundle, original.react.bundle);
  assert.notEqual(context.selected.id, original.id);
  assert.throws(() => call("frame_update", { ...update, requestId: "stale" }), /conflict/);
});

test("React canvas storage deduplicates compiled variants and rejects broken references", () => {
  const original = reactFrame();
  const frames = [original, { ...original, id: "other" }];
  const saved = writeFrames(frames);
  assert.equal(JSON.parse(saved).bundles.length, 1);
  const restored = readFrames(saved);
  assert.deepEqual(restored, frames);
  assert.equal(restored[0].react.bundle, restored[1].react.bundle);
  assert.throws(() => readFrames(JSON.stringify({ ...JSON.parse(saved), bundles: [] })));
  assert.throws(() => readFrames(saved.replace('"theme":"light"', '"theme":"unknown"')));
  assert.ok(!chatPrompt(original).includes("bundle"));
});

test("React props and generated assets cannot close their enclosing document tags", () => {
  const original = reactFrame();
  original.react.props = { children: "</script><script>unintended()</script>" };
  const preview = framePreview(original, true, false);
  assert.equal(preview.sandbox, "allow-scripts");
  assert.equal(preview.inert, true);
  assert.equal(preview.srcDoc.match(/<\/script>/gi).length, 3);
  assert.equal(preview.srcDoc.match(/<\/style>/gi).length, 2);
  const raw = preview.srcDoc.match(/id="preview-props">(.+?)<\/script>/)[1];
  assert.deepEqual(JSON.parse(raw), original.react.props);
  assert.equal(framePreview(original, true, true).inert, false);
  assert.doesNotMatch(framePreview(original, false, false).srcDoc, /bundle/);
});

test("React inspection is visible to the agent but cannot use HTML source edits", () => {
  const { context, tools, call } = setup();
  const frame = reactFrame();
  context.frames = [frame];
  context.selected = frame;
  context.element = { info: { id: 5, instance: 5, readOnly: true, kind: "react",
    source: { file: frame.react.source.entry, line: 8, column: 3, count: 2, occurrence: 1 } } };
  assert.deepEqual(call("canvas_list").selectedElement, context.element.info);
  assert.throws(() => call("element_update", {
    frameId: frame.id, elementId: 5, requestId: "style", expectedRevision: tools.revision, styles: { color: "red" },
  }), /read-only/);
  assert.equal(context.writes, 0);
});

test("MCP exposes current canvas and checks prototype links and revision before writing", () => {
  const { call, context } = setup();
  context.board = { id: "main", name: "Product", tokens: { "--brand": "#fff" } };
  const { frames, revision } = call("frame_create", batch);
  assert.deepEqual(call("canvas_list").canvas, context.board);
  const args = { requestId: "connect", frameId: frames[0].id, expectedRevision: revision };
  const link = { selector: "#done", trigger: "hash", transition: "fade", target: frames[1].id };
  for (const invalid of [{ target: frames[0].id }, { target: "absent" }, { selector: "/path" },
    { selector: "" }, { trigger: "run" }, { transition: "invalid" }, { script: "unexpected" }]) {
    assert.throws(() => call("frame_update", { ...args, links: [{ ...link, ...invalid }] }), /Invalid prototype/);
  }
  assert.throws(() => call("frame_update", { ...args, route: "https://example.com" }), /hash route/);
  assert.equal(context.writes, 1);
  const result = call("frame_update", { ...args, route: "#start", links: [link] });
  assert.deepEqual(result.frames[0].links, [link]);
  assert.equal(call("frame_read", { frameId: args.frameId }).frame.route, "#start");
  assert.throws(() => call("frame_update", { ...args, requestId: "stale", links: [] }));
  assert.equal(context.writes, 2);
});

test("MCP guards bulk creation and can link, duplicate and fork states", () => {
  const { call, tools, context } = setup();
  const expectedRevision = tools.revision;
  tools.changed();
  assert.throws(() => call("frame_create", { ...batch, expectedRevision }), /conflict/);
  const { frames } = call("frame_create", { ...batch, expectedRevision: tools.revision });
  const update = (requestId, frameId, extra) =>
    call("frame_update", { requestId, frameId, expectedRevision: tools.revision, ...extra }).frames[0];
  const source = frames[0].id;
  assert.throws(() => update("bad", source, { state: "share", html: "other" }));
  assert.throws(() => update("bad", source, { state: "share", duplicate: true }));
  const state = update("link", source, { state: "share", width: 800, route: "#/details" });
  assert.ok(state.shareId);
  assert.equal(context.frames[0].shareId, state.shareId);
  assert.equal(context.frames[0].route, undefined);
  assert.equal(context.frames[2].route, "#/details");
  const copy = update("copy", state.id, { duplicate: true });
  assert.equal(copy.shareId, undefined);
  assert.equal(update("fork", state.id, { state: "fork" }).shareId, undefined);
  assert.equal(context.frames.length, 4);
});
