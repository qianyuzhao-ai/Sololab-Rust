import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { hasWorkspaceBrowserPage } from "../src/bridge/browser.ts";
import { browserAction } from "../src/stores/browserReveal.ts";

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
const result = (state, ready = true, probe = state.browserProbe) =>
  reducer(state, { type: "BROWSER_PROBED", probe, ready });

test("inspection, mentions, ambiguous shell commands and setup never request a probe", () => {
  for (const command of [
    "which agent-browser", "command -v agent-browser", "echo " + open,
    "rg agent-browser apps", "cat docs/agent-browser.md", "false && " + open,
    "agent-browser doctor && " + open, "agent-browser open --help", "curl https://example.org",
    ...["--version", "-V", "--help", "-h", "doctor", "install", "skills get core",
      "close", "stream status", "session list", "tab", "snapshot -i", "get title",
      "screenshot", "eval document.title", "open", "--cdp 9222 click @e1"].map((s) => "agent-browser " + s),
  ]) {
    for (const event of [tool(command), terminal(command)]) {
      const state = send(event);
      assert.equal(state.browserProbe, undefined, command);
      assert.equal(state.inspectorOpen, false, command);
    }
  }
});

test("structured commands and simple wrappers preserve the session and action", () => {
  for (const command of [open, "npx -y agent-browser click @e1", "agent-browser tab new",
    "agent-browser scroll down", "agent-browser fill @e1 'hello world'",
    { command: ["agent-browser", "press", "Enter"] },
    { command: "/bin/zsh", args: ["-lc", open] }]) {
    assert.ok(browserAction(command), JSON.stringify(command));
  }
  assert.equal(browserAction({ command: open, env: { AGENT_BROWSER_SESSION: "other" } }).session, "other");
  assert.equal(browserAction("agent-browser --session other click @e1").session, "other");
  assert.equal(browserAction("AGENT_BROWSER_SESSION=other " + open).session, "other");
  assert.equal(browserAction("agent-browser --session=other reload").session, "other");
});

test("only successful live executions in the foreground can request a probe", () => {
  for (const event of [
    tool("ls", { title: open }), tool(open, { kind: "read" }),
    tool(open, { status: "failed" }), tool(open, { status: "pending" }),
    tool(open, { exitStatus: { exitCode: 1 } }), tool(open, { exitStatus: { signal: "SIGINT" } }),
    tool(open, { terminalId: "term" }), { ...tool(open), sessionId: "b" },
    terminal(open, { exitCode: 1 }), terminal(open, { signal: "SIGTERM" }),
  ]) assert.equal(send(event).browserProbe, undefined);
  assert.equal(send(tool(open), { ...base, inspectorTabs: [{ view: "browser", workspaceId: "w", browserIsolated: true }] }).browserProbe, undefined);
  const running = send(tool(open, { status: "in_progress" }));
  assert.equal(running.browserProbe, undefined);
  const done = send(tool(undefined, { rawInput: null }), running);
  assert.ok(done.browserProbe);
  assert.equal(done.inspectorOpen, false);
  assert.equal(send(terminal(open), done).browserProbe, done.browserProbe);
  assert.equal(result(done, false).inspectorOpen, false);
  assert.equal(result(done).inspectorOpen, true);
  assert.equal(result(done).inspectorTabs[0].existingOnly, true);
  assert.equal(send(tool(open), result(done, false)).browserProbe, undefined);
});

test("wait for successful terminal exit and suppress duplicate notifications", () => {
  const pending = send(terminal(open, null));
  assert.equal(pending.browserProbe, undefined);
  const done = send(terminal(open), pending);
  assert.ok(done.browserProbe);
  assert.equal(send(terminal(open), result(done, false)).browserProbe, undefined);
  assert.equal(send(tool(open), result(done)).browserProbe, undefined);
});

test("manual dismissal wins over late events until the next user turn", () => {
  const pending = send(tool(open));
  for (const action of [{ type: "SET_INSPECTOR_OPEN", open: false },
    { type: "CLOSE_INSPECTOR_TAB", id: 0 }]) {
    const hidden = reducer(result(pending), action);
    assert.equal(send(terminal(open), hidden).browserProbe, undefined);
    const manual = reducer(hidden, { type: "OPEN_BROWSER_IN_INSPECTOR" });
    assert.equal(manual.inspectorOpen, true);
    const next = reducer(hidden, { type: "APPEND_USER_TURN", sessionId: "a", text: "next" });
    assert.ok(send(tool(open, { toolCallId: "next" }), next).browserProbe);
  }
});

test("stale results cannot steal focus after navigation, cancellation or a new turn", () => {
  const pending = send(tool(open));
  for (const action of [
    { type: "SET_INSPECTOR_OPEN", open: false }, { type: "SELECT_SESSION", sessionId: "b" },
    { type: "APPEND_USER_TURN", sessionId: "a", text: "next" },
    { type: "ACP_EVENT", event: { type: "turn_completed", sessionId: "a", stopReason: "cancelled" } },
  ]) {
    const next = reducer(pending, action);
    assert.equal(result(next, true, pending.browserProbe).inspectorOpen, false);
  }
});

