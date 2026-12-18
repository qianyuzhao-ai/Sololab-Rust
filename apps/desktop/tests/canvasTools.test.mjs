import test from "node:test";
import assert from "node:assert/strict";
import { CanvasTools, framePreview, needsPreviewChoice, readFrames } from "../src/views/canvas/model.ts";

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
