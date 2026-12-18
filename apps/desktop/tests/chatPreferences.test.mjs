import test from "node:test";
import assert from "node:assert/strict";
import {
  RUNNING_SUBMIT_MODE_STORAGE_KEY,
  evaluateInterruptDispatch,
  readRunningSubmitMode,
  resolveRunningSubmitAction,
  saveRunningSubmitMode,
} from "../src/stores/chatPreferences.ts";

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    get length() {
      return data.size;
    },
  };
}

test("defaults to queue mode and persists switching to interrupt mode", () => {
  const storage = createMemoryStorage();
  assert.equal(readRunningSubmitMode(storage), "queue");

  saveRunningSubmitMode("interrupt", storage);
  assert.equal(storage.getItem(RUNNING_SUBMIT_MODE_STORAGE_KEY), "interrupt");
  assert.equal(readRunningSubmitMode(storage), "interrupt");

  saveRunningSubmitMode("queue", storage);
  assert.equal(readRunningSubmitMode(storage), "queue");

  storage.setItem(RUNNING_SUBMIT_MODE_STORAGE_KEY, "invalid");
  assert.equal(readRunningSubmitMode(storage), "queue");
});

test("maps primary and alternate triggers inversely for queue and interrupt defaults", () => {
  assert.equal(resolveRunningSubmitAction("queue", "primary"), "queue");
  assert.equal(resolveRunningSubmitAction("queue", "alternate"), "interrupt");
  assert.equal(resolveRunningSubmitAction("interrupt", "primary"), "interrupt");
  assert.equal(resolveRunningSubmitAction("interrupt", "alternate"), "queue");
});

test("evaluates interrupt dispatch across cancel, pending, and session lifecycle states", () => {
  const liveIdle = { runningTurn: false, live: true, starting: false };
  const liveRunning = { runningTurn: true, live: true, starting: false };

  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: false,
      cancelling: false,
      pending: false,
      session: liveIdle,
    }),
    "idle",
  );

  // Must wait until cancel RPC, previous send promise, and runningTurn all clear.
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: true,
      pending: false,
      session: liveIdle,
    }),
    "wait",
  );
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: true,
      session: liveIdle,
    }),
    "wait",
  );
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: liveRunning,
    }),
    "wait",
  );

  // Ready to dispatch once previous turn and cancel have completely settled.
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: liveIdle,
    }),
    "send",
  );

  // Aborts and recovers draft when session dies, archives, or goes stale during cancel.
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: { runningTurn: false, live: false, starting: false },
    }),
    "abort",
  );
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: { runningTurn: false, live: true, stale: true, starting: false },
    }),
    "abort",
  );
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: { runningTurn: false, live: true, archivedAt: 123, starting: false },
    }),
    "abort",
  );
  assert.equal(
    evaluateInterruptDispatch({
      hasInterrupt: true,
      cancelling: false,
      pending: false,
      session: undefined,
    }),
    "abort",
  );
});
