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

test("canvas tools reject component and source-sync parameters", () => {
  const { call, context } = setup();
  const { frames, revision } = call("frame_create", batch);
  const args = { frameId: frames[0].id, expectedRevision: revision, requestId: "edit" };
  for (const extra of [{ props: {} }, { theme: "dark" }, { source: "app.tsx" }, { documentId: "doc" }, { shared: true }]) {
    assert.throws(() => call("frame_update", { ...args, html: "new", ...extra }), /Invalid canvas arguments/);
  }
  assert.equal(context.writes, 1);
  assert.deepEqual(Object.keys(JSON.parse(writeFrames(context.frames))), ["version", "frames"]);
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

test("agent pages and state copies leave room for the user's drawings without disclosing them", () => {
  const { call, context, tools } = setup();
  context.drawings = [{ id: "note", kind: "text", x: 400, y: -120, width: 150, height: 50, text: "private memo" }];
  const { frames } = call("frame_create", batch);
  assert.ok(frames[0].x > 550);
  assert.equal(frames[0].y, -120);
  assert.doesNotMatch(JSON.stringify(call("canvas_list")), /private memo|drawings/);
  assert.throws(() => call("frame_read", { frameId: "note" }), /not found/);
  const revision = tools.revision;
  context.drawings[0].x = 3000;
  tools.changed();
  const args = { frameId: frames[0].id, state: "share", requestId: "copy", expectedRevision: revision };
  assert.throws(() => call("frame_update", args), /conflict/);
  const copy = call("frame_update", { ...args, expectedRevision: tools.revision });
  assert.ok(copy.frames[0].x > 3150);
});
