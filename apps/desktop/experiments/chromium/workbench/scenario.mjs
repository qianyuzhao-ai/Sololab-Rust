// Injected only into the smoke bundle. Drive the real bridge, reducer and UI.
import { nativeReference } from "../../../src/bridge/nativeBrowser";

let controller, started;
const state = () => controller.state;
const dispatch = (type, values = {}) => controller.dispatch({ type, ...values });
const phase = (phase, details = {}) => { window.__chromiumSmoke = { phase, ...details }; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const button = label => document.querySelector(`button[aria-label="${label}"]`);
const active = () => state().inspectorTabs.find(t => t.id === state().activeInspectorTabId);
const assert = (ok, detail) => { if (!ok) throw Error(detail); };

async function until(read, timeout = 12000) {
  const deadline = performance.now() + timeout;
  while (!read()) {
    if (performance.now() > deadline) throw Error("Timeout " + read.toString() + ", " +
      JSON.stringify(active()) + " " + document.querySelector('[role="alert"]')?.textContent);
    await sleep(60);
  }
}
async function capture(name) {
  const hidden = ["hidden", "screenshot", "settings"].includes(name);
  phase("capture-" + name, { visible: hidden ? null : active().browserTabId });
  await new Promise(resolve => window.addEventListener("smoke-next", resolve, { once: true }));
}

async function scenario({ bridge }) {
  const mode = window.__SOLOLAB_CHROMIUM__;
  assert(mode, "Missing Chromium configuration");
  if (!mode.active) {
    phase("done", { mode: mode.reason ? "policy" : "classic" });
    return;
  }
  const agent = state().agents.find(a => a.provider.custom === "fixture");
  assert(agent && state().workspaces.length === 2, "Isolated project store not loaded");
  const origin = agent.acpArgs.at(-1);
  assert(origin.startsWith("http://127.0.0.1:"), "Unexpected preview origin");
  const start = async (workspaceId, title) => {
    const summary = await bridge.startSession({ workspaceId, provider: agent.provider });
    dispatch("UPSERT_LIVE_SESSION", { summary, workspaceId, title, focus: true, autoApprove: false });
    await until(() => state().activeSessionId === summary.sessionId);
    return summary.sessionId;
  };
  const prompt = async (sessionId, text) => {
    dispatch("APPEND_USER_TURN", { sessionId, text });
    await until(() => state().sessions[sessionId].runningTurn);
    const result = await bridge.sendPrompt(sessionId, text);
    assert(result.stopReason === "end_turn", "Unexpected prompt stop");
    await sleep(150);
  };
  phase("session");
  controller.newChat("A", agent.provider);
  await until(() => state().activeWorkspaceId === "A" && controller.options.provider.custom === "fixture");
  dispatch("OPEN_BROWSER_IN_INSPECTOR");
  await until(() => active().nativePage && document.querySelector('[aria-label="浏览器地址栏"]'));
  const first = active().browserTabId;
  assert(active().nativePage.url === "about:blank", "Expected blank tab");
  phase("address", { first });
  const address = document.querySelector('[aria-label="浏览器地址栏"]');
  address.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(address, origin + "/A");
  address.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(40);
  address.form.requestSubmit();
  await until(() => active().browserTitle === "今日订单" && !active().nativePage.loading);
  await until(() => {
    const slot = document.querySelector("[data-native-viewport]");
    const box = slot.getBoundingClientRect();
    return !document.hidden && box.right <= innerWidth + 1 &&
      slot.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  await capture("opened");
  assert(!active().browserSessionId, "Draft unexpectedly owned");
  const sent = await controller.sendPrompt("核对今日订单，优先处理加急单");
  assert(sent, state().bannerError || "First prompt failed");
  await until(() => state().activeSessionId && active().browserSessionId === state().activeSessionId);
  const a = state().activeSessionId;
  assert(active().browserTabId === first, "Agent replaced user tab");
  await capture("orders");
  phase("shortcut");
  address.blur();
  await until(() => document.activeElement === address && address.selectionEnd === address.value.length);
  address.blur();
  phase("session-b");
  const b = await start("B", "核对库存");
  await prompt(b, "核对仓库库存，记录待办事项");
  await until(() => active().browserTitle === "仓库库存");
  const second = active().browserTabId;
  assert(first !== second && state().inspectorTabs.length === 2, "Preview was replaced");
  await capture("stock");
  phase("background");
  await prompt(a, "后台继续更新订单");
  assert(active().browserTabId === second, "Background action stole focus");
  dispatch("SELECT_SESSION", { sessionId: a });
  await until(() => active().browserTabId === first);
  await capture("returned");
  phase("handoff");
  const handoff = prompt(a, "请求人工接管");
  await until(() => button("交还浏览器控制权"));
  await capture("handoff");
  button("交还浏览器控制权").click();
  await handoff;
  await until(() => button("接管浏览器"));
  phase("references");
  button("截图插入对话").click();
  await until(() => document.querySelector('[role="dialog"] img'));
  await capture("screenshot");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('[role="dialog"]'));
  button("选取网页元素").click();
  await until(() => document.querySelector(".sl-inspector canvas")?.getBoundingClientRect().width);
  const canvas = document.querySelector(".sl-inspector canvas");
  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect.left + 54, clientY: rect.top + 20 }));
  await until(() => document.querySelector('[role="dialog"] pre'));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('[role="dialog"]'));
  phase("layout");
  button("右栏全屏").click();
  dispatch("SET_THEME", { theme: "dark" });
  await capture("dark");
  button("退出右栏全屏").click();
  dispatch("SET_THEME", { theme: "light" });
  dispatch("SET_INSPECTOR_OPEN", { open: false });
  await capture("hidden");
  dispatch("OPEN_BROWSER_IN_INSPECTOR");
  await until(() => active().browserTabId === first && document.querySelector("[data-native-viewport]"));
  await prompt(a, "检查标签管理");
  phase("popup");
  await prompt(a, "检查详情链接");
  await until(() => active().browserTitle === "商品详情");
  assert(active().browserSessionId === a && state().inspectorTabs.length === 3, "Unowned popup");
  button("关闭商品详情").click();
  await until(() => state().inspectorTabs.length === 2);
  dispatch("OPEN_BROWSER_IN_INSPECTOR");
  await until(() => active().browserTabId === first);
  // Issue the close before the server returns the suspended navigation.
  phase("interrupted-load");
  dispatch("NEW_INSPECTOR_TAB", {browserUrl: origin + "/slow"});
  await until(() => active().nativePage?.loading);
  const slow = active().id;
  const close = document.querySelector('.sl-inspector button[aria-pressed="true"] + button');
  close.click();
  await until(() => !state().inspectorTabs.some(tab => tab.id === slow));
  dispatch("OPEN_BROWSER_IN_INSPECTOR");
  await until(() => active().browserTabId === first);
  phase("sibling-chat");
  const c = await start("A", "独立会话");
  await prompt(c, "为独立对话打开订单项目");
  await until(() => active().browserSessionId === c);
  assert(active().browserTabId !== first, "Two chats share a tab");
  dispatch("SELECT_SESSION", { sessionId: a });
  await until(() => active().browserTabId === first);
  document.querySelector('.sl-inspector button[aria-pressed="true"] + button').click();
  await until(() => !state().inspectorTabs.some(t => t.browserTabId === first));
  await prompt(a, "检查关闭后行为");
  dispatch("SELECT_SESSION", { sessionId: b });
  await until(() => active().browserTabId === second);
  await bridge.closeSession(c);
  phase("reload");
  const previous = active().nativePage;
  button("刷新").click();
  await until(() => active().nativePage.documentId > previous.documentId && !active().nativePage.loading);
  assert(active().nativePage.url === previous.url, "Expected reload of the same address");
  const snapshot = { type: "snapshot", interactive: false, compact: true };
  const rejection = await nativeReference(previous, snapshot).then(() => "", String);
  assert(rejection.includes("页面已切换"), "Wrong result for stale reference: " + rejection);
  const fresh = await nativeReference(active().nativePage, snapshot);
  assert(fresh.snapshot?.includes("当前工作区 B"), "Fresh document unavailable");
  phase("settings");
  document.querySelector('button[title="设置"]').click();
  await until(() => document.querySelector('nav[aria-label="设置导航"]'));
  Array.from(document.querySelectorAll('nav[aria-label="设置导航"] button')).find(b => b.textContent.trim() === "对话").click();
  const toggle = () => document.getElementById("native-chromium");
  await until(toggle);
  assert(toggle().checked, "Experimental toggle missing");
  toggle().click();
  await until(() => !toggle().checked && !toggle().disabled);
  await capture("settings");
  phase("done", { mode: "native" });
}

export function verify(current) {
  controller = current;
  if (started || state().loading) return;
  started = true;
  phase("loaded");
  void scenario(current).catch(error => phase("error", {
    message: window.__chromiumSmoke.phase + " " + String(error), stack: error?.stack?.slice(0, 240),
  }));
}