test("foreign sessions never trigger a page probe", async () => {
  const calls = [];
  const invoke = async (command, args) => {
    calls.push([command, args]);
    if (command === "browser_resolve_session") return "sololab-workspace";
    return true;
  };
  globalThis.window = { __TAURI_INTERNALS__: { invoke } };
  try {
    assert.equal(await hasWorkspaceBrowserPage("w", "other"), false);
    assert.deepEqual(calls, [["browser_resolve_session", { workspaceId: "w" }]]);
    assert.equal(await hasWorkspaceBrowserPage("w", "sololab-workspace"), true);
    assert.deepEqual(calls.at(-1), ["browser_has_active_page", { sessionName: "sololab-workspace" }]);
  } finally {
    delete globalThis.window;
  }
});

test("revealing an existing browser preserves the page the agent is using", () => {
  const state = reducer({
    ...base, inspectorOpen: true, activeInspectorTabId: 0, nextInspectorTabId: 3,
    inspectorTabs: [
      { id: 0, view: "terminal" },
      { id: 1, view: "browser", workspaceId: "w", browserTabId: "t1" },
      { id: 2, view: "browser", workspaceId: "w", browserTabId: "t2" },
    ],
  }, { type: "SYNC_BROWSER_TABS", workspaceId: "w", focusActive: true, tabs: [
    { id: "t1", active: false, title: "A", url: "https://a.test/" },
    { id: "t2", active: true, title: "B", url: "https://b.test/" },
  ] });
  assert.equal(state.activeInspectorTabId, 0);
  const shown = result(send(tool("agent-browser click @e1"), state));
  assert.equal(shown.activeInspectorTabId, 2);
  assert.equal(shown.inspectorTabs.length, 3);
});

test("live MCP actions reveal only their foreground workspace, once per user dismissal", () => {
  const event = { sessionId: "a", workspaceId: "w", phase: "started", reveal: true, tool: "browser_open" };
  const receive = (patch = {}, state = base) => reducer(state, {
    type: "BROWSER_ACTION", event: { ...event, ...patch },
  });
  for (const patch of [{ sessionId: "b" }, { workspaceId: "other" }, { phase: "failed" },
    { phase: "completed" }, { phase: "waiting" }, { reveal: false }]) {
    assert.equal(receive(patch), base);
  }
  for (const patch of [{ runningTurn: false }, { readOnly: true }, { browserRevealMuted: true }]) {
    const state = { ...base, sessions: { a: { ...session, ...patch } } };
    assert.equal(receive({}, state), state);
  }
  const opened = receive();
  assert.equal(opened.inspectorOpen, true);
  assert.equal(opened.inspectorTabs[0].existingOnly, true);
  assert.equal(opened.browserProbe, undefined);
  assert.equal(receive({}, { ...opened, inspectorTabs: [{ ...opened.inspectorTabs[0], browserIsolated: true }], inspectorOpen: false }).inspectorOpen, false);
  const closed = reducer(opened, { type: "SET_INSPECTOR_OPEN", open: false });
  assert.equal(receive({}, closed).inspectorOpen, false);
});

const select = (state, sessionId) => reducer(state, { type: "SELECT_SESSION", sessionId });
const page = (id, title, active = true) => ({ id, title, active, url: "http://localhost:3000/" });
const sync = (state, workspaceId, ...tabs) =>
  reducer(state, { type: "SYNC_BROWSER_TABS", workspaceId, tabs, focusActive: true });
const show = (state) => reducer(state, { type: "OPEN_BROWSER_IN_INSPECTOR" });
const current = (state) => state.inspectorTabs.find((tab) => tab.id === state.activeInspectorTabId);

test("two projects keep independent previews even with identical remote IDs", () => {
  const start = { ...base, sessions: { ...base.sessions, b: { ...session, id: "b", workspaceId: "other" } } };
  const a = sync(show(start), "w", page("t1", "A"));
  const switched = select(a, "b");
  assert.equal(current(switched), current(a));
  const event = { sessionId: "b", workspaceId: "other", phase: "started", reveal: true, tool: "browser_open" };
  const opened = reducer(switched, { type: "BROWSER_ACTION", event });
  const b = sync(opened, "other", page("t1", "B"));
  assert.equal(current(b).browserTitle, "B");
  assert.equal(b.inspectorTabs.filter(t => t.view === "browser").length, 2);
  const background = sync(b, "w", page("t1", "A updated"));
  assert.equal(current(background), current(b));
  const back = select(background, "a");
  assert.equal(current(back).browserTitle, "A updated");
  assert.equal(current(back).id, current(a).id);
  assert.equal(current(select(back, "b")), current(b));
  const reset = reducer(back, { type: "SYNC_BROWSER_TABS", workspaceId: "other", tabs: [], resetBindings: true });
  assert.equal(current(reset), current(back));
  const closed = reducer(back, { type: "CLOSE_INSPECTOR_TAB", id: current(b).id });
  assert.equal(sync(closed, "other", page("t1", "late")), closed);
});

