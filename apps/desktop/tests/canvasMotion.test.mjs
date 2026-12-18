import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { framePreview } from "../src/views/canvas/model.ts";

const runtime = readFileSync(new URL("../src/views/canvas/stillPreview.js", import.meta.url), "utf8");

test("overview disables motion before the original document without changing the live page", () => {
  const frame = { html: "<main>Ready</main>", previewScripts: true };
  const still = framePreview(frame, true, false, "", "<script>" + runtime + "</script>");
  assert.ok(still.srcDoc.includes("animation-play-state: paused !important"));
  assert.ok(still.srcDoc.indexOf("window.setInterval") < still.srcDoc.indexOf(frame.html));
  assert.equal(still.inert, true);
  assert.equal(still.tabIndex, -1);
  const live = framePreview(frame, true, true);
  assert.doesNotMatch(live.srcDoc, /animation-play-state|window.setInterval/);
  assert.equal(live.inert, false);
  assert.equal(live.tabIndex, 0);
  const untrusted = framePreview({ ...frame, previewScripts: false }, true, false, "", runtime);
  assert.equal(untrusted.sandbox, "");
  assert.doesNotMatch(untrusted.srcDoc, /window.setInterval/);
  assert.match(untrusted.srcDoc, /transition: none/);
});

test("overview permits first paint but stops animation loops even when a canvas cannot be cloned", () => {
  const frames = [], timers = [];
  let load;
  const context = {
    Element: class {},
    document: { body: {}, addEventListener() {}, querySelector: () => ({}), querySelectorAll: () => [] },
    addEventListener(name, fn) { if (name === "load") load = fn; },
    requestAnimationFrame: (fn) => frames.push(fn),
    setTimeout: (fn) => timers.push(fn),
  };
  context.window = context;
  runInNewContext(runtime, context);
  let paints = 0;
  function draw() {
    paints++;
    context.requestAnimationFrame(draw);
  }
  context.requestAnimationFrame(draw);
  context.setInterval(assert.fail, 10);
  context.setTimeout(assert.fail, 500);
  load();
  for (const fn of frames.splice(0)) fn(0);
  for (const fn of frames.splice(0)) fn(16);
  for (const fn of timers) fn();
  assert.equal(paints, 1);
  assert.equal(frames.length, 0);
  assert.equal(context.requestAnimationFrame(draw), 0);
});
