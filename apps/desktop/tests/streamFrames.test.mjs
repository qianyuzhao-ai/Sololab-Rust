import test from "node:test";
import assert from "node:assert/strict";
import { streamFrames } from "../src/stores/streamFrames.ts";

function setup(t) {
  const scheduled = new Set();
  function schedule(callback) {
    const handle = () => callback();
    scheduled.add(handle);
    return handle;
  }
  const cancel = (callback) => scheduled.delete(callback);
  globalThis.requestAnimationFrame = schedule;
  globalThis.cancelAnimationFrame = cancel;
  globalThis.window = { setTimeout: schedule, clearTimeout: cancel };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const output = [];
  return { ...streamFrames(event => output.push(event)), scheduled, output };
}

const delta = { type: "message_delta", sessionId: "s", messageId: "m", text: "一" };

test("one frame combines adjacent deltas without mutating the original", t => {
  const { push, scheduled, output } = setup(t);
  push(delta);
  push({ ...delta, text: "二" });
  assert.equal(output.length, 0);
  assert.equal(scheduled.size, 2);
  [...scheduled][0]();
  assert.deepEqual(output, [{ ...delta, text: "一二" }]);
  assert.equal(delta.text, "一");
  assert.equal(scheduled.size, 0);
});

test("different messages, sessions, thoughts and completion preserve order", t => {
  const { push, scheduled, output } = setup(t);
  const events = [
    delta, { ...delta, messageId: "other" }, { ...delta, messageId: "other", sessionId: "next" },
    { ...delta, type: "thought_delta", sessionId: "next", messageId: "other" },
    { type: "turn_completed", sessionId: "next" },
  ];
  events.forEach(push);
  assert.deepEqual(output, events);
  assert.equal(scheduled.size, 0);
});

test("fallback delivers text when frames pause and disposal clears both callbacks", t => {
  const { push, scheduled, dispose, output } = setup(t);
  push(delta);
  [...scheduled][1]();
  assert.deepEqual(output, [delta]);
  assert.equal(scheduled.size, 0);
  push(delta);
  dispose();
  assert.equal(scheduled.size, 0);
});

test("phase changes remain separate even without message IDs", t => {
  const { push, output } = setup(t);
  const events = ["commentary", "partial_answer", "final_answer"].map(phase => ({
    ...delta, messageId: undefined, phase,
  }));
  events.push({ type: "turn_completed", sessionId: "s" });
  events.forEach(push);
  assert.deepEqual(output, events);
});

test("terminal output snapshots coalesce within a frame and flush before exit", t => {
  const { push, scheduled, output } = setup(t);
  push({ type: "terminal_output_updated", sessionId: "s", terminalId: "t1", command: "npm test", output: "line1\n" });
  push({ type: "terminal_output_updated", sessionId: "s", terminalId: "t1", command: "npm test", output: "line1\nline2\n" });
  assert.equal(output.length, 0);
  assert.equal(scheduled.size, 2);
  push({
    type: "terminal_output_updated",
    sessionId: "s",
    terminalId: "t1",
    command: "npm test",
    output: "line1\nline2\ndone\n",
    exitStatus: { exitCode: 0 },
  });
  assert.equal(output.length, 2);
  assert.equal(output[0].output, "line1\nline2\n");
  assert.equal(output[1].exitStatus.exitCode, 0);
  assert.equal(scheduled.size, 0);
});