test("chats in one project get distinct tabs for the same URL", () => {
  const link = { type: "NEW_INSPECTOR_TAB", browserUrl: page("t1", "A").url };
  const a = sync(reducer(base, link), "w", page("t1", "A"));
  const opened = reducer(select(a, "b"), link);
  assert.notEqual(current(opened).id, current(a).id);
  const b = sync(opened, "w", page("t1", "A", false), page("t2", "B"));
  assert.equal(current(select(b, "a")).browserTabId, "t1");
  assert.equal(current(show(select(select(b, "a"), "b"))).browserTabId, "t2");
  assert.equal(reducer(b, link).inspectorTabs.length, b.inspectorTabs.length);
});

test("agent tab assignments survive disconnection and may arrive before the pages", () => {
  const owners = { type: "BROWSER_OWNERS", workspaceId: "w", owners: { t1: "a", t2: "b" } };
  const attached = sync(reducer(show(base), owners), "w", page("t1", "A"), page("t2", "B", false));
  const detached = reducer(attached, { ...owners, owners: {} });
  assert.equal(current(select(detached, "b")).browserTitle, "B");
});

const native = { ...base, nativeBrowser: true };
const info = { id: "t1", workspaceId: "w", inspectorId: 0, sessionId: "a", revision: 0,
  title: "A", url: "http://localhost:3000/" };
const receivePage = (state, patch = {}, type = "opened") =>
  reducer(state, { type: "NATIVE_BROWSER", event: { type, page: { ...info, ...patch } } });
const revealNative = (state, patch) => reducer(state, { type: "BROWSER_ACTION", event: {
  phase: "completed", tabId: "t1", tool: "browser_open", sessionId: "a", workspaceId: "w", reveal: true, ...patch,
} });

test("Chromium only binds the originating chat's still-open placeholder", () => {
  const pending = show(native);
  assert.equal(receivePage(pending, { sessionId: "b" }), pending);
  assert.equal(receivePage(pending, { workspaceId: "other" }), pending);
  const open = receivePage(pending);
  const updated = receivePage(open, { title: "new", revision: 2 }, "updated");
  assert.equal(receivePage(updated, { title: "old", revision: 1 }, "updated"), updated);
  assert.equal(receivePage(updated, { id: "t2", revision: 3 }, "updated"), updated);
  const closed = reducer(updated, { type: "CLOSE_INSPECTOR_TAB", id: 0 });
  assert.equal(receivePage(closed), closed);
  assert.equal(receivePage(closed, { revision: 3 }, "updated"), closed);
  const classic = show(base);
  assert.equal(receivePage(classic), classic);
});

test("Chromium does not reveal other chats on an agent action or shell event", () => {
  const a = receivePage(show(native));
  const b = receivePage(a, { id: "t2", inspectorId: null, sessionId: "b", title: "B" });
  assert.equal(current(b).browserTitle, "A");
  assert.equal(revealNative(b, { tabId: "t2", sessionId: "b" }), b);
  assert.equal(revealNative(b, { tabId: "t2" }), b);
  assert.equal(revealNative(b, { phase: "started" }), b);
  assert.equal(send(tool(open), b).browserProbe, undefined);
  const switched = select(b, "b");
  assert.equal(current(switched).browserTitle, "B");
  assert.equal(current(receivePage(switched, { revision: 1 }, "updated")).browserTitle, "B");
  const closed = receivePage(switched, {}, "closed");
  assert.equal(current(closed).browserTitle, "B");
  assert.equal(receivePage(closed, { revision: 2 }, "updated"), closed);
});

test("Chromium remembers last selected popup per chat without reviving a hidden inspector", () => {
  const first = receivePage(show(native));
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
  const pending = show({ ...native, activeSessionId: null });
  const open = receivePage(pending, { sessionId: null });
  assert.equal(current(open).browserSessionId, null);
  const owned = receivePage(open, { revision: 2 }, "bound");
  assert.equal(current(owned).browserSessionId, "a");
  assert.equal(receivePage(owned, { revision: 3, sessionId: "b" }, "bound"), owned);
  assert.equal(receivePage(owned, { revision: 3, sessionId: null }, "updated"), owned);
  assert.equal(receivePage(open, { workspaceId: "other", revision: 4 }, "bound"), open);
});

test("closing a Chromium popup returns to its chat even with other projects in between", () => {
  const one = receivePage(show(native));
  const two = receivePage(one, { id: "t2", workspaceId: "other", sessionId: "b", inspectorId: null });
  const three = receivePage(two, { id: "t3", inspectorId: null });
  const selected = reducer(three, { type: "NATIVE_BROWSER", event: { type: "popup", source: "t1", id: "t3" } });
  assert.equal(current(selected).browserTabId, "t3");
  assert.equal(current(receivePage(selected, { id: "t3", inspectorId: null }, "closed")).browserTabId, "t1");
});
