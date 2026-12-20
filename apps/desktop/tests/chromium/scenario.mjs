// Injected only into the smoke bundle. Drive the real bridge, reducer and UI.
import { nativeCommand, nativeReference } from "../../src/bridge/nativeBrowser";
import { getBrowserSecurityConfig, setBrowserSecurityConfig } from "../../src/bridge/browser";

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
  const hidden = ["hidden", "screenshot", "settings", "browser-settings"].includes(name);
  phase("capture-" + name, { visible: hidden ? null : active().browserTabId });
  await new Promise(resolve => window.addEventListener("smoke-next", resolve, { once: true }));
}

async function scenario({ bridge }) {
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
  // A first translated Intel run may have to prepare the entire CEF binary.
  await until(() => active().nativePage && document.querySelector('[aria-label="浏览器地址栏"]'), 90000);
  const first = active().browserTabId;
  assert(active().nativePage.url === "about:blank", "Expected blank tab");
  phase("address", { first });
  const address = document.querySelector('[aria-label="浏览器地址栏"]');
  const visit = async url => {
    const input = document.querySelector('[aria-label="浏览器地址栏"]');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, url);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(40);
    input.form.requestSubmit();
  };
  await visit(origin + "/A");
  await until(() => active().browserTitle === "今日订单" && !active().nativePage.loading);
  await until(() => {
    const slot = document.querySelector("[data-native-viewport]");
    const box = slot.getBoundingClientRect();
    return box.right <= innerWidth + 1 &&
      slot.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  await capture("opened");
  assert(!active().browserSessionId, "Draft unexpectedly owned");
  const sent = await controller.sendPrompt("核对今日订单，优先处理加急单");
  if (!sent) {
    await sleep(100);
    throw Error(state().bannerError || document.querySelector('[role="alert"]')?.textContent || "First prompt failed");
  }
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
  assert(active().browserTabId === first, "Switching to a new chat changed the previous page");
  await visit(origin + "/B");
  await until(() => active().browserTitle === "仓库库存" && !active().nativePage.loading);
  assert(active().browserSessionId === b && active().browserTabId !== first, "Manual visit replaced another project's page");
  assert(state().inspectorTabs.some(t => t.browserTabId === first && t.nativePage.url === origin + "/A"),
    "Original target navigated during manual visit");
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
  phase("drawer");
  button("展开调试抽屉").click();
  const treeTab = () => document.querySelector('[aria-label="调试工具"] [title="快照"]');
  await until(treeTab);
  treeTab().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  treeTab().click();
  await until(() => document.querySelector('[aria-label^="在页面高亮"]'));
  await capture("drawer");
  button("收起调试抽屉").click();
  button("浏览器设置").click();
  await until(() => document.querySelector('[aria-label="允许访问的域名"]'));
  await capture("browser-settings");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !document.querySelector('[aria-label="允许访问的域名"]'));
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
  const snapshot = { type: "snapshot", interactive: false };
  const rejection = await nativeReference(previous, snapshot).then(() => "", String);
  assert(rejection.includes("页面已切换"), "Wrong result for stale reference: " + rejection);
  const fresh = await nativeReference(active().nativePage, snapshot);
  assert(fresh.snapshot?.includes("当前工作区 B"), "Fresh document unavailable");
  const run = (type, args = {}) => nativeReference(active().nativePage, { type, ...args });
  phase("tools-snapshot");
  const tree = await run("snapshot", { interactive: true, references: true });
  const ref = tree.snapshot?.match(/\[ref=(e\d+)\]/)?.[1];
  assert(ref, "Developer snapshot has no refs");
  await run("highlight", { selector: "@" + ref });
  const vitals = await run("inspectVitals");
  assert(vitals.vitals?.ttfbMs >= 0, "No navigation timing");
  phase("tools-audit");
  const audit = await run("auditA11y");
  assert(Array.isArray(audit.a11y?.violations), "No accessibility report");
  phase("tools-export");
  await run("exportPdf");
  await run("recordStart");
  await sleep(250);
  assert(active().nativePage.recording, "Recording state not synchronized");
  const inactiveHar = await run("networkHarStop").then(() => "", String);
  assert(inactiveHar.includes("没有录制 HAR"), "Inactive HAR unexpectedly exported");
  await run("networkHarStart");
  await run("networkRequests", { clear: true });
  await run("clearConsole");
  phase("tools-network");
  const rule = { urlPattern: "**/missing*", abort: false, body: '{"ok":true}', resourceType: "Fetch" };
  const checkBatch = async abort => {
    // Network.loadingFailed / responseReceived arrive independently of the
    // input acknowledgement. Wait for all six, including on translated builds.
    const deadline = performance.now() + 8000;
    for (;;) {
      const { networkRequests: rows, networkRoutes: routes } = await run("networkRequests", { clear: false, filter: "missing" });
      assert(routes.length === 1 && routes[0].abort === abort, "Unexpected active network rule");
      assert(!JSON.stringify(rows).includes("do-not-retain"), "Sensitive URL in request log");
      const got = rows.map(r => r.error || r.status || "pending");
      const complete = rows.every(r => abort ? !!r.error : r.status === 200 && !r.error);
      if (rows.length === 6 && complete) return;
      if (rows.some(r => r.status >= 400) || performance.now() > deadline)
        throw Error("Expected six " + (abort ? "blocked" : "mocked") + " requests, observed " + JSON.stringify(got));
      await sleep(80);
    }
  };
  await run("networkRouteAdd", rule);
  await sleep(1300);
  await run("diffCaptureBaseline");
  await prompt(b, "库存开发工具测试");
  await checkBatch(false);
  const logs = await run("getErrors", { clear: false });
  assert(logs.consoleLogs.some(row => row.text.includes("本地诊断")), "Console log missing");
  assert(!JSON.stringify(logs).includes("do-not-retain"), "Sensitive console value");
  await run("networkRequests", { clear: true });
  await run("networkRouteAdd", { ...rule, abort: true });
  await prompt(b, "库存开发工具拦截");
  await checkBatch(true);
  await run("networkRouteRemove", { urlPattern: rule.urlPattern });
  await run("networkHarStop");
  await run("recordStop");
  phase("tools-diff");
  const changed = await run("diffSnapshot");
  assert(changed.diffSnapshot?.changed && changed.diffSnapshot.diff.includes("保存 2 次"), "Snapshot difference missing");
  const visual = await run("diffScreenshot");
  assert(visual.diffScreenshot?.diffPixels > 0 && visual.diffScreenshot.diffImageBase64, "Visual difference missing");
  phase("isolation");
  dispatch("NEW_INSPECTOR_TAB", { browserUrl: origin + "/C", isolated: true });
  await until(() => active().nativePage?.isolated && active().browserTitle === "商品详情");
  const isolated = active().browserTabId;
  const privateTree = await run("snapshot", { interactive: false });
  assert(privateTree.snapshot.includes("当前工作区 C"), "Isolated context leaked project storage");
  await prompt(b, "检查隔离");
  assert(active().browserTabId === isolated, "Agent focused an ordinary page over an isolated one");
  button("关闭商品详情").click();
  await until(() => active().browserTabId === second);
  phase("policy");
  const original = await getBrowserSecurityConfig();
  await setBrowserSecurityConfig({ allowedDomains: ["127.0.0.1"], denyActions: ["eval"],
    contentBoundaries: true, maxOutput: 1000 });
  const restricted = active().nativePage;
  const limited = await nativeReference(restricted, snapshot);
  assert(limited.snapshot.includes("<untrusted-page-content>") && limited.snapshot.length <= 1000, "Content bounds missing");
  const denied = await nativeReference(restricted, { type: "inspectElement" }).then(() => "", String);
  assert(denied.includes("禁止"), "Page evaluation unexpectedly allowed: " + denied);
  const forbidden = origin.replace("127.0.0.1", "localhost") + "/blocked";
  const blocked = await nativeCommand("B", { type: "navigate", id: restricted.id, url: forbidden }).then(() => "", String);
  assert(blocked.includes("不允许访问"), "Restricted navigation unexpectedly allowed: " + blocked);
  const policy = await setBrowserSecurityConfig({ allowedDomains: ["127.0.0.1"], denyActions: ["read", "network"],
    contentBoundaries: false, maxOutput: null });
  assert(policy.denyActions.includes("read"), "Security setting was not saved");
  await prompt(b, "检查限制");
  await nativeCommand("B", { type: "navigate", id: restricted.id, url: origin + "/policy" });
  await until(() => active().browserTitle === "限制已生效");
  await setBrowserSecurityConfig(original);
  phase("settings");
  document.querySelector('button[title="设置"]').click();
  await until(() => document.querySelector('nav[aria-label="设置导航"]'));
  Array.from(document.querySelectorAll('nav[aria-label="设置导航"] button')).find(b => b.textContent.trim() === "对话").click();
  await sleep(200);
  assert(!document.getElementById("native-chromium"), "Engine toggle still present");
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
