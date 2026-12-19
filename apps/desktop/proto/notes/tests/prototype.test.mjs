import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { createServer } from "vite";
import {
  addDaily, daily, flatten, isPageTree, localDay, migratePages, newPage, pageTree, references, seed, toggleTask,
} from "../library.mjs";
import { agentContext, mentionQuery, noteOptions } from "../mentions.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const axe = fileURLToPath(import.meta.resolve("axe-core/axe.min.js"));

test("mentions distinguish identical titles and only load selected pages", () => {
  const pages = [...seed(), newPage("每周复盘", "work")];
  const tree = pageTree(pages);
  const duplicates = noteOptions(tree, "review", "每周复盘");
  assert.deepEqual(duplicates.map(p => p.path), ["个人", "工作文档"]);
  assert.equal(duplicates[0].current, true);
  assert.equal(mentionQuery("请看@每周复盘").query, "每周复盘");
  assert.equal(mentionQuery("参考 ＠Rust 学习").query, "Rust 学习");
  assert.equal(mentionQuery("mail@example.com"), null);
  const id = duplicates[1].page.id;
  tree.byId.get(id).title = "工作周报";
  const context = agentContext(["参考 ", { pageId: id }, { pageId: id }, " 和 @个人"], pages, 3);
  assert.deepEqual(context.notes.map(n => n.title), ["工作周报"]);
  assert.deepEqual(context.notes[0].path, ["工作文档"]);
  assert.equal(agentContext([{ pageId: "missing" }], pages, 3), null);
  const content = agentContext([{ pageId: "product" }, { pageId: "reading" }], pages, 3);
  assert.equal(content.notes.length, 2);
  assert.match(content.notes[0].text, /- \[ \] 没有今日笔记时自动创建/);
  assert.match(content.notes[0].text, /位置\t主要用途/);
  assert.match(content.notes[1].text, /\[\[Rust 学习笔记\]\]/);
  assert.doesNotMatch(content.notes[1].text, /所有权与借用/);
  assert.doesNotMatch(agentContext([{ pageId: "memory" }], pages, 3).notes[0].text, /讨论需求时使用中文/);
});

test("opening an old library preserves IDs, content, favorites and links, with one editable parent per group", () => {
  const old = seed().filter(p => p.parentId === "learning")
    .map(({ parentId, ...page }) => ({ ...page, group: "学习笔记" }));
  old.push({ id: "custom", group: "我的页面", title: "学习笔记", tags: [], blocks: [] });
  const before = structuredClone(old);
  const pages = migratePages(old);
  const tree = pageTree(pages);
  assert.deepEqual(old, before);
  assert.ok(isPageTree(pages));
  assert.equal(tree.childrenOf(null).length, 2);
  assert.equal(tree.byId.get("learning").blocks[0].type, "paragraph");
  assert.equal(tree.byId.get("custom").parentId, null);
  assert.deepEqual(tree.childrenOf("learning").map(({ parentId, ...page }) => page),
    before.slice(0, 2).map(({ group, ...page }) => page));
  assert.ok(references(tree.byId.get("reading").blocks, "rust"));
  assert.ok(pages.every(p => !("group" in p)));
  assert.deepEqual(migratePages(JSON.parse(JSON.stringify(pages))), pages);
});

test("page ancestry uses IDs and cannot create loops or lose descendants", () => {
  const child = newPage("重名页面", "preferences");
  const parent = newPage("重名页面");
  const pages = [...seed(), child, parent];
  const tree = pageTree(pages);
  assert.deepEqual(tree.ancestors(child.id).map(p => p.id), ["memory", "preferences"]);
  assert.equal(tree.canMove("memory", child.id), false);
  assert.equal(tree.canMove("preferences", "preferences"), false);
  assert.equal(tree.canMove(child.id, "missing"), false);
  assert.equal(tree.canMove("preferences", null), true);
  assert.equal(tree.canMove("preferences", parent.id), true);
  assert.equal(isPageTree([...pages, child]), false);
  assert.equal(isPageTree([...pages, newPage("孤立", "missing")]), false);
  assert.equal(isPageTree(pages.map(p => p.id === "memory" ? { ...p, parentId: child.id } : p)), false);
});

