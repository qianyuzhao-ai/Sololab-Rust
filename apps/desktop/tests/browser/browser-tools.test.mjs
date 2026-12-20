import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { createServer } from "vite";

let server;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    cacheDir: "node_modules/.vite-browser-tools",
    server: { host: "127.0.0.1", port: 5360, strictPort: false, hmr: false, ws: false, watch: null },
  });
  await server.listen();
});
after(() => server?.close());

// Only the IPC boundary is simulated. Exercise the real pane, element picker,
// composer, context menu, native dialog focus and theme styles together.
function installBrowserHost() {
  const surface = document.createElement("canvas");
  surface.width = 400;
  surface.height = 300;
  const ctx = surface.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = "black";
  ctx.fillRect(20, 20, 100, 42);
  ctx.fillStyle = "white";
  ctx.fillText("Sign in", 40, 46);
  const data = surface.toDataURL("image/jpeg").split(",")[1];
  const tab = { id: "t1", title: "Demo", url: "http://localhost/login?token=hidden",
    error: null, back: false, forward: false, loading: false, revision: 1, documentId: 1 };
  const state = { actions: [], owners: {}, pause: null };
  let security = { allowedDomains: [], denyActions: [], contentBoundaries: false, maxOutput: null };
  const report = { title: "项目报告", url: "https://example.org/report", time: 1890000000000 };
  const library = { bookmarks: [], history: [report], closed: [report], previous: [],
    error: null, clearOnExit: false };
  const callbacks = new Map();
  const listeners = new Set();
  window.agentHandoff = () => {
    const action = {
      id: "call1", tool: "browser_handoff", sessionName: "test", sessionId: "s1",
      phase: "waiting", reveal: true, tabId: "t1", timestamp: Date.now(),
    };
    state.pause = { sessionId: "s1", reason: "请完成登录" };
    state.actions = [action];
    for (const handler of listeners) callbacks.get(handler)?.({ payload: action });
  };
  let next = 0;
  window.commands = [];
  window.startup = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    transformCallback: fn => { callbacks.set(++next, fn); return next; },
    unregisterCallback: id => callbacks.delete(id),
    invoke: async (cmd, args) => {
      switch (cmd) {
        case "plugin:event|listen":
          if (args.event === "sololab://browser-action") listeners.add(args.handler);
          return args.handler;
        case "browser_resolve_session": return "test";
        case "browser_env_status":
        case "browser_install":
        case "browser_attach":
          window.startup.push(cmd);
          throw Error("Unexpected legacy browser call");
        case "browser_get_security": return security;
        case "browser_set_security": return security = args.config;
        case "browser_control":
          if (args.action === "pause") state.pause = { sessionId: null, reason: null };
          if (args.action === "resume") { state.pause = null; state.actions = []; }
          return structuredClone(state);
        case "native_browser": {
          const op = args.operation;
          if (op.type === "open") {
            window.startup.push("open");
            if (window.missingBrowser) throw Error("无法初始化 Chromium");
            if (window.delayOpen) await new Promise(resolve => { window.finishOpen = resolve; });
            return { ...tab, id: "t" + (op.inspectorId + 1), workspaceId: args.workspaceId,
              isolated: op.isolated, inspectorId: op.inspectorId, sessionId: op.sessionId };
          }
          if (op.type === "library") {
            window.commands.push(op);
            const action = op.action;
            if (action.type === "bookmark") library.bookmarks = [{ ...report, title: tab.title, url: action.url }];
            if (action.type === "forget") library[action.list] = library[action.list].filter(link => link.url !== action.url);
            if (action.type === "clearHistory") library.closed = library.history = [];
            if (action.type === "scheduleClear") library.clearOnExit = action.enabled;
            return structuredClone(library);
          }
          if (op.type === "reopen") return report.url;
          if (op.type === "downloads" && op.action.type === "read") return [{
            key: "t1-1", received: 1200, total: 2000, name: "项目报表".repeat(20) + ".pdf", status: "running",
          }];
          if (op.type !== "reference") { window.commands.push(op); return; }
          const { command } = op;
          window.commands.push({ ...command, target: op.id });
          if (command.type === "inspectElement" && window.holdInspection) {
            await new Promise(resolve => { window.completeInspection = resolve; });
          }
          if (command.type === "inspectElement") return { element: {
            tag: "button", html: "<button>Sign in</button>", selector: "#login",
            url: op.url.split("?")[0], rect: { x: 20, y: 20, width: 100, height: 42 },
            role: "button", label: "Sign in", sensitive: false,
            styles: { display: "inline-block", color: "rgb(255, 255, 255)", "background-color": "rgb(0, 0, 0)" },
            viewport: { width: 400, height: 300 },
          } };
          if (command.type === "diagnostics") return { diagnostics: { scope: "current tab", entries: [
            command.source === "network" ? { method: "GET", url: "http://localhost/api", status: 404 } :
              { level: "error", text: "test failure" },
          ] } };
          if (command.type === "getErrors") return {
            consoleLogs: [{ id: "c1", level: "error", text: "Demo message", timestamp: 0 }], errors: [],
          };
          if (command.type === "snapshot") return { snapshot: "main\n  button Go [ref=e1]" };
          if (command.type === "screenshot") return { screenshot: { data, mimeType: "image/jpeg" } };
          return {};
        }
        case "notes_request": throw Error("no notebook");
        default: return null;
      }
    },
  };
}

