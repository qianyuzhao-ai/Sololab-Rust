import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { createServer } from "vite";
import { streamTests } from "./stream.mjs";
import { canvasTests } from "./canvas.mjs";
import { notesTests } from "./notes.mjs";

let server;
let base;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    cacheDir: "node_modules/.vite-a11y",
    server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false, ws: false, watch: null },
  });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(() => server?.close());

const axe = fileURLToPath(import.meta.resolve("axe-core/axe.min.js"));
async function checkAccessibility(page) {
  const issues = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations"],
    });
    return result.violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)]);
  });
  assert.deepEqual(issues, []);
}

function focused(locator) {
  return locator.and(locator.page().locator(":focus")).waitFor();
}

for (const engine of [chromium, webkit]) {
  describe(engine.name(), () => {
    let browser;
    before(async () => { browser = await engine.launch(); });
    after(() => browser?.close());

    async function open(t, path, fixture) {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      page.setDefaultTimeout(10_000);
      t.after(() => page.close());
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      t.after(() => assert.deepEqual(errors, []));
      await fixture?.(page);
      await page.goto(base + path);
      await page.addScriptTag({ path: axe });
      return page;
    }

    test("a controlled dialog returns focus to its button on Escape", async (t) => {
      const page = await open(t, "/kitchen-sink#components");
      const trigger = page.getByRole("button", { name: "重命名对话", exact: true });
      await trigger.press("Enter");
      await focused(page.getByRole("textbox", { name: "新标题" }));
      await page.keyboard.press("Escape");
      await focused(trigger);
    });

    test("ImageLightbox fits wide images without clipping, supports zoom controls, and passes a11y", async (t) => {
      const page = await open(t, "/kitchen-sink#components");
      await page.setViewportSize({ width: 720, height: 600 });
      const trigger = page.getByRole("button", { name: "宽图预览 (976×408)" });
      await trigger.press("Enter");

      const dialog = page.getByRole("dialog", { name: "录音预览" });
      const stage = dialog.locator('[data-slot="lightbox-stage"]');
      const image = stage.locator("img");
      await image.waitFor();

      // Wait until natural dimensions have been measured and fitted inside the stage.
      await page.waitForFunction(() => {
        const img = document.querySelector('[data-slot="lightbox-stage"] img');
        const box = document.querySelector('[data-slot="lightbox-stage"]');
        if (!img || !box) return false;
        const ir = img.getBoundingClientRect();
        const br = box.getBoundingClientRect();
        return ir.width > 0 && ir.left >= br.left - 1 && ir.right <= br.right + 1 && ir.top >= br.top - 1 && ir.bottom <= br.bottom + 1;
      });

      const initialStage = await stage.boundingBox();
      const initialImage = await image.boundingBox();
      assert.ok(initialImage.width <= initialStage.width + 1);
      assert.ok(initialImage.height <= initialStage.height + 1);
      assert.ok(initialImage.x >= initialStage.x - 1);
      assert.ok(initialImage.x + initialImage.width <= initialStage.x + initialStage.width + 1);

      // Verify accessibility in both light and dark modes while the lightbox is open.
      await checkAccessibility(page);
      await page.evaluate(() => {
        document.documentElement.classList.add("dark");
        document.documentElement.dataset.theme = "dark";
      });
      await checkAccessibility(page);

      // Zoom in via button, then reset via keyboard "0".
      const beforeZoom = (await image.boundingBox()).width;
      await dialog.getByRole("button", { name: "放大" }).click();
      await dialog.getByRole("button", { name: "放大" }).click();
      const afterZoom = (await image.boundingBox()).width;
      assert.ok(afterZoom > beforeZoom + 20);

      await page.keyboard.press("0");
      const afterReset = (await image.boundingBox()).width;
      assert.ok(Math.abs(afterReset - beforeZoom) < 2);

      // Escape closes the lightbox and returns focus to the trigger button.
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await focused(trigger);
    });

    test("NativeSelect keeps the system list keyboard accessible", async (t) => {
      const page = await open(t, "/kitchen-sink#components");
      const select = page.getByRole("combobox", { name: "新聊天的默认模型" });
      await select.focus();
      await focused(select);
      await select.press("g");
      assert.equal(await select.inputValue(), "GPT-5.4");
      assert.ok(await page.getByRole("combobox", { name: "可用的本地模型" }).isDisabled());
      await checkAccessibility(page);
    });

    for (const component of ["DropdownMenu", "ActionMenu"]) {
      test(`${component} isolates the background and restores keyboard focus`, async (t) => {
        const page = await open(t, "/kitchen-sink#components");
        const trigger = page.locator(`[data-example="${component}"] button`).first();
        await trigger.waitFor();
        // Simulate other application-owned regions outside this portal.
        await page.evaluate(() => {
          const inactive = document.createElement("div");
          inactive.inert = true;
          inactive.id = "inactive";
          const live = document.createElement("div");
          live.setAttribute("aria-live", "polite");
          live.id = "updates";
          document.body.append(inactive, live);
        });

        await trigger.press("Enter");
        const popup = page.getByRole("menu");
        await popup.waitFor();
        assert.equal(await popup.evaluate((menu) => getComputedStyle(menu).opacity), "1");
        await page.locator('[role="menu"] :focus').waitFor();
        assert.ok(await trigger.evaluate((button) => Boolean(button.closest("[inert]"))));
        assert.equal(await page.locator("#updates").evaluate((el) => el.closest("[inert],[aria-hidden=true]") === null), true);
        await checkAccessibility(page);
        for (const key of ["Tab", "Shift+Tab"]) {
          await page.keyboard.press(key);
          assert.ok(await popup.evaluate((el) => el.contains(document.activeElement)));
        }

        if (component === "DropdownMenu") {
          await page.keyboard.press("ArrowDown");
          const sub = page.getByRole("menuitem", { name: "会话排序" });
          await focused(sub);
          await page.keyboard.press("ArrowRight");
          await focused(page.getByRole("menuitemradio").first());
          await checkAccessibility(page);
          await page.keyboard.press("ArrowLeft");
          await focused(sub);
        }

        await page.keyboard.press("Escape");
        await focused(trigger);
        assert.deepEqual(await page.locator("[inert]").evaluateAll((nodes) => nodes.map((el) => el.id)), ["inactive"]);
      });
    }

    // The web bridge normally returns no projects or session history.
    async function workspace(page, extra = "", provider = "codex") {
      await page.route("**/src/bridge/tauriBridge.ts*", async (route) => {
        const response = await route.fetch();
        const fixture = `
          tauriBridge.listWorkspaces = async () => [{ id: "sample", name: "演示项目", rootPath: "/sample" }];
          tauriBridge.listAgentPresets = async () => [{
            provider: "${provider}", displayName: "${provider === "agy" ? "Antigravity" : "Codex"}", acpReady: true, cliInstalled: true,
            acpCommand: "example", acpArgs: [], handshakeOk: false,
          }];
          tauriBridge.listSessions = async () => [{
            sessionId: "test", cwd: "/elsewhere", title: "示例会话", updatedAt: "2026-01-01T00:00:00Z",
          }];
        `;
        await route.fulfill({ response, body: (await response.text()) + fixture + extra });
      });
    }

    test("slash menu scrolls through skills and inserts CLI syntax before sending", async t => {
      const page = await open(t, "/", page => workspace(page, `
        tauriBridge.subscribeEvents = async listener => {
          window.emit = event => listener({ sessionId: "fresh", ...event });
          return () => {};
        };
        tauriBridge.startSession = async ({ provider, preview }) => {
          if (!preview) window.emit({
            type: "available_commands_updated",
            commands: [...Array.from({length: 20}, (_, i) => ({name: "$design-" + i})), {name: "compact"}],
          });
          return { provider, sessionId: preview ? "preview" : "fresh", acpSessionId: "new", cwd: "/sample" };
        };
        window.prompts = [];
        tauriBridge.sendPrompt = async (_, text) => {
          window.prompts.push(text);
          window.emit({ type: "turn_completed", stopReason: "end_turn" });
        };
      `));
      await page.emulateMedia({ colorScheme: engine === webkit ? "dark" : "light" });
      const input = page.getByRole("textbox", { name: "输入消息" });
      await input.click();
      await page.keyboard.insertText("hello");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => window.prompts.length);
      await input.click();
      await page.keyboard.insertText("/");
      const menu = page.getByRole("listbox", { name: "指令" });
      await menu.getByText("压缩上下文").waitFor();
      assert.equal(await menu.getByRole("option").count(), 21);
      await page.keyboard.press("ArrowUp");
      assert.ok(await menu.evaluate(el => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth));
      await page.keyboard.press("Tab");
      assert.equal((await input.innerText()).trim(), "$design-19");
      await page.keyboard.insertText("check");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => window.prompts.length === 2);
      assert.equal(await page.evaluate(() => window.prompts[1]), "$design-19 check");
      await input.click();
      await page.keyboard.insertText("/压缩");
      await page.keyboard.press("Enter");
      assert.equal((await input.innerText()).trim(), "/compact");
      assert.equal(await page.evaluate(() => window.prompts.length), 2);
      await focused(input);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => window.prompts.length === 3);
      assert.equal(await page.evaluate(() => window.prompts[2].trim()), "/compact");
    });

    streamTests({ open, workspace, checkAccessibility, focused });
    test("agent notification switches persist independently", async t => {
      const page = await open(t, "/", page => workspace(page, ""));
      const button = name => page.getByRole("button", { name, exact: true });
      const choice = page.getByRole("switch", { name: "需要选择" });
      const completion = page.getByRole("switch", { name: "任务完成" });
      const show = async () => {
        await button("设置").click();
        await button("通知").click();
        await choice.waitFor();
      };
      await show();
      assert.ok(await choice.isChecked());
      assert.ok(await completion.isChecked());
      await choice.press("Space");
      await focused(choice);
      await page.reload();
      await page.addScriptTag({ path: axe });
      await page.emulateMedia({ colorScheme: "dark" });
      await show();
      assert.equal(await choice.isChecked(), false);
      assert.ok(await completion.isChecked());
      await completion.click();
      await choice.click();
      assert.equal(await completion.isChecked(), false);
      assert.ok(await choice.isChecked());
      await checkAccessibility(page);
    });

    notesTests({ open, workspace, checkAccessibility, engine });
    canvasTests({ open, checkAccessibility, workspace, focused });

    test("sidebar context menus have a name and respect the next focus target", async (t) => {
      const page = await open(t, "/", workspace);
      const row = page.getByRole("button", { name: "演示项目", exact: true });
      const context = page.getByRole("menu", { name: "演示项目", exact: true });
      await row.click({ button: "right" });
      await context.waitFor();
      assert.equal(await context.evaluate((menu) => getComputedStyle(menu).opacity), "1");
      assert.equal(await row.evaluate((el) => el.closest("[inert]") === null), true);
      await checkAccessibility(page);
      await page.keyboard.press("Escape");
      await focused(row);

      await page.keyboard.press("Shift+F10");
      await focused(context.getByRole("menuitem", { name: "置顶" }));
      const other = page.getByRole("button", { name: "项目添加方式" });
      await other.focus();
      await context.waitFor({ state: "detached" });
      await focused(other);
    });

    test("a dialog opened from a menu returns focus to the surviving opener", async (t) => {
      const page = await open(t, "/", workspace);
      const actions = page.getByRole("button", { name: "项目 演示项目 操作" });
      await actions.press("Enter");
      await page.getByRole("menuitem", { name: "移除项目" }).click();
      const dialog = page.getByRole("dialog", { name: "移除项目" });
      await focused(dialog.getByRole("button", { name: "取消" }));
      await page.keyboard.press("Escape");
      await focused(actions);

      const session = page.getByRole("button", { name: "示例会话", exact: true });
      await session.press("Shift+F10");
      const menu = page.getByRole("menu", { name: "示例会话" });
      await menu.getByRole("menuitem", { name: "重命名" }).click();
      await focused(page.getByRole("textbox", { name: "聊天名称" }));
      await page.keyboard.press("Escape");
      await focused(session);
    });

    test("pinning follows the remounted row and unpinning respects a collapsed group", async (t) => {
      const page = await open(t, "/", workspace);
      const row = page.getByRole("button", { name: "演示项目", exact: true });
      await page.getByRole("button", { name: "项目 演示项目 操作" }).press("Enter");
      await focused(page.getByRole("menuitem", { name: "置顶" }));
      await page.keyboard.press("Enter");
      await focused(row);

      const group = page.getByRole("button", { name: "项目", exact: true });
      await group.click();
      await row.press("Shift+F10");
      await focused(page.getByRole("menuitem", { name: "取消置顶" }));
      await page.keyboard.press("Enter");
      await focused(group);
      assert.equal(await group.getAttribute("aria-expanded"), "false");
    });
  });
}
