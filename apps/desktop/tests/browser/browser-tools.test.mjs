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

// Only the IPC boundary is simulated. Exercise the real pane, frame canvas,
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
  const tabs = [{ id: "t1", active: true, title: "Demo", url: "http://localhost/login?token=hidden" }];
  const state = { actions: [], owners: {}, pause: null };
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
  window.changePage = () => {
    tabs[0] = { ...tabs[0], url: "http://localhost/settings" };
    window.emitBrowser({ type: "tabs", tabs: structuredClone(tabs) });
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
          window.startup.push("check");
          return { installed: !window.missingBrowser, chromeReady: !window.missingBrowser };
        case "browser_install":
          window.missingBrowser = false;
          return { installed: true, chromeReady: true };
        case "browser_get_security": return { allowedDomains: [], denyActions: [] };
        case "browser_attach": {
          window.startup.push("attach");
          if (window.missingBrowser) throw Error("missing browser");
          if (window.delayAttach) await new Promise(resolve => { window.finishAttach = resolve; });
          const emit = args.onEvent.onmessage;
          window.emitBrowser = emit;
          emit({ type: "frame", seq: 1, data, metadata: { deviceWidth: 400, deviceHeight: 300 } });
          return { sessionName: "test", tabs, recording: { active: false }, routes: [] };
        }
        case "browser_control":
          if (args.action === "pause") state.pause = { sessionId: null, reason: null };
          if (args.action === "resume") { state.pause = null; state.actions = []; }
          return structuredClone(state);
        case "browser_input":
          if (args.input.type === "mouse") window.commands.push(args.input);
          return;
        case "browser_command": {
          const { command } = args;
          window.commands.push(command);
          if (command.type === "inspectElement" && window.holdInspection) {
            await new Promise(resolve => { window.completeInspection = resolve; });
          }
          if (command.type === "inspectElement") return { element: {
            tag: "button", html: "<button>Sign in</button>", selector: "#login",
            url: command.page.url.split("?")[0], rect: { x: 20, y: 20, width: 100, height: 42 },
            role: "button", label: "Sign in", sensitive: false,
            styles: { display: "inline-block", color: "rgb(255, 255, 255)", "background-color": "rgb(0, 0, 0)" },
            viewport: { width: 400, height: 300 },
          } };
          if (command.type === "diagnostics") return { diagnostics: { entries: [
            command.source === "network" ? { method: "GET", url: "http://localhost/api", status: 404 } :
              { level: "error", text: "test failure" },
          ] } };
          if (command.type === "snapshot") return { snapshot: "main\n  button Go [ref=e1]" };
          if (command.type === "screenshot") return { screenshot: { data, mimeType: "image/jpeg" } };
          return { tabs };
        }
        case "notes_request": throw Error("no notebook");
        default: return null;
      }
    },
  };
}

for (const engine of [chromium, webkit]) {
  test(engine.name() + " opens directly, accepts early addresses and diagnoses only failed starts", async t => {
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
        window.delayAttach = !flag;
      }, missing);
      await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
      if (missing) {
        await page.getByRole("button", { name: "一键安装到隔离目录" }).click();
        await page.waitForFunction(() => window.startup.length === 3);
        assert.deepEqual(await page.evaluate(() => window.startup), ["attach", "check", "attach"]);
      } else {
        await page.waitForFunction(() => window.finishAttach !== undefined);
        const address = page.getByLabel("浏览器地址栏");
        await address.fill("localhost:3000");
        await address.press("Enter");
        assert.equal(await page.evaluate(() => window.commands.some(c => c.type === "navigate")), false);
        await page.evaluate(() => window.finishAttach());
        await page.waitForFunction(() => window.commands.some(c => c.type === "navigate"));
        assert.deepEqual(await page.evaluate(() => window.commands.filter(c => c.type === "navigate").map(c => c.url)),
          ["http://localhost:3000/"]);
        assert.deepEqual(await page.evaluate(() => window.startup), ["attach"]);
        await page.getByRole("button", { name: "关闭Demo" }).click();
        await page.evaluate(() => { window.delayAttach = false; });
        await page.getByRole("button", { name: "打开右侧扩展工作台" }).click();
        await page.getByRole("group", { name: "打开工具" }).getByRole("button", { name: "浏览器" }).click();
        await page.getByRole("button", { name: "关闭Demo" }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.startup), ["attach", "attach"]);
      }
      await page.close();
    }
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
    assert.equal(found.page.tabId, "t1");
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
      else assert.ok(content.includes("所有标签页"));
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    // A late response must not be copied into a draft after navigation.
    await page.evaluate(() => { window.holdInspection = true; });
    await pick.click();
    await button("读取焦点元素").click();
    await page.waitForFunction(() => !!window.completeInspection);
    await page.evaluate(() => window.changePage());
    await page.waitForFunction(() => document.querySelector('[aria-label="浏览器地址栏"]')?.value.includes("/settings"));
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