for (const engine of [chromium, webkit]) {
  test(engine.name() + " opens directly, accepts early addresses and retries failed Chromium starts", async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    for (const missing of [false, true]) {
      const page = await browser.newPage({ reducedMotion: "reduce", colorScheme: missing ? "dark" : "light" });
      page.setDefaultTimeout(10000);
      await page.goto("http://127.0.0.1:" + server.httpServer.address().port);
      await page.getByRole("button", { name: "打开右侧扩展工作台" }).click();
      await page.evaluate(installBrowserHost);
      await page.evaluate(flag => {
        window.missingBrowser = flag;
        window.delayOpen = !flag;
      }, missing);
      await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
      if (missing) {
        await page.getByText("无法初始化 Chromium", { exact: false }).waitFor();
        await page.evaluate(() => { window.missingBrowser = false; });
        await page.getByRole("button", { name: "重试" }).click();
        await page.getByRole("button", { name: "关闭Demo" }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.startup), ["open", "open"]);
      } else {
        await page.waitForFunction(() => window.finishOpen !== undefined);
        const address = page.getByLabel("浏览器地址栏");
        await address.fill("localhost:3000");
        await address.press("Enter");
        assert.equal(await page.evaluate(() => window.commands.some(c => c.type === "navigate")), false);
        await page.evaluate(() => window.finishOpen());
        await page.waitForFunction(() => window.commands.some(c => c.type === "navigate"));
        assert.deepEqual(await page.evaluate(() => window.commands.filter(c => c.type === "navigate").map(c => c.url)),
          ["http://localhost:3000/"]);
        assert.deepEqual(await page.evaluate(() => window.startup), ["open"]);
        await page.getByRole("button", { name: "关闭Demo" }).click();
        await page.evaluate(() => { window.delayOpen = false; });
        await page.getByRole("button", { name: "打开右侧扩展工作台" }).click();
        await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
        await page.getByRole("button", { name: "关闭Demo" }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.startup), ["open", "open"]);
      }
      await page.close();
    }
  });

  test(engine.name() + " browses project links, manages data, and keeps find shortcuts scoped", async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 925, height: 665 } });
    page.setDefaultTimeout(5500);
    const button = name => page.getByRole("button", { name, exact: true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + server.httpServer.address().port);
    await button("打开右侧扩展工作台").click();
    await page.evaluate(installBrowserHost);
    await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
    await button("关闭Demo").waitFor();
    const address = page.getByLabel("浏览器地址栏");
    const find = page.getByLabel("在网页中查找");
    const audit = async () => {
      const result = await page.evaluate(async () => {
        const target = document.querySelector(".sl-inspector");
        const issues = (await window.axe.run(target, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
        })).violations.map(v => v.id + " " + v.nodes.map(n => n.target.join(" ")).join(" "));
        if (target.scrollWidth > target.clientWidth + 1) issues.push("horizontal overflow");
        for (const child of target.querySelectorAll("form, [role=tabpanel], [role=search]")) {
          if (child.scrollWidth > child.clientWidth + 1) issues.push("content overflow in " + child.tagName);
        }
        return issues;
      });
      assert.deepEqual(result, []);
    };
    await page.addScriptTag({path:fileURLToPath(import.meta.resolve("axe-core/axe.min.js"))});
    await address.press("Control+d");
    await button("移除书签").waitFor();
    await button("书签与历史记录").press("Enter");
    await page.getByRole("button", { name: /^打开\s*Demo/ }).waitFor();
    await audit();
    await page.getByLabel("筛选浏览记录").fill("不匹配");
    await page.getByText("没有匹配的网页").waitFor();
    await page.keyboard.press("Escape");
    await button("关闭浏览记录面板").waitFor({ state: "hidden" });
    assert.equal(await button("书签与历史记录").evaluate(el => el === document.activeElement), true);
    await address.fill("报告");
    const option = page.getByRole("option", { name: /项目报告/ });
    await option.waitFor();
    await address.press("ArrowDown");
    assert.equal(await option.getAttribute("aria-selected"), "true");
    await audit();
    await address.press("Enter");
    await page.waitForFunction(() => window.commands.some(c => c.type === "navigate" && c.url === "https://example.org/report"));
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.press("Control+f");
    assert.equal(await find.count(), 0);
    await page.keyboard.press("Escape");
    await address.press("Control+f");
    await find.waitFor();
    assert.equal(await find.evaluate(el => el === document.activeElement), true);
    await find.fill("保存");
    await page.waitForFunction(() => window.commands.some(c => c.type === "find" && c.text === "保存"));
    await find.press("Shift+Enter");
    await page.waitForFunction(() => window.commands.some(c => c.type === "find" && c.step === "previous"));
    await audit();
    await find.press("Escape");
    await find.waitFor({ state: "hidden" });
    await page.waitForFunction(() => window.commands.some(c => c.type === "focus") &&
      window.commands.some(c => c.type === "find" && !c.text));
    await address.press("Control+=");
    await address.press("Control+0");
    await page.waitForFunction(() => window.commands.filter(c => c.type === "zoom").length === 2);
    await page.emulateMedia({ colorScheme: "dark" });
    await button("下载管理").click();
    await page.getByRole("progressbar").waitFor();
    await audit();
    await page.getByRole("tab", { name: "历史", exact: true }).click();
    await button("清除历史记录").click();
    await page.getByRole("dialog").waitFor();
    await button("取消").click();
    await page.getByRole("button", { name: /^打开\s*项目报告/ }).waitFor();
    await button("清除历史记录").click();
    await button("确认清除").click();
    await page.getByText("还没有历史记录").waitFor();
    await page.getByRole("tab", { name: "书签", exact: true }).click();
    await page.getByRole("button", { name: /^打开\s*Demo/ }).waitFor();
    await button("浏览器设置").click();
    await button("退出时清除网站数据").click();
    await button("确认退出时清除").click();
    await button("撤销清除").click();
    await button("退出时清除网站数据").waitFor();
    await button("关闭Demo").click();
    await button("打开右侧扩展工作台").waitFor();
    await page.keyboard.press("Control+Shift+t");
    await button("关闭Demo").waitFor();
    assert.equal(await page.evaluate(() => window.startup.length), 2);
    assert.deepEqual(errors, []);
  });

  test(engine.name() + " applies browser settings, keeps the drawer scoped, and opens an isolated tab", async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 980, height: 680 } });
    page.setDefaultTimeout(7000);
    const button = name => page.getByRole("button", { name, exact: true });
    await page.goto("http://127.0.0.1:" + server.httpServer.address().port);
    await button("打开右侧扩展工作台").click();
    await page.evaluate(installBrowserHost);
    await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
    await button("关闭Demo").waitFor();
    await button("展开调试抽屉").click();
    await page.getByText("Demo message").waitFor();
    await page.getByRole("tab", { name: "快照" }).click();
    await page.getByText(/button Go/).waitFor();
    assert.ok(await page.evaluate(() => window.commands.some(c => c.type === "snapshot" && c.references && c.target === "t1")));
    await button("收起调试抽屉").click();
    await button("浏览器设置").click();
    await page.getByLabel("允许访问的域名").fill("localhost, *.example.org");
    await button("元素检查与审计").click();
    await button("下载与导出").click();
    await button("网络诊断与拦截").click();
    await button("保存设置").click();
    await page.getByText("已更新浏览器安全设置").waitFor();
    assert.ok(await button("选取网页元素").isDisabled());
    assert.ok(await button("开始录屏").isDisabled());
    await button("展开调试抽屉").click();
    for (const name of ["网络", "诊断"]) {
      await page.getByRole("tab", { name }).click();
      await page.getByText("此工具已在浏览器安全设置中禁用。").waitFor();
    }
    assert.ok(!await page.evaluate(() => window.commands.some(c => c.type === "networkRequests")));
    await button("收起调试抽屉").click();
    await button("浏览器设置").click();
    await page.waitForFunction(() => document.querySelector('[aria-label="允许访问的域名"]')?.value === "localhost, *.example.org");
    assert.ok(await button("导出为 PDF").isDisabled());
    await page.keyboard.press("Escape");
    await page.getByLabel("允许访问的域名").waitFor({ state: "hidden" });
    await button("浏览器设置").click();
    await button("新建独立标签页").click();
    await page.getByText("独立", { exact: true }).waitFor();
    await page.locator('[data-native-viewport="t2"]').waitFor();
    assert.equal(await button("接管浏览器").count(), 0);
    assert.equal(await button("关闭Demo").count(), 2);
    assert.deepEqual(await page.evaluate(() => window.startup), ["open", "open"]);
  });

  test(engine.name() + " browser takeover, point selection and explicit @ references", async t => {
    const browser = await engine.launch();
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1120, height: 780 } });
    t.after(() => browser.close());
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", msg => {
      if (msg.text().includes("Maximum update depth")) errors.push(msg.text());
    });
    await page.goto("http://127.0.0.1:" + server.httpServer.address().port);
    const button = name => page.getByRole("button", { name, exact: true });
    await button("打开右侧扩展工作台").click();
    await page.evaluate(installBrowserHost);
    await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
    const pick = button("选取网页元素");
    await page.waitForFunction(() => document.querySelector('[aria-label="选取网页元素"]:enabled'));
    await button("接管浏览器").press("Enter");
    await page.getByText("你已接管浏览器").waitFor();
    await button("交还控制权").press("Enter");
    await button("接管浏览器").waitFor();
    await page.evaluate(() => window.agentHandoff());
    await page.getByText("请完成登录").waitFor();
    await button("交还控制权").press("Enter");
    await button("接管浏览器").waitFor();
    await pick.press("Enter");
    await button("读取焦点元素").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await pick.getAttribute("aria-pressed"), "false");
    await pick.click();
    await page.locator(".sl-inspector canvas").click({ position: { x: 34, y: 35 } });
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/#login/).waitFor();
    const commands = await page.evaluate(() => window.commands);
    assert.equal(commands.filter(c => c.type === "mouse" && c.eventType !== "mouseMoved").length, 0);
    const found = commands.find(c => c.type === "inspectElement");
    assert.equal(found.target, "t1");
    assert.ok(found.point.x > 0 && found.point.x < 1);
    const include = dialog.getByLabel("附带局部截图");
    assert.equal(await include.isChecked(), false);
    await include.check();
    await button("添加到对话").click();
    const files = page.getByRole("group", { name: "附件" });
    await files.getByText(/browser-element/).first().waitFor();
    assert.equal(await files.locator("img").count(), 1);
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.click();
    await page.evaluate(() => { window.commands = []; });
    await page.keyboard.insertText("@浏览器截图");
    await page.getByRole("option", { name: /浏览器截图/ }).waitFor();
    assert.equal(await page.evaluate(() => window.commands.some(c => c.type === "screenshot")), false);
    await page.keyboard.press("Enter");
    await dialog.getByRole("img").waitFor();
    await button("取消").click();
    assert.equal(await files.locator("img").count(), 1);
    for (const [label, result] of [["控制台错误", "test failure"], ["失败的网络请求", "404"], ["当前网页", "ref=e1"]]) {
      await editor.click();
      await page.keyboard.insertText("@" + label);
      await page.getByRole("option", { name: new RegExp(label) }).waitFor();
      await page.keyboard.press("Enter");
      await dialog.getByText(new RegExp(result)).waitFor();
      const content = await dialog.locator("pre").textContent();
      assert.ok(!content.includes("token=hidden"));
      if (label === "当前网页") assert.ok(content.includes("main\n  button Go"));
      else assert.ok(content.includes("当前标签页"));
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    // A late response must not be copied into another tab after close.
    await page.evaluate(() => { window.holdInspection = true; });
    await pick.click();
    await button("读取焦点元素").click();
    await page.waitForFunction(() => !!window.completeInspection);
    await button("关闭Demo").click();
    await button("打开右侧扩展工作台").click();
    await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
    await button("关闭Demo").waitFor();
    await page.evaluate(() => { window.holdInspection = false; window.completeInspection(); });
    await page.waitForFunction(() => document.querySelector('[aria-label="选取网页元素"]:enabled'));
    assert.equal(await dialog.count(), 0);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 900, height: 650 });
    await pick.press("Enter");
    await button("读取焦点元素").press("Enter");
    await dialog.waitFor();
    assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    assert.equal(await page.locator(".sl-inspector form").first().evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await page.addScriptTag({path:fileURLToPath(import.meta.resolve("axe-core/axe.min.js"))});
    const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('[role="dialog"]'), {
      runOnly: { type: "tag", values: ["wcag2a","wcag2aa","wcag21a","wcag21aa"] },
    })).violations.map(v => v.id));
    assert.deepEqual(violations, []);
    assert.deepEqual(errors, []);
  });
}
