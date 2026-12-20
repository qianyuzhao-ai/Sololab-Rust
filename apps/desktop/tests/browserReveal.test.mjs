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
  assert.equal(send(tool(open), { ...base, browserIsolated: true }).browserProbe, undefined);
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
      { id: 1, view: "browser", browserTabId: "t1" },
      { id: 2, view: "browser", browserTabId: "t2" },
    ],
  }, { type: "SYNC_BROWSER_TABS", focusActive: true, tabs: [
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
  assert.equal(receive({}, { ...opened, browserIsolated: true, inspectorOpen: false }).inspectorOpen, false);
  const closed = reducer(opened, { type: "SET_INSPECTOR_OPEN", open: false });
  assert.equal(receive({}, closed).inspectorOpen, false);
});

test("switching chats keeps the open browser until its final tab closes", () => {
  const start = { ...base, sessions: { ...base.sessions, b: { ...session, id: "b", workspaceId: "other" } } };
  const first = reducer(start, { type: "NEW_INSPECTOR_TAB", browserUrl: "https://example.org" });
  const bound = reducer(first, { type: "SYNC_BROWSER_TABS", tabs: [
    { id: "one", title: "One", url: "https://example.org", active: false },
    { id: "two", title: "Two", url: "https://example.org/two", active: true },
  ], focusActive: true });
  const switched = reducer(bound, { type: "SELECT_SESSION", sessionId: "b" });
  assert.equal(switched.activeWorkspaceId, "other");
  assert.equal(switched.browserWorkspaceId, "w");
  assert.equal(switched.inspectorTabs, bound.inspectorTabs);
  assert.equal(switched.activeInspectorTabId, bound.activeInspectorTabId);
  const hidden = reducer(switched, { type: "SET_INSPECTOR_OPEN", open: false });
  const event = { sessionId: "b", workspaceId: "other", phase: "started", reveal: true, tool: "browser_open" };
  assert.equal(reducer(hidden, { type: "BROWSER_ACTION", event }).inspectorOpen, false);
  assert.equal(send({ ...tool(open), sessionId: "b" }, hidden).browserProbe, undefined);
  const remaining = reducer(hidden, { type: "CLOSE_INSPECTOR_TAB", id: first.activeInspectorTabId });
  assert.equal(remaining.browserWorkspaceId, "w");
  const closed = reducer(remaining, { type: "CLOSE_INSPECTOR_TAB", id: bound.activeInspectorTabId });
  assert.equal(closed.browserWorkspaceId, undefined);
  assert.equal(reducer(closed, { type: "NEW_INSPECTOR_TAB", browserUrl: "" }).browserWorkspaceId, "other");
});

test("the default browser stays attached when selecting a project", () => {
  const opened = reducer({ ...base, activeWorkspaceId: null }, { type: "NEW_INSPECTOR_TAB", browserUrl: "" });
  const switched = reducer(opened, { type: "SELECT_SESSION", sessionId: "a" });
  const added = reducer(switched, { type: "NEW_INSPECTOR_TAB", browserUrl: "https://example.org" });
  assert.equal(added.browserWorkspaceId, null);
  assert.equal(added.inspectorTabs.at(-1).workspaceId, null);
});
