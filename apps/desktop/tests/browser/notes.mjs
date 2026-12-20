import assert from "node:assert/strict";
import { test } from "node:test";

// Only the provider is simulated. Vite sends every page operation to the real
// Rust notebook in a temporary directory separate from the user's Tauri library.
const session = `
  window.prompts = [];
  tauriBridge.sendPrompt = async (sessionId, text, files, notes) => {
    window.prompts.push({sessionId, text, files, notes});
  };
  tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
    if (!preview) window.liveSession = sessionId;
    return { summary: { provider, sessionId, acpSessionId, cwd }, history: [] };
  };
  tauriBridge.subscribeEvents = async listener => {
    window.finishTurn = () => listener({ sessionId: window.liveSession, type: "turn_completed", stopReason: "end_turn" });
    return () => {};
  };
`;

function controls(page) {
  const button = (name, from = page) => from.getByRole("button", { name, exact: true });
  const label = name => page.getByLabel(name, { exact: true });
  const body = page.locator(".bn-editor p").first();
  const saved = () => page.locator(".sl-notes .save").getByText("临时预览").waitFor();
  const type = value => page.keyboard.insertText(value);
  const press = key => page.keyboard.press(key);
  const full = async () => {
    await button("笔记", page.getByRole("navigation", { name: "主导航" })).click();
    await button("新建笔记").waitFor({timeout: 60_000});
  };
  const create = async (title, parent) => {
    if (parent) {
      await button(parent, page.locator(".page-tree")).hover();
      await button("在「" + parent + "」下新建子页面").click();
    } else {
      await button("新建笔记").click();
    }
    await label("新笔记标题").fill(title);
    await button("创建").click();
    await page.waitForFunction(title => document.querySelector("h1 input")?.value === title, title);
    await body.waitFor();
  };
  const menu = async name => {
    await button("页面操作").click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  return { button, label, body, saved, type, press, full, create, menu };
}

export function notesTests({ open, workspace, checkAccessibility, engine }) {
  const suffix = engine.name();

  test("global notes keep one editor between layouts, preserve hierarchy and save through SQLite", async t => {
    const page = await open(t, "/");
    const { button, label, body, saved, type, press, full, create, menu } = controls(page);
    const parent = "学习笔记 " + suffix, child = "阅读 " + suffix;
    await full();
    await create(parent);
    await body.click();
    await type("今天从一个小问题开始。");
    await saved();
    await button("编辑标签").click();
    await label("标签").fill("学习 #代码");
    await button("保存").click();
    await page.locator(".tags").getByText("学习").waitFor();
    await create(child, parent);
    const tree = page.locator(".page-tree");
    const row = tree.locator(".page-row").filter({has: button(parent)});
    await page.mouse.move(660, 180);
    assert.ok(await row.locator('[data-slot="navigation-item"] svg').isVisible());
    await row.hover();
    assert.equal(await row.locator('[data-slot="navigation-item"] svg').isVisible(), false);
    assert.equal(await button(child, tree).count(), 0);
    await button("展开「" + parent + "」的子页面").click();
    await button(child, tree).waitFor();
    await button("收起「" + parent + "」的子页面").click();
    assert.equal(await button(child, tree).count(), 0);
    assert.equal(await label("笔记标题").inputValue(), child);
    await button("展开「" + parent + "」的子页面").click();
    await body.click();
    await type("读懂一段代码");
    await saved();
    await page.evaluate(() => { window.originalEditor = document.querySelector(".bn-editor"); });
    await button("在工作台打开").click();
    await button("回到独立笔记空间").waitFor();
    await page.getByRole("separator", {name: "调整右侧栏宽度"}).press("Home");
    const pane = await page.locator(".sl-notes .paper").boundingBox();
    assert.ok(pane.width >= 319 && pane.width <= 320); // 320px including the divider
    assert.ok(await page.locator(".sl-notes .paper").evaluate(el => el.scrollWidth === el.clientWidth));
    await button("切换笔记导航").click();
    await page.locator(".note-scrim").waitFor();
    assert.equal(await button(child, tree).count(), 0);
    await button("收起笔记导航").click();
    await button("撤销").click();
    assert.equal((await body.innerText()).trim(),"");
    await button("重做").click();
    assert.equal(await body.innerText(),"读懂一段代码");
    await page.setViewportSize({ width: 1600, height: 800 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("separator", {name: "调整右侧栏宽度"}).press("End");
    await tree.waitFor();
    assert.equal(await page.locator(".note-scrim").count(), 0);
    const library = await page.locator(".sl-notes .library").boundingBox();
    assert.ok((await page.locator(".sl-notes .paper").boundingBox()).x >= library.x + library.width);
    await button("展开「" + parent + "」的子页面").press("Enter");
    await button(child, tree).click();
    await tree.waitFor();
    await page.emulateMedia({ colorScheme: "light" });
    await button("回到独立笔记空间").click();
    assert.ok(await page.evaluate(() => window.originalEditor === document.querySelector(".bn-editor")));
    await body.click();
    await press("End");
    await press("Enter");
    await page.keyboard.type("[[");
    await page.locator(".bn-suggestion-menu").getByText(parent, {exact:true}).click();
    await saved();
    await page.locator(".note-link").first().click();
    await page.locator(".backlinks").getByText(child).waitFor();
    await checkAccessibility(page);
    await button(child, tree).click();
    await label("笔记标题").fill(child + " 更新");
    await saved();
    await menu("版本历史");
    await label("选择历史版本").selectOption("1");
    await button("恢复此版本").click();
    await page.waitForFunction(title => document.querySelector("h1 input")?.value === title, child);
    await menu("移入回收站");
    await button("移入回收站",page.getByRole("dialog")).click();
    await button("恢复").click();
    await label("笔记标题").waitFor();
    await page.reload();
    await full();
    assert.equal(await label("笔记标题").inputValue(), child);
    await button("快速捕获").click();
    await label("随手记录").fill("捕获的想法 " + suffix);
    await button("追加到今天").click();
    await page.getByRole("dialog").waitFor({state:"hidden"});
    assert.equal(await label("笔记标题").inputValue(),child);
    await button("今日笔记").click();
    await page.locator(".bn-editor").getByText("捕获的想法 " + suffix,{exact:false}).waitFor();
  });

  test("long notes restore the visible block when text reflows between the space and inspector", async t => {
    const page = await open(t, "/");
    const { full, body, button } = controls(page);
    await page.evaluate(async title => {
      const { notesRequest } = await import("/src/bridge/notes.ts");
      const document = await notesRequest({ kind: "create", title, parentId: null, requestId: crypto.randomUUID() });
      document.blocks = Array.from({ length: 55 }, (_, i) => ({
        id: "p-" + i, type: "paragraph", props: {}, children: [],
        content: [{ type: "text", text: "第 " + i + " 段。" + "从最熟悉的操作入手，记录每一步的结果。".repeat(4), styles: {} }],
      }));
      document.blocks.unshift(...[1, 2, 3].map(level => ({
        id: "heading-" + level, type: "heading", props: { level }, children: [],
        content: [
          { type: "text", text: "读代码的", styles: {} },
          { type: "text", text: "第一步", styles: { bold: true } },
        ],
      })));
      await notesRequest({ kind: "save", document, requestId: crypto.randomUUID() });
      localStorage.setItem("sololab-notes-last-page", document.id);
    }, "长文阅读 " + suffix);
    await full();
    await body.waitFor();
    const reading = page.locator(".sl-notes .reading");
    // Navigation labels and the page title must not change inline formatting in the document.
    const checkHeadings = async () => {
      const headings = reading.locator(".bn-editor :is(h1, h2, h3)");
      assert.equal(await headings.count(), 3);
      assert.ok(await headings.evaluateAll(els => els.every(el =>
        getComputedStyle(el).display === "block" &&
        getComputedStyle(el).fontSize === getComputedStyle(el.parentElement).fontSize)));
    };
    await checkHeadings();
    const position = n => reading.evaluate((el, n) => {
      const block = el.querySelector('.bn-block-outer[data-id="p-' + n + '"]');
      el.scrollTop += block.getBoundingClientRect().top - el.getBoundingClientRect().top + 5;
    }, n);
    const offset = n => reading.evaluate((el, n) => {
      const block = el.querySelector('.bn-block-outer[data-id="p-' + n + '"]');
      return block.getBoundingClientRect().top - el.getBoundingClientRect().top;
    }, n);
    await position(31);
    await button("在工作台打开").click();
    await button("回到独立笔记空间").waitFor();
    await checkHeadings();
    assert.ok(Math.abs(await offset(31) + 5) < 2);
    await position(24);
    await button("回到独立笔记空间").click();
    await button("在工作台打开").waitFor();
    assert.ok(Math.abs(await offset(24) + 5) < 2);
  });

  test("notebook checklists and pasted images survive navigation, reload and an online backup", async t => {
    const page = await open(t, "/");
    const { button, body, saved, type, press, full, create } = controls(page);
    const task = "确认计划 " + suffix;
    await full();
    await create("插图与计划 " + suffix);
    await body.click();
    await page.keyboard.type("/");
    await page.locator(".bn-suggestion-menu").getByText("检查清单", { exact: true }).click();
    await type(task);
    await press("Enter");
    await press("Enter");
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 80;
      const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      const transfer = new DataTransfer();
      transfer.items.add(new File([png], "插图.png", { type: "image/png" }));
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: transfer });
      document.querySelector(".bn-editor").dispatchEvent(event);
    });
    const image = () => page.waitForFunction(() => document.querySelector(".bn-editor img")?.naturalWidth === 160);
    await image();
    await saved();
    await page.getByRole("button", { name: /^任务中心/ }).click();
    await page.getByRole("checkbox", { name: task, checked: false }).click();
    await page.getByRole("checkbox", { name: task, checked: true }).waitFor();
    await checkAccessibility(page);
    await page.getByRole("link", { name: task }).click();
    await page.locator("[data-flash=target]").getByText(task).waitFor();
    await image();
    assert.ok(await page.locator(".bn-editor input").isChecked());
    await checkAccessibility(page);
    await page.reload();
    await full();
    await image();
    assert.ok(await page.locator(".bn-editor input").isChecked());
    await button("笔记库操作").click();
    await page.getByRole("menuitem", { name: "备份笔记库" }).click();
    await button("创建备份").click();
    await page.getByRole("dialog").getByText(/\.sqlite3$/).waitFor();
    await button("完成").click();
  });

  test("parallel revisions preserve both drafts and quick capture stays independent of the active chat", async t => {
    const page = await open(t, "/");
    const { button, label, body, type, press, full, create, saved } = controls(page);
    await press("Meta+Shift+j");
    await label("随手记录").fill("快捷记录 " + suffix);
    await press("Meta+Enter");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await label("笔记标题").count(), 0);
    await full();
    await button("今日笔记").click();
    await page.locator(".bn-editor").getByText("快捷记录 " + suffix, { exact: false }).waitFor();
    const title = "并发编辑 " + suffix;
    await create(title);
    await body.click();
    await type("第一稿");
    await saved();
    // A second writer uses a separate request against the same SQLite page.
    await page.evaluate(async () => {
      const { notesRequest } = await import("/src/bridge/notes.ts");
      const id = localStorage.getItem("sololab-notes-last-page");
      const document = await notesRequest({ kind: "read", id });
      document.blocks[0].content[0].text = "另一个版本";
      await notesRequest({ kind: "save", document, requestId: crypto.randomUUID() });
    });
    await press("End");
    await type("，本地修改");
    await button("查看冲突").click();
    const compare = page.getByRole("dialog");
    await compare.getByText("第一稿，本地修改").waitFor();
    await compare.getByText("另一个版本").waitFor();
    await checkAccessibility(page);
    await button("另存草稿", compare).click();
    await page.waitForFunction(title => document.querySelector("h1 input")?.value === title + "（草稿）", title);
    assert.equal(await body.innerText(), "第一稿，本地修改");
    await button(title, page.locator(".page-tree")).click();
    await page.locator(".bn-editor").getByText("另一个版本").waitFor();
  });

  test("a deleted @ note never resolves to another same-title page, even with Markdown punctuation", async t => {
    const page = await open(t, "/", page => workspace(page, session));
    const { button, label, type, press, full, create, menu } = controls(page);
    await button("示例会话").click();
    await page.waitForFunction(() => window.liveSession);
    const title = "阅读 [Rust] *笔记* " + suffix;
    await full();
    await create(title);
    await create(title);
    await button("在工作台打开").click();
    const input = page.getByRole("textbox", { name: "输入消息" });
    await input.click();
    await type("请检查 @" + title);
    await page.getByRole("option", { selected: true }).waitFor();
    await press("Enter");
    const ref = input.locator("[data-note-id]");
    const id = await ref.getAttribute("data-note-id");
    assert.equal(await ref.innerText(), "@" + title);
    await button("新聊天", page.getByRole("navigation", { name: "主导航" })).click();
    await button("示例会话").click();
    assert.equal(await ref.getAttribute("data-note-id"), id);
    assert.equal(await ref.innerText(), "@" + title);
    await menu("移入回收站");
    await button("移入回收站", page.getByRole("dialog")).click();
    await button("恢复").waitFor();
    await input.click();
    await press("End");
    await press("Enter");
    await page.getByText(/引用的笔记已找不到/).waitFor();
    assert.equal(await ref.getAttribute("data-note-id"), id);
    assert.equal(await page.evaluate(() => window.prompts.length), 0);
    await button("恢复").click();
    await label("笔记标题").waitFor();
    await input.click();
    await press("End");
    await press("Enter");
    await page.waitForFunction(() => window.prompts.length === 1);
    assert.equal(await page.evaluate(() => window.prompts[0].notes[0].pageId), id);
    await page.locator("[data-slot=bubble-content]").getByRole("link", { name: "@" + title }).waitFor();
  });

  test("inline @ notes stay attached by ID through switching chats, renames, queued edits and re-opening the inspector", async t => {
    const page = await open(t, "/", page => workspace(page, session));
    const { button, label, body, type, press, full, create } = controls(page);
    const title = "项目复盘 " + suffix;
    await button("示例会话").click();
    await page.waitForFunction(() => window.liveSession);
    await full();
    await create(title);
    await body.click();
    await type("项目验收和下一步。");
    await button("在工作台打开").click();
    const input = page.getByRole("textbox", {name:"输入消息"});
    const list = page.getByRole("listbox", {name:"内置工具与笔记"});
    const ref = input.locator("[data-note-id]");
    const mcpRef = input.locator('[data-mcp-server="sololab-browser"]');
    await input.click();
    await type("邮箱 user@example.com，这个 @ 面板不激活");
    assert.equal(await list.count(),0);
    await type("，用@");
    await list.waitFor();
    const groups = list.getByRole("group");
    assert.equal(await groups.count(), 2);
    assert.deepEqual(
      await groups.nth(0).getByRole("option").evaluateAll(els => els.map(el => el.textContent?.trim())),
      ["@浏览器sololab-browser", "@画布sololab-canvas", "@笔记sololab-notes", "@记忆sololab-memory"],
    );
    assert.match(await list.getByRole("option",{selected:true}).innerText(),/浏览器/);
    await checkAccessibility(page);
    await press("Enter");
    assert.equal(await mcpRef.innerText(), "@浏览器");
    await type(" 并读@");
    await list.waitFor();
    for (let step = 0; step < 4; step++) await press("ArrowDown");
    assert.match(await list.getByRole("option",{selected:true}).innerText(),/当前页/);
    await press("Enter");
    const id = await ref.getAttribute("data-note-id");
    assert.equal((await page.evaluate(() => window.prompts)).length,0);
    await label("笔记标题").fill(title + " 新版");
    await input.getByText("@" + title + " 新版").waitFor();
    await button("新聊天", page.getByRole("navigation", { name: "主导航" })).click();
    assert.equal(await ref.count(),0);
    assert.equal(await mcpRef.count(),0);
    await button("示例会话").click();
    assert.equal(await ref.getAttribute("data-note-id"),id);
    assert.equal(await mcpRef.innerText(), "@浏览器");
    await input.click();
    await press("End");
    await press("Enter");
    await page.waitForFunction(() => window.prompts.length === 1);
    const [submitted] = await page.evaluate(() => window.prompts);
    assert.equal(submitted.notes.length,1);
    assert.equal(submitted.notes[0].pageId,id);
    assert.ok(submitted.notes[0].revision >= 2);
    assert.match(submitted.text,/<sololab-mcp-hint>[\s\S]*sololab-browser[\s\S]*<\/sololab-mcp-hint>/);
    assert.doesNotMatch(submitted.text,/项目验收和下一步/);
    const bubble = page.locator("[data-slot=bubble-content]");
    assert.equal(await bubble.locator('[data-mcp-server="sololab-browser"]').innerText(), "@浏览器");
    const link = bubble.getByRole("link",{name:"@" + title + " 新版"});
    await link.waitFor();
    await input.click();
    await type("＠" + title);
    await list.waitFor();
    await press("Tab");
    await press("Enter");
    await button("编辑排队消息").click();
    assert.equal(await ref.getAttribute("data-note-id"),id);
    await input.click();
    await press("End");
    await press("Backspace");
    assert.equal(await ref.count(),0);
    await page.evaluate(() => window.finishTurn());
    await button("关闭笔记").click();
    await link.click();
    await label("笔记标题").waitFor();
    assert.equal(await label("笔记标题").inputValue(),title + " 新版");
    await link.hover();
    await button("编辑并重新发送").click();
    const editing = label("编辑消息");
    const visible = await editing.inputValue();
    assert.ok(visible.endsWith("@" + title + " 新版"));
    assert.ok(!visible.includes(id));
    await editing.press("End");
    await type("，请总结");
    await button("重新发送").click();
    await page.waitForFunction(() => window.prompts.length === 2);
    assert.equal(await page.evaluate(() => window.prompts[1].notes[0].pageId), id);
    await page.evaluate(() => window.finishTurn());
    await input.click();
    await type("@普通文字");
    await press("Enter");
    assert.equal(await list.count(), 0);
    assert.equal(await page.evaluate(() => window.prompts.length), 2);
    await press("Enter");
    await page.waitForFunction(() => window.prompts.length === 3);
    assert.equal(await page.evaluate(() => window.prompts[2].notes ?? null),null);
  });

  test("memory notifications stay in the originating conversation and undo only their own change", async t => {
    const page = await open(t, "/", async page => {
      await workspace(page, session);
      await page.addInitScript(() => {
        const callbacks = new Map();
        let next = 0;
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: "main" } },
          transformCallback: fn => { callbacks.set(++next, fn); return next; },
          unregisterCallback: id => callbacks.delete(id),
          invoke: async (cmd, args) => {
            if (cmd === "plugin:event|listen") {
              if (args.event === "sololab://memory-notice") {
                window.notifyMemory = payload => callbacks.get(args.handler)({ payload });
              }
              return args.handler;
            }
            if (cmd === "memory_request") {
              window.lastMemoryRequest = args.request;
              const entry = {
                id: "pref", revision: 1, title: "书写规则", text: "使用中文", tags: [], pinned: true,
                author: "agent:" + window.liveSession, updatedAt: "2026-01-01T00:00:00Z",
                source: { kind: "correction", sessionId: window.liveSession, capturedAt: "2026-01-01T00:00:00Z" },
              };
              if (args.request.kind === "index") return {
                memoryMode: "review", extractMemory: true, recallMemory: true, items: [entry], suggestions: [],
              };
              if (args.request.kind === "history") return [entry];
              return null;
            }
            if (cmd === "notes_request") return { pages: [], tasks: [], links: [], trash: [] };
            if (cmd === "list_sessions") return [];
            return null;
          },
        };
      });
    });
    await controls(page).button("示例会话").click();
    await page.waitForFunction(() => window.liveSession && window.notifyMemory);
    await page.evaluate(() => {
      window.notifyMemory({ sessionId: "elsewhere", token: "other", title: "其他项目", action: "create" });
      window.notifyMemory({ sessionId: window.liveSession, token: "mine", title: "提交规则", action: "update" });
    });
    await page.getByText("已更新记忆 · 提交规则").waitFor();
    assert.equal(await page.getByText(/已记住 · 其他项目/).count(), 0);
    await controls(page).button("撤销").press("Enter");
    await page.getByText("已更新记忆 · 提交规则").waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.lastMemoryRequest), { undo_token: "mine" });
    await page.evaluate(() => window.notifyMemory({
      sessionId: window.liveSession, token: "source", title: "书写规则", action: "create",
    }));
    const { button } = controls(page);
    await button("管理记忆").click();
    await button("编辑").click();
    await page.getByText(/来源 · 用户纠错/).waitFor();
    await button("查看来源会话").click();
    await page.getByRole("textbox", { name: "输入消息" }).waitFor();
  });

  test("note and memory settings retain focus, persist, and remain independent", async t => {
    const page = await open(t, "/", page => workspace(page, session));
    const { button, label, full, press } = controls(page);
    const radio = name => page.getByRole("radio", { name, exact: true });
    const selected = name => radio(name).and(page.locator(":checked")).waitFor();
    const nav = page.getByRole("navigation", { name: "设置导航" });
    const settings = async () => {
      await button("设置").click();
      await button("笔记", nav).click();
      await label("显示反向链接").waitFor({ timeout: 60_000 });
    };
    const readIndex = () => page.evaluate(async () => {
      const { notesRequest } = await import("/src/bridge/notes.ts");
      return notesRequest({ kind: "index" });
    });
    const current = await readIndex();
    const policy = await page.evaluate(async () => {
      const { memoryRequest } = await import("/src/bridge/memory.ts");
      return memoryRequest({ kind: "index" });
    });
    try {
      await settings();
      await checkAccessibility(page);
      await radio("上次的页面").focus();
      for (const name of ["首页", "今日笔记"]) {
        await press("ArrowRight");
        await selected(name);
        assert.ok(await radio(name).evaluate(el => el === document.activeElement));
      }
      const backlinks = label("显示反向链接");
      await backlinks.focus();
      await press("Space");
      await backlinks.and(page.locator('[aria-busy="false"]:not(:checked)')).waitFor();
      assert.ok(await backlinks.evaluate(el => el === document.activeElement));
      assert.equal((await readIndex()).pages.length, current.pages.length);
      await button("创建备份").click();
      await page.getByText(/备份已校验.*sqlite3/).waitFor();
      await button("修改快捷键").click();
      await label("搜索快捷键").fill("快速捕获");
      await page.getByText("快速捕获到今日笔记", { exact: true }).waitFor();
      await label("搜索设置").fill("半自动");
      await press("Enter");
      await selected("半自动");
      await checkAccessibility(page);
      await radio("半自动").focus();
      await press("ArrowLeft");
      await selected("手动");
      assert.equal(await label("自动提炼").isDisabled(), true);
      assert.equal(await label("自动提炼").isChecked(), false);
      assert.equal(await label("自动召回").isChecked(), true);
      await press("ArrowRight");
      await selected("半自动");
      for (const name of ["自动召回", "自动提炼"]) {
        const toggle = label(name);
        assert.equal(await toggle.isChecked(), true);
        await toggle.press("Space");
        await toggle.and(page.locator('[aria-busy="false"]:not(:checked)')).waitFor();
      }
      await radio("半自动").focus();
      await press("ArrowRight");
      await selected("自动");
      const currentNotes = await readIndex();
      await button("添加记忆").click();
      await label("标题").fill("写作偏好");
      await label("适用范围").selectOption("sample");
      await label("记忆内容").fill("先给出结论");
      await label("常驻").press("Space");
      await checkAccessibility(page);
      await button("保存").click();
      await page.getByText("写作偏好", { exact: true }).waitFor();
      await label("搜索记忆").fill("无匹配");
      await page.getByText("没有匹配的记忆。").waitFor();
      await label("搜索记忆").fill("偏好 结论");
      await page.getByText("写作偏好", { exact: true }).waitFor();
      await label("筛选记忆范围").selectOption("global");
      await page.getByText("没有匹配的记忆。").waitFor();
      await label("筛选记忆范围").selectOption("sample");
      await page.evaluate(() => {
        document.documentElement.classList.add("dark");
        document.documentElement.dataset.theme = "dark";
      });
      await checkAccessibility(page);
      assert.deepEqual(await readIndex(), currentNotes);
      await button("编辑").click();
      await page.setViewportSize({ width: 830, height: 650 });
      await label("记忆内容").fill("长内容".repeat(600));
      const bounds = await button("保存").boundingBox();
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 650);
      await label("记忆内容").fill("先给出结论，再给示例");
      await button("保存").click();
      await page.getByText("先给出结论，再给示例").waitFor();
      await radio("自动").focus();
      await press("ArrowLeft");
      await selected("半自动");
      await page.reload();
      await settings();
      await selected("今日笔记");
      assert.equal(await backlinks.isChecked(), false);
      await button("记忆", nav).click();
      await selected("半自动");
      assert.equal(await label("自动提炼").isChecked(), false);
      assert.equal(await label("自动召回").isChecked(), false);
      await button("编辑").click();
      assert.equal(await label("适用范围").inputValue(), "sample");
      await label("载入历史版本").selectOption("1");
      assert.equal(await label("记忆内容").inputValue(), "先给出结论");
      await button("删除记忆").click();
      await button("确认删除").click();
      await page.getByText(/还没有记忆/).waitFor();
      await button("返回应用").click();
      await full();
      await page.waitForFunction(() => /年 .*月 .*日/.test(document.querySelector("h1 input")?.value ?? ""));
    } finally {
      // Both browser engines share a temporary Rust process.
      await page.evaluate(async ({ startPage, showBacklinks, memoryMode, extractMemory, recallMemory }) => {
        const { notesRequest } = await import("/src/bridge/notes.ts");
        await notesRequest({ kind: "setPreference", key: "startPage", value: startPage });
        await notesRequest({ kind: "setPreference", key: "showBacklinks", value: showBacklinks });
        const { memoryRequest } = await import("/src/bridge/memory.ts");
        await memoryRequest({ kind: "setExtract", enabled: extractMemory });
        await memoryRequest({ kind: "setRecall", enabled: recallMemory });
        await memoryRequest({ kind: "setMode", mode: memoryMode });
      }, { ...current, ...policy });
    }
  });

  test("editor slash preview, selection toolbar, link chips and side gutter stay accessible in both themes", async t => {
    const page = await open(t, "/");
    const { body, saved, type, press, full, create } = controls(page);
    await full();
    await create("编辑器打磨 " + suffix);

    // 1. Slash menu opens with split preview and query match highlighting.
    await body.click();
    await page.keyboard.type("/h2");
    const slashMenu = page.locator(".sl-slash-menu");
    await slashMenu.waitFor();
    await slashMenu.locator(".sl-slash-preview").waitFor();
    await slashMenu.locator(".sl-slash-item", { hasText: "二级标题" }).click();
    await type("选区与链接");
    await page.locator(".bn-editor h2", { hasText: "选区与链接" }).waitFor();

    // 2. Selection toolbar opens on keyboard selection without an Ask AI button and toggles bold.
    await press("Enter");
    await type("glides along smoothly");
    await press("Shift+ArrowLeft");
    await press("Shift+ArrowLeft");
    await press("Shift+ArrowLeft");
    await press("Shift+ArrowLeft");
    const toolbar = page.locator('.sl-selection-toolbar[data-open="true"]');
    await toolbar.waitFor();
    assert.equal(await toolbar.getByText(/Ask AI/i).count(), 0);
    await toolbar.getByRole("button", { name: "加粗" }).click();
    await page.locator(".bn-editor strong").first().waitFor();
    await press("Escape");

    // 3. Pasting a URL morphs smoothly into an inline link chip and survives reload.
    await press("ArrowRight");
    await press("Enter");
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", "https://linear.app/acme/issue/ENG-482/slash-menu-inline-preview");
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: transfer });
      document.querySelector(".bn-editor").dispatchEvent(event);
    });
    const chip = page.locator(".sl-link-chip").first();
    await chip.waitFor();
    await chip.getByText("ENG-482").waitFor();
    await saved();

    // 4. Hovering a block reveals the gliding side gutter.
    await page.locator(".bn-editor h2").first().hover();
    await page.locator('.sl-side-gutter[data-open="true"]').waitFor();

    // 5. Accessibility passes in both light and dark modes.
    await checkAccessibility(page);
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
      document.documentElement.dataset.theme = "dark";
    });
    await checkAccessibility(page);

    await page.reload();
    await full();
    await page.locator(".sl-link-chip").getByText("ENG-482").waitFor();
  });
}
