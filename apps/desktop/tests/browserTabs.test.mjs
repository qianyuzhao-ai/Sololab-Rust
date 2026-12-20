import assert from "node:assert/strict";
import test from "node:test";
import { syncBrowserTabs } from "../src/stores/browserTabs.ts";

const state = {
  inspectorTabs: [
    { id: 1, view: "browser", browserTabId: "t1", browserTitle: "A", browserUrl: "https://a.test/" },
    { id: 2, view: "terminal" },
    { id: 3, view: "browser", browserTabId: "t2", browserActive: true, browserTitle: "B", browserUrl: "https://b.test/" },
  ],
  activeInspectorTabId: 1,
  nextInspectorTabId: 4,
};
const tabs = [
  { id: "t1", title: "A", url: "https://a.test/", active: false },
  { id: "t2", title: "B", url: "https://b.test/", active: true },
];

test("identical snapshots preserve state and tab references", () => {
  assert.equal(syncBrowserTabs(state, { tabs }), state);
});

test("remote focus and titles follow tab IDs, even when the list is reordered", () => {
  const next = syncBrowserTabs(state, { tabs: [...tabs].reverse(), focusActive: true });
  assert.equal(next.activeInspectorTabId, 3);
  assert.equal(next.inspectorTabs[0].browserTitle, "A");
  assert.equal(next.inspectorTabs[2].browserTitle, "B");
  assert.equal(syncBrowserTabs(next, { tabs, focusActive: true }), next);
});

test("switching sessions drops extra bindings, previous URLs and titles", () => {
  const reset = syncBrowserTabs(state, { tabs: [], resetBindings: true });
  assert.deepEqual(reset.inspectorTabs.map((t) => t.id), [1, 2]);
  assert.equal(reset.inspectorTabs[0].browserTabId, undefined);
  const next = syncBrowserTabs(reset, {
    tabs: [{ id: "t1", title: "about:blank", url: "about:blank", active: true }],
    focusActive: true,
  });
  assert.equal(next.inspectorTabs.length, 2);
  assert.equal(next.inspectorTabs[0].browserUrl, undefined);
  assert.equal(next.inspectorTabs[0].browserTitle, undefined);
  assert.equal(next.inspectorTabs[0].browserTabId, "t1");
});

test("remote close and new tab preserve non-browser selection", () => {
  const next = syncBrowserTabs({ ...state, activeInspectorTabId: 2 }, {
    tabs: [{ ...tabs[1], id: "t9" }], focusActive: true,
  });
  assert.equal(next.activeInspectorTabId, 2);
  assert.equal(next.inspectorTabs.length, 2);
  assert.equal(next.inspectorTabs[1].browserTabId, "t9");
});

test("a pending local tab binds once to the new remote page", () => {
  const pending = { ...state, activeInspectorTabId: 4, nextInspectorTabId: 5,
    inspectorTabs: [...state.inspectorTabs, { id: 4, view: "browser" }] };
  const next = syncBrowserTabs(pending, {
    tabs: [tabs[0], { ...tabs[1], active: false }, { ...tabs[1], id: "t7" }], focusActive: true,
  });
  assert.equal(next.activeInspectorTabId, 4);
  assert.equal(next.inspectorTabs.length, 4);
  assert.equal(next.inspectorTabs[3].browserTabId, "t7");
});

test("restoring a session keeps its order while selecting the active page", () => {
  const next = syncBrowserTabs(state, { tabs, resetBindings: true, focusActive: true });
  const pages = next.inspectorTabs.filter((t) => t.view === "browser");
  assert.deepEqual(pages.map((t) => t.browserTabId), ["t1", "t2"]);
  assert.equal(next.activeInspectorTabId, pages[1].id);
});

test("initial binding reset preserves only an unbound address in the same project", () => {
  const tab = { id: 1, view: "browser", browserUrl: "http://localhost:1420/", workspaceId: "one" };
  const fresh = { ...state, activeWorkspaceId: "one", inspectorTabs: [tab] };
  const reset = { workspaceId: "one", tabs: [], resetBindings: true };
  assert.equal(syncBrowserTabs(fresh, reset).inspectorTabs[0].browserUrl, tab.browserUrl);
  assert.equal(syncBrowserTabs({ ...fresh, activeWorkspaceId: "two" }, reset).inspectorTabs[0].browserUrl, tab.browserUrl);
  assert.equal(syncBrowserTabs(fresh, { ...reset, isolated: true }).inspectorTabs[0].browserUrl, undefined);
});
