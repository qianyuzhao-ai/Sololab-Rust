import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

// Load the actual workbench reducer with its workspace and TSX imports.
const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const { initialState, reducer } = await server.ssrLoadModule("/src/stores/workbenchStore.ts")
  .finally(() => server.close());

const session = { id: "a", workspaceId: "w", timeline: [], terminals: {}, fileChanges: [], runningTurn: true };
const base = { ...initialState, activeSessionId: "a", activeWorkspaceId: "w",
  sessions: { a: session, b: { ...session, id: "b" } } };
const open = "agent-browser open https://example.org/close";
const tool = (command, patch = {}) => ({
  type: "tool_call_updated", sessionId: "a",
  toolCall: { toolCallId: "call", kind: "execute", status: "completed",
    locations: [], rawInput: { command }, ...patch },
});
const terminal = (command, exitStatus = { exitCode: 0 }) => ({
  type: "terminal_output_updated", sessionId: "a", terminalId: "term", command, output: "", exitStatus,
});
const send = (event, state = base) => reducer(state, { type: "ACP_EVENT", event });

const select = (state, sessionId) => reducer(state, { type: "SELECT_SESSION", sessionId });
const show = (state) => reducer(state, { type: "OPEN_BROWSER_IN_INSPECTOR" });
const current = (state) => state.inspectorTabs.find((tab) => tab.id === state.activeInspectorTabId);

const info = { id: "t1", workspaceId: "w", inspectorId: 0, sessionId: "a", revision: 0,
  title: "A", url: "http://localhost:3000/" };
const receivePage = (state, patch = {}, type = "opened") =>
  reducer(state, { type: "NATIVE_BROWSER", event: { type, page: { ...info, ...patch } } });
const revealNative = (state, patch) => reducer(state, { type: "BROWSER_ACTION", event: {
  phase: "completed", tabId: "t1", tool: "browser_open", sessionId: "a", workspaceId: "w", reveal: true, ...patch,
} });

test("Chromium only binds the originating chat's still-open placeholder", () => {
  const pending = show(base);
  assert.equal(receivePage(pending, { sessionId: "b" }), pending);
  assert.equal(receivePage(pending, { workspaceId: "other" }), pending);
  const open = receivePage(pending);
  const updated = receivePage(open, { title: "new", revision: 2 }, "updated");
  assert.equal(receivePage(updated, { title: "old", revision: 1 }, "updated"), updated);
  assert.equal(receivePage(updated, { id: "t2", revision: 3 }, "updated"), updated);
  const closed = reducer(updated, { type: "CLOSE_INSPECTOR_TAB", id: 0 });
  assert.equal(receivePage(closed), closed);
  assert.equal(receivePage(closed, { revision: 3 }, "updated"), closed);
});

test("Chromium does not reveal other chats on an agent action or shell event", () => {
  const a = receivePage(show(base));
  const b = receivePage(a, { id: "t2", inspectorId: null, sessionId: "b", title: "B" });
  assert.equal(current(b).browserTitle, "A");
  assert.equal(revealNative(b, { tabId: "t2", sessionId: "b" }), b);
  assert.equal(revealNative(b, { tabId: "t2" }), b);
  assert.equal(revealNative(b, { phase: "started" }), b);
  for (const event of [tool(open), terminal(open)]) {
    assert.deepEqual(send(event, b).inspectorTabs, b.inspectorTabs);
    assert.deepEqual(send(event).inspectorTabs, base.inspectorTabs);
  }
  const switched = select(b, "b");
  assert.equal(current(switched).browserTitle, "B");
  assert.equal(current(receivePage(switched, { revision: 1 }, "updated")).browserTitle, "B");
  const closed = receivePage(switched, {}, "closed");
  assert.equal(current(closed).browserTitle, "B");
  assert.equal(receivePage(closed, { revision: 2 }, "updated"), closed);
});

test("Chromium remembers last selected popup per chat without reviving a hidden inspector", () => {
  const first = receivePage(show(base));
  const popup = receivePage(first, { id: "t2", inspectorId: null });
  const opened = reducer(popup, { type: "NATIVE_BROWSER", event: { type: "popup", source: "t1", id: "t2" } });
  assert.equal(current(opened).browserTabId, "t2");
  const sibling = receivePage(opened, { id: "t3", inspectorId: null, sessionId: "b" });
  assert.equal(current(select(select(sibling, "b"), "a")).browserTabId, "t2");
  const hidden = reducer(sibling, { type: "SET_INSPECTOR_OPEN", open: false });
  assert.equal(revealNative(hidden, {}), hidden);
  assert.equal(revealNative(hidden, { phase: "waiting" }), hidden);
});

test("only the unassigned native preview can bind to a first chat message", () => {
  const pending = show({ ...base, activeSessionId: null });
  const open = receivePage(pending, { sessionId: null });
  assert.equal(current(open).browserSessionId, null);
  const owned = receivePage(open, { revision: 2 }, "bound");
  assert.equal(current(owned).browserSessionId, "a");
  assert.equal(receivePage(owned, { revision: 3, sessionId: "b" }, "bound"), owned);
  assert.equal(receivePage(owned, { revision: 3, sessionId: null }, "updated"), owned);
  assert.equal(receivePage(open, { workspaceId: "other", revision: 4 }, "bound"), open);
});