test("daily notes share an editable parent and stay addressable after a rename", () => {
  const day = daily(new Date(2026, 11, 19));
  const first = addDaily([], day);
  first[0].title = "我的日记";
  assert.equal(addDaily(first, day), first);
  const next = addDaily(first, daily(new Date(2026, 11, 20)));
  assert.ok(isPageTree(next));
  assert.equal(next.length, 3);
  assert.equal(pageTree(next).ancestors(next[2].id)[0].title, "我的日记");
});

test("daily keys, references and nested tasks originate in the document", () => {
  const day = new Date(2026, 11, 19, 23, 59);
  assert.equal(daily(day).id, "2026-12-19");
  assert.equal(localDay(new Date(2026, 11, 20)), "2026-12-20");
  const pages = seed();
  assert.equal(pages.filter(p => references(p.blocks, "reading")).length, 2);
  const original = pages.find(p => p.id === "product").blocks;
  const target = original[2].children[0].id;
  const updated = toggleTask(original, target);
  assert.equal(original[2].children[0].props.checked, false);
  assert.equal(updated[2].children[0].props.checked, true);
  assert.deepEqual(flatten(original).map(b => b.id), flatten(updated).map(b => b.id));
});

async function scan(page) {
  await page.addScriptTag({ path: axe });
  const issues = await page.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"] },
    });
    return report.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
  });
  assert.deepEqual(issues, []);
}

async function checkPageIcons(page) {
  const tree = page.locator(".page-tree");
  const parent = tree.getByRole("button", { name: "Agent 记忆", exact: true });
  const child = tree.getByRole("button", { name: "日常写作偏好", exact: true });
  const label = parent.locator(".cut");
  const icon = parent.locator("svg");
  const toggle = tree.locator(".page-toggle").filter({ has: page.getByRole("button", { name: /Agent 记忆/ }) });
  const opacity = () => toggle.evaluate(node => getComputedStyle(node).opacity);
  const center = async target => {
    const { x, y, width, height } = await target.boundingBox();
    return [x + width / 2, y + height / 2];
  };

  await page.mouse.move(700, 80);
  const origin = await center(icon);
  const labelX = (await label.boundingBox()).x;
  assert.equal(origin[0], (await center(page.locator(".shortcuts button").first().locator("svg")))[0]);
  assert.equal(await opacity(), "0");
  await label.hover();
  assert.equal(await opacity(), "1");
  assert.equal(await icon.isVisible(), false);
  assert.deepEqual(await center(toggle.locator("svg.lucide-chevron-down")), origin);
  assert.equal((await label.boundingBox()).x, labelX);
  await page.mouse.click(...origin);
  assert.equal(await child.count(), 0);
  assert.deepEqual(await center(toggle.locator("svg.lucide-chevron-right")), origin);
  assert.equal((await label.boundingBox()).x, labelX);
  await page.mouse.move(700, 80);
  assert.equal(await opacity(), "0");
  assert.deepEqual(await center(icon), origin);
  await page.mouse.click(...origin);
  await child.hover();
  assert.equal(await opacity(), "0");
  assert.ok(await child.locator("svg.lucide-file-text").isVisible());
  assert.deepEqual(await center(icon), origin);
  assert.equal((await label.boundingBox()).x, labelX);
  await toggle.locator("button").press("Space");
  assert.equal(await opacity(), "1");
  assert.equal(await icon.isVisible(), false);
  await page.keyboard.press("Enter");
  assert.ok(await child.isVisible());
}

