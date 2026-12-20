import assert from "node:assert/strict";
import test from "node:test";
import { browserFrames } from "../src/views/browserFrames.ts";

const frame = { seq: 7, data: "AQ==", metadata: { deviceWidth: 600 } };

function setup(t) {
  const log = [];
  let tick;
  globalThis.createImageBitmap = async () => ({ close: () => log.push("close") });
  globalThis.requestAnimationFrame = (callback) => {
    tick = callback;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => { tick = undefined; };
  t.after(() => {
    delete globalThis.createImageBitmap;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const frames = browserFrames((_, meta) => log.push(meta), (seq) => log.push(seq));
  return { frames, log, refresh: () => tick?.() };
}

test("overlap transfer with vsync and only paint the latest frame", async (t) => {
  const { frames, log, refresh } = setup(t);
  await frames.receive(frame);
  assert.deepEqual(log, [7]);
  const metadata = { deviceWidth: 720 };
  await frames.receive({ ...frame, metadata, seq: 8 });
  assert.deepEqual(log, [7, "close"]);
  refresh();
  assert.deepEqual(log, [7, "close", metadata, "close", 8]);
});

test("detach during decode or before paint releases the bitmap without a stale ACK", async (t) => {
  const { frames, log, refresh } = setup(t);
  await frames.receive(frame);
  frames.dispose();
  refresh();
  assert.deepEqual(log, [7, "close"]);
  const next = setup(t);
  const decoding = next.frames.receive(frame);
  next.frames.dispose();
  await decoding;
  next.refresh();
  assert.deepEqual(next.log, ["close"]);
});

test("a damaged frame cannot stall ACK pacing", async (t) => {
  const { frames, log } = setup(t);
  await frames.receive({ ...frame, data: "!" });
  assert.deepEqual(log, [7]);
});