test("closing a Chromium popup returns to its chat even with other projects in between", () => {
  const one = receivePage(show(base));
  const two = receivePage(one, { id: "t2", workspaceId: "other", sessionId: "b", inspectorId: null });
  const three = receivePage(two, { id: "t3", inspectorId: null });
  const selected = reducer(three, { type: "NATIVE_BROWSER", event: { type: "popup", source: "t1", id: "t3" } });
  assert.equal(current(selected).browserTabId, "t3");
  assert.equal(current(receivePage(selected, { id: "t3", inspectorId: null }, "closed")).browserTabId, "t1");
});

test("identical URLs in different projects keep distinct targets on chat switches", () => {
  const start = { ...base, sessions: { ...base.sessions, b: { ...session, id: "b", workspaceId: "other" } } };
  const one = receivePage(show(start));
  const switched = select(one, "b");
  const add = (state) => reducer(state, { type: "NEW_INSPECTOR_TAB", browserUrl: info.url });
  const pending = add(switched);
  const second = receivePage(pending, { id: "t2", workspaceId: "other", sessionId: "b",
    inspectorId: current(pending).id, title: "B" });
  assert.equal(current(second).browserTabId, "t2");
  assert.equal(add(second).inspectorTabs.length, 2);
  const update = receivePage(second, { revision: 1, title: "A updated" }, "updated");
  assert.equal(current(update).browserTitle, "B");
  const back = select(update, "a");
  assert.equal(current(back).browserTitle, "A updated");
  assert.equal(current(select(back, "b")).browserTitle, "B");
});

test("a background popup and an inactive or read-only chat cannot take focus", () => {
  const a = receivePage(show(base));
  const b = receivePage(a, { id: "t2", inspectorId: null, sessionId: "b" });
  const c = receivePage(b, { id: "t3", inspectorId: null, sessionId: "b" });
  const background = reducer(c, { type: "NATIVE_BROWSER", event: { type: "popup", source: "t2", id: "t3" } });
  assert.equal(current(background).browserTabId, "t1");
  for (const chat of [{ runningTurn: false }, { readOnly: true }]) {
    const hidden = { ...c, inspectorOpen: false, sessions: { ...c.sessions, a: { ...session, ...chat } } };
    assert.equal(revealNative(hidden, {}), hidden);
  }
});

test("isolated tabs cannot be claimed or displaced by an agent", () => {
  const one = receivePage(show(base));
  const add = reducer(one, { type: "NEW_INSPECTOR_TAB", browserUrl: info.url, isolated: true });
  const isolated = { inspectorId: current(add).id, id: "t2", isolated: true };
  assert.equal(receivePage(add, { ...isolated, isolated: false }), add);
  const two = receivePage(add, isolated);
  assert.equal(current(two).browserIsolated, true);
  assert.equal(revealNative(two, { tabId: "t1" }), two);
  assert.equal(revealNative(two, { tabId: "t2" }), two);
  const regular = reducer(two, { type: "NEW_INSPECTOR_TAB", browserUrl: info.url });
  assert.equal(current(regular).browserTabId, "t1");
  assert.equal(regular.inspectorTabs.length, 2);
  const closed = receivePage(two, isolated, "closed");
  assert.equal(current(closed).browserTabId, "t1");
});

test("library links stay with the source project and chat after a sidebar switch", () => {
  const original = receivePage(show(base));
  const other = { ...original, activeSessionId: "b", activeWorkspaceId: "other" };
  const fromLibrary = current(original).id;
  const action = { type: "NEW_INSPECTOR_TAB", fromLibrary, browserUrl: "https://example.org/report" };
  const next = reducer(other, action);
  assert.equal(current(next).browserSessionId, "a");
  assert.equal(current(next).workspaceId, "w");
  assert.equal(current(next).browserUrl, action.browserUrl);
  assert.equal(next.activeSessionId, "b");
  assert.equal(next.inspectorTabs[0].browserUrl, info.url);
  assert.equal(reducer(other, { ...action, fromLibrary: 999 }), other);
  assert.equal(reducer(next, action), next, "a stale action may not reveal its old tab");
  assert.equal(current(reducer(other, { ...action, fromLibrary: undefined })).workspaceId, "other");
});

test("reopening the last closed browser replaces the hidden launcher without reusing a closed id", () => {
  const open = receivePage(show(base));
  const closed = reducer(open, { type: "CLOSE_INSPECTOR_TAB", id: current(open).id });
  const restored = reducer(closed, { type: "NEW_INSPECTOR_TAB", browserUrl: info.url, fromLibrary: "workbench" });
  assert.equal(restored.inspectorTabs.length, 1);
  assert.equal(current(restored).browserUrl, info.url);
  assert.notEqual(current(restored).id, current(open).id);
  assert.equal(restored.nextInspectorTabId, closed.nextInspectorTabId);
  assert.equal(receivePage(restored, { revision: 99 }, "updated"), restored);
});

test("restoring a duplicate URL opens a fresh page and leaves the live document alone", () => {
  const open = receivePage(show(base));
  const link = { type: "NEW_INSPECTOR_TAB", browserUrl: info.url };
  assert.equal(reducer(open, link).inspectorTabs.length, 1, "chat links still reveal the original");
  for (const fromLibrary of [current(open).id, "workbench"]) {
    const restored = reducer(open, { ...link, fromLibrary });
    assert.equal(restored.inspectorTabs.length, 2);
    assert.equal(restored.inspectorTabs[0].nativePage, current(open).nativePage);
    assert.equal(restored.inspectorTabs[0].browserActive, false);
    assert.equal(current(restored).browserUrl, info.url);
    assert.equal(current(restored).browserTabId, undefined);
  }
});