async function checkMentions(page, url) {
  const box = page.getByRole("textbox", { name: "输入消息" });
  const title = page.getByLabel("笔记标题", { exact: true });
  const list = page.getByRole("listbox", { name: "引用笔记" });
  const sent = page.getByRole("log");
  const press = key => page.keyboard.press(key);
  const type = value => page.keyboard.insertText(value);
  const headers = { "x-notes-prototype": "1", "content-type": "application/json" };
  const context = async () => JSON.parse((await promisify(execFile)(process.execPath, ["read-context.mjs"], {
    cwd: root, env: { ...process.env, NOTES_PORT: new URL(url).port },
  })).stdout);
  assert.equal(await page.locator(".agent-form label, .agent-form select, .agent h2").count(), 0);
  assert.equal(await context(), null);
  await box.click();
  await type("mail@example.com");
  assert.equal(await list.count(), 0);
  await press("Shift+Enter");
  await type("请读@");
  await list.waitFor();
  assert.match(await list.getByRole("option", { selected: true }).innerText(), /如何阅读一个开源项目/);
  await scan(page);
  await press("ArrowDown");
  await press("ArrowUp");
  await press("Enter");
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "reading");
  assert.equal(await sent.locator("p").count(), 0);
  await title.fill("阅读开源项目");
  await box.getByText("@阅读开源项目").waitFor();
  await page.locator(".note-link").first().click();
  assert.equal(await title.inputValue(), "Rust 学习笔记");
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "reading");
  await box.click();
  await press("End");
  await type("以及 @Rust");
  await list.getByRole("option", { name: /Rust 学习笔记/ }).click();
  assert.equal(await box.locator(".mention").count(), 2);
  await type("中的学习方法");
  await press("Enter");
  await sent.locator("p").waitFor();
  assert.equal(await sent.getByRole("link").count(), 2);
  const message = await context();
  assert.deepEqual(message.notes.map(n => n.pageId), ["reading", "rust"]);
  assert.equal(message.notes[0].title, "阅读开源项目");
  assert.match(message.notes[0].text, /拼音输入/);
  assert.match(message.notes[1].text, /fn length/);
  assert.deepEqual(message.notes[0].path, ["学习笔记"]);
  assert.equal(await box.locator(".mention").count(), 0);
  await sent.getByText("@阅读开源项目").click();
  assert.equal(await title.inputValue(), "阅读开源项目");
  await title.fill("如何阅读一个开源项目");
  await box.click();
  await type("@无此页面");
  await list.getByText("没有匹配的笔记").waitFor();
  await press("Escape");
  await type(" 就当普通文字");
  assert.equal(await list.count(), 0);
  await box.fill("");
  await type("＠Rust");
  await press("Enter");
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "rust");
  await press("Backspace");
  assert.equal(await box.locator(".mention").count(), 0);
  assert.ok(await page.getByRole("button", { name: "发送消息" }).isDisabled());
  await type("@");
  await press("Tab");
  await press("Enter");
  await sent.locator("p").nth(1).waitFor();
  const latest = await context();
  assert.deepEqual(latest.notes.map(n => n.title), ["如何阅读一个开源项目"]);
  assert.equal((await fetch(url + "/api/agent/context")).status, 403);
  const post = async value => fetch(url + "/api/agent/context", { method: "POST", headers, body: JSON.stringify(value) });
  assert.equal((await post({ revision: latest.revision - 1, parts: [{ pageId: "rust" }] })).status, 409);
  assert.equal((await post({ revision: latest.revision, parts: [{ pageId: "missing" }] })).status, 404);
  assert.deepEqual(await context(), latest);
  assert.ok(await box.evaluate(el => el === document.activeElement));
  await type("继续读 @个人");
  await list.waitFor();
  await press("Enter");
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "personal");
  await page.route("**/api/agent/context", route => route.fulfill({ status: 409, json: {} }), { times: 1 });
  await press("Enter");
  await page.locator(".chat-error").waitFor();
  assert.ok(await box.evaluate(el => el === document.activeElement));
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "personal");
  assert.deepEqual(await context(), latest);
  await page.getByRole("button", { name: "发送消息" }).click();
  await sent.locator("p").nth(2).waitFor();
  assert.ok(await box.evaluate(el => el === document.activeElement));
  const retry = await context();
  assert.deepEqual(retry.notes.map(n => n.pageId), ["personal"]);
  await press("Shift+Digit2");
  await list.getByRole("option", { selected: true }).waitFor();
  await press("Enter");
  await page.getByRole("button", { name: "回到独立笔记空间" }).click();
  assert.equal(await box.count(), 0);
  await page.getByRole("button", { name: "在工作台打开" }).click();
  assert.equal(await box.locator(".mention").getAttribute("data-page-id"), "reading");
  await box.click();
  await press("End");
  await press("Backspace");
  await type("只发文字 @Rust");
  await list.waitFor();
  await press("Escape");
  await press("Enter");
  await sent.locator("p").nth(3).waitFor();
  assert.deepEqual(await context(), { revision: retry.revision, parts: ["只发文字 @Rust"], notes: [] });
  await scan(page);
}

