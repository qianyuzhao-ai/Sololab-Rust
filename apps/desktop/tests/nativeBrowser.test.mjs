import assert from "node:assert/strict";
import test from "node:test";
import {
  bindNativeBrowser, closeNativeBrowser, layoutNativeBrowser, nativeReference, onNativeBrowser, openNativeBrowser,
} from "../src/bridge/nativeBrowser.ts";

function host(t, open) {
  const events = [], calls = [];
  const off = onNativeBrowser(event => events.push(event));
  globalThis.window = { innerHeight: 800, __TAURI_INTERNALS__: {
    invoke: async (name, args) => {
      calls.push({ name, args });
      if (args.operation?.type === "open") return open(args);
    },
  } };
  t.after(() => { off(); delete globalThis.window; });
  return { calls, events };
}

test("remounts share one native creation and an early close follows the exact target", async t => {
  const { resolve, promise } = Promise.withResolvers();
  const { calls, events } = host(t, () => promise);
  const pending = openNativeBrowser("A", 12, "chat", null, true);
  assert.equal(openNativeBrowser("A", 12, "chat", null, true), pending);
  const closing = closeNativeBrowser("A", 12);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.operation.isolated, true);
  const page = { id: "t2", workspaceId: "A", sessionId: "chat", inspectorId: 12, isolated: true };
  resolve(page);
  await Promise.all([pending, closing]);
  assert.deepEqual(events, [{ type: "updated", page }]);
  assert.deepEqual(calls[1], { name: "native_browser", args: { workspaceId: "A", operation: { type: "close", id: "t2" } } });
});

test("failed creation can retry and only the selected draft is bound", async t => {
  let count = 0;
  const { calls } = host(t, ({ operation }) => {
    if (!count++) throw Error("unavailable");
    return { id: "t" + operation.inspectorId };
  });
  await assert.rejects(openNativeBrowser(null, 8, null, null), /unavailable/);
  const retry = openNativeBrowser(null, 8, null, null);
  const other = openNativeBrowser("B", 9, "other", null);
  await bindNativeBrowser(null, 8, undefined, "first");
  await Promise.all([retry, other]);
  assert.deepEqual(calls.at(-1).args, { workspaceId: null, operation: { type: "bind", id: "t8", sessionId: "first" } });
});

test("document identity guards references and consecutive layout changes are ordered", async t => {
  const { calls } = host(t);
  const page = { id: "t20", workspaceId: "B", documentId: 8, url: "https://example.org/" };
  const command = { type: "snapshot", interactive: true };
  await nativeReference(page, command);
  assert.deepEqual(calls[0].args, { workspaceId: "B", operation: {
    type: "reference", id: "t20", url: page.url, documentId: 8, command,
  } });
  await layoutNativeBrowser("t20", { left: 12.2, bottom: 756.8, width: 400, height: 640.6 });
  await layoutNativeBrowser("t20");
  const { sequence, ...rect } = calls[1].args;
  assert.deepEqual(rect, { id: "t20", dark: false, bounds: { x: 12, bottom: 43, width: 400, height: 641 } });
  assert.equal(calls[2].args.sequence, sequence + 1);
  assert.equal(calls[2].args.bounds, null);
});