async function checkHierarchy(page) {
  const tree = page.locator(".page-tree");
  const title = page.getByLabel("笔记标题", { exact: true });
  const body = page.locator(".bn-editor p").first();
  const button = (name, from = page) => from.getByRole("button", { name, exact: true });
  const newChild = async name => {
    await page.getByRole("heading", { name: "新建子页面" }).waitFor();
    await page.getByLabel("新笔记标题").fill(name);
    await button("创建").click();
    await page.waitForFunction(name => document.querySelector("h1 input")?.value === name, name);
    await page.waitForFunction(() => document.activeElement?.classList.contains("bn-editor"));
  };
  const move = async () => {
    await button("页面操作").click();
    await page.getByRole("menuitem", { name: "移动到…" }).click();
    return page.getByLabel("上级页面", { exact: true });
  };
  await button("Agent 记忆", tree).click();
  assert.equal(await title.inputValue(), "Agent 记忆");
  await button("收起「Agent 记忆」的子页面").press("Enter");
  assert.equal(await button("日常写作偏好", tree).count(), 0);
  assert.equal(await title.inputValue(), "Agent 记忆");
  await title.fill("长期偏好");
  await body.click();
  await page.keyboard.insertText("跨会话记录");
  await button("展开「长期偏好」的子页面").waitFor();
  await button("日常写作偏好", page.locator(".subpages")).click();
  await button("日常写作偏好", tree).waitFor();
  await page.locator(".breadcrumb").getByText("长期偏好").click();
  assert.match(await body.innerText(), /跨会话记录/);
  await button("新建子页面", page.locator(".subpages")).click();
  await newChild("代码约定");
  await button("收起「长期偏好」的子页面").click();
  assert.equal(await title.inputValue(), "代码约定");
  await button("展开「长期偏好」的子页面").press("Space");
  await button("个人", tree).click();
  await button("代码约定", tree).focus();
  // macOS WebKit uses Option-Tab for keyboard access to all controls.
  const optionTab = process.platform === "darwin" && page.context().browser().browserType() === webkit;
  await page.keyboard.press(optionTab ? "Alt+Tab" : "Tab");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "在「代码约定」下新建子页面");
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement.parentElement).opacity), "1");
  await page.keyboard.press("Enter");
  await newChild("命名规范");
  assert.deepEqual(await page.locator(".breadcrumb a").allTextContents(), ["长期偏好", "代码约定"]);
  await page.locator(".save").getByText("已保存").waitFor();
  await page.reload();
  assert.equal(await title.inputValue(), "命名规范");
  await page.locator(".breadcrumb").getByText("长期偏好").click();
  assert.match(await body.innerText(), /跨会话记录/);
  const destination = await move();
  await destination.waitFor();
  assert.equal(await destination.locator("option").filter({ hasText: "命名规范" }).count(), 0);
  await destination.selectOption("personal");
  await button("移动").click();
  await page.locator(".breadcrumb").getByText("个人").waitFor();
  await button("命名规范", tree).click();
  await button("上级页面列表").click();
  await page.getByRole("menuitem", { name: "个人", exact: true }).click();
  await button("长期偏好", page.locator(".subpages")).click();
  const toRoot = await move();
  await toRoot.selectOption({ label: "顶层" });
  await button("移动").click();
  await page.locator(".save").getByText("已保存").waitFor();
  await page.reload();
  assert.equal(await title.inputValue(), "长期偏好");
  assert.equal(await page.locator(".breadcrumb a").count(), 0);
  assert.equal(await page.locator(".subpages [data-slot=navigation-item]").count(), 2);
  await scan(page);
  await button("在工作台打开").click();
  await page.getByRole("separator").first().press("Home");
  await button("代码约定", page.locator(".subpages")).click();
  await button("返回「长期偏好」").click();
  assert.equal(await title.inputValue(), "长期偏好");
  assert.ok(await page.locator(".reading").evaluate(n => n.scrollWidth === n.clientWidth));
  await button("回到独立笔记空间").click();
  await page.setViewportSize({ width: 375, height: 700 });
  await tree.waitFor({ state: "hidden" });
  await button("代码约定", page.locator(".subpages")).click();
  await button("返回「长期偏好」").click();
  assert.equal(await title.inputValue(), "长期偏好");
  assert.ok(await page.locator(".paper .bar").evaluate(n => n.scrollWidth === n.clientWidth));
  await button("在工作台打开").click();
  const composer = await page.locator(".agent-form").boundingBox();
  assert.ok(composer.y + composer.height >= 680);
  assert.ok((await page.locator(".agent").boundingBox()).height < 200);
  await button("回到独立笔记空间").click();
}

for (const engine of [chromium, webkit]) {
  test(engine.name() + " · notes workspace", async t => {
    process.env.NOTES_PROBE_MEMORY = "1";
    const server = await createServer({
      root, cacheDir: "node_modules/.vite-tests",
      server: { port: 1467, strictPort: false, hmr: false, ws: false, watch: null },
    });
    await server.listen();
    t.after(() => server.close());
    const url = "http://127.0.0.1:" + server.httpServer.address().port;
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1130, height: 800 },
      reducedMotion: "reduce", colorScheme: engine === webkit ? "dark" : "light",
    });
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    page.setDefaultTimeout(8000);
    const button = name => page.getByRole("button", { name, exact: true });
    const input = name => page.getByLabel(name, { exact: true });
    const saved = () => page.locator(".save").getByText("已保存").waitFor();
    const first = page.locator(".bn-editor p").first();
    await page.goto(url);
    await first.waitFor();
    await scan(page);
    await t.test("parent icons swap with chevrons in place on hover and keyboard focus", () => checkPageIcons(page));

    const initial = await first.innerText();
    await first.click();
    await page.keyboard.insertText("拼音输入");
    await saved();
    assert.match(await first.innerText(), /拼音输入/);
    await button("撤销").click();
    assert.equal(await first.innerText(), initial);
    await button("重做").click();
    assert.match(await first.innerText(), /拼音输入/);
    await saved();
    await page.reload();
    assert.match(await first.innerText(), /拼音输入/);

    await button("快速捕获").click();
    await input("随手记录").fill("测试捕获 #阅读");
    await button("追加到今天").click();
    await button("查看").click();
    await page.locator(".bn-editor").getByText(/测试捕获/).waitFor();
    await button("快速捕获").click();
    await input("随手记录").fill("第二条");
    await button("追加到今天").click();
    await button("查看").click();
    await saved();
    await page.reload();
    await page.locator(".bn-editor").getByText(/第二条/).waitFor();
    assert.equal(await page.getByText(/测试捕获/).count(), 1);

    await page.locator(".shortcuts").getByText("任务中心").click();
    const todo = "没有今日笔记时自动创建";
    await page.getByRole("checkbox", { name: todo }).click();
    await page.getByRole("link", { name: todo }).click();
    await page.getByRole("checkbox", { name: todo, checked: true }).waitFor();
    await page.locator(".nav").getByText("如何阅读一个开源项目").first().click();
    await page.locator(".note-link").first().click();
    await page.waitForFunction(() => document.querySelector("h1 input")?.value === "Rust 学习笔记");
    await page.locator(".backlinks").getByText("如何阅读一个开源项目").click();
    await button("在工作台打开").click();
    await page.getByRole("separator").first().press("Home");
    assert.equal((await page.locator(".paper").boundingBox()).width, 320);
    assert.equal(await page.locator(".reading").evaluate(n => n.scrollWidth === n.clientWidth), true);
    await scan(page);

    // Check that dragging a block in the narrowest inspector preserves its ID.
    const blocks = page.locator(".bn-editor > .bn-block-group > .bn-block-outer");
    const blockIds = () => blocks.evaluateAll(nodes => nodes.map(node => node.dataset.id));
    const ids = await blockIds();
    await blocks.first().hover();
    const handle = page.locator(".bn-side-menu [draggable=true]").first();
    await handle.waitFor();
    const start = await handle.boundingBox();
    const end = await blocks.nth(2).boundingBox();
    await page.mouse.move(start.x + 10, start.y + 10, { steps: 4 });
    await page.mouse.down();
    await page.mouse.move(start.x + 18, start.y + 10, { steps: 6 });
    await page.mouse.move(end.x + 55, end.y + end.height - 5, { steps: 20 });
    await page.mouse.move(end.x + 55, end.y + end.height - 3, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(id => document.querySelector(".bn-block-outer")?.dataset.id !== id, ids[0]);
    assert.deepEqual((await blockIds()).sort(), [...ids].sort());
    await button("撤销").click();
    assert.deepEqual(await blockIds(), ids);

    await t.test("chat mentions resolve by ID across renames and page switches", () => checkMentions(page, url));
    await first.click();
    await page.keyboard.insertText("用户正编辑");
    await button("回到独立笔记空间").click();
    assert.match(await first.innerText(), /用户正编辑/);

    await button("编辑标签").click();
    await input("标签").fill("原型 测试");
    await button("保存").click();
    await page.locator(".tags").getByText("原型", { exact: true }).click();
    await page.getByText("搜索结果 · 1").waitFor();
    await button("清空搜索").click();
    await button("新建笔记").click();
    await input("新笔记标题").fill("测试新页面");
    await button("创建").click();
    await page.waitForFunction(() => document.querySelector("h1 input")?.value === "测试新页面");
    await first.click();
    await page.keyboard.type("/");
    await page.locator(".bn-suggestion-menu").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("[[");
    await page.locator(".bn-suggestion-menu").getByText("每周复盘").click();
    await page.locator(".note-link").filter({ hasText: "每周复盘" }).waitFor();
    await saved();
    await page.locator(".note-link").first().click();
    await page.locator(".backlinks").getByText("测试新页面").waitFor();
    await page.locator(".page-tree > li > .page-row").getByText("测试新页面").waitFor();
    await t.test("editable parents, nesting, keyboard expansion, moving a subtree and restoring it", () => checkHierarchy(page));
    await t.test("committed IME text survives reload even if painting pauses at compositionend", async () => {
      await first.click();
      const editor = page.locator(".bn-editor");
      await editor.dispatchEvent("compositionstart");
      await page.keyboard.insertText("选字完成");
      const written = page.waitForResponse(r => r.url().endsWith("/api/library") && r.request().method() === "PUT");
      await editor.evaluate(node => {
        const frame = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        try {
          node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "选字完成" }));
        } finally {
          window.requestAnimationFrame = frame;
        }
      });
      assert.equal((await written).status(), 200);
      await page.reload();
      assert.match(await first.innerText(), /选字完成/);
    });
    const headers = { "x-notes-prototype": "1", "content-type": "application/json" };
    const snapshot = await (await fetch(url + "/api/library", { headers })).json();
    const cycle = snapshot.pages.map(p => p.id === "memory" ? { ...p, parentId: "preferences" } : p);
    assert.equal((await fetch(url + "/api/library", { headers, method: "PUT",
      body: JSON.stringify({ ...snapshot, pages: cycle }) })).status, 400);
    assert.equal((await fetch(url + "/api/library")).status, 403);
    assert.equal((await fetch(url + "/api/library", { headers: { ...headers, origin: "https://example.com" } })).status, 403);
    const stale = await fetch(url + "/api/library", { headers, method: "PUT",
      body: JSON.stringify({ ...snapshot, revision: 0 }) });
    assert.equal(stale.status, 409);
    assert.deepEqual(errors, []);
  });
}
