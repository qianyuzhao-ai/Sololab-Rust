import assert from "node:assert/strict";
import { test } from "node:test";

const localKey = "sololab:canvas:v2";
const read = (page) => page.evaluate((key) => {
  const { library, boards } = JSON.parse(localStorage.getItem(key));
  return boards[library.active];
}, localKey);

function controls(page) {
  const canvas = page.locator(".canvas-workspace");
  const surface = canvas.getByRole("region", { name: "设计画布" });
  const button = (name, root = canvas) => root.getByRole("button", { name, exact: true });
  const press = (key) => page.keyboard.press(key);
  async function launch() {
    const open = button("打开右侧扩展工作台", page);
    const launcher = page.getByRole("group", { name: "打开工具" });
    await open.or(launcher).or(surface).first().waitFor();
    if (await open.isVisible()) await open.click();
    await launcher.or(surface).first().waitFor();
    if (await launcher.isVisible()) await button("画布", launcher).click();
  }
  async function show() {
    await launch();
    await surface.waitFor();
  }
  async function point(x, y) {
    const rect = await surface.boundingBox();
    return [rect.x + x, rect.y + y];
  }
  async function drag(from, to, steps = 5) {
    await page.mouse.move(...await point(...from));
    await page.mouse.down();
    await page.mouse.move(...await point(...to), { steps });
    await page.mouse.up();
  }
  return { canvas, surface, button, launch, show, press, point, drag };
}

export function canvasTests({ open, checkAccessibility, workspace, focused }) {
  test("draws, resizes, labels and erases in one history across zoom and reload", async (t) => {
    const page = await open(t, "/");
    const { canvas, surface, button, show, press, point, drag } = controls(page);
    await show();
    await button("矩形").click();
    await canvas.getByText("蓝色", { exact: true }).locator("..").click();
    await button("填充图形").click();
    await drag([100, 160], [300, 270]);
    const shape = (await read(page)).drawings[0];
    assert.equal(shape.kind, "rectangle");
    assert.equal(shape.color, "blue");
    assert.equal(shape.filled, true);
    assert.equal(shape.width, 200);
    await drag([300, 270], [320, 300]);
    const resized = (await read(page)).drawings[0];
    assert.deepEqual(resized, { ...shape, width: 220, height: 140 });
    await drag([160, 200], [180, 210]);
    assert.deepEqual((await read(page)).drawings[0], { ...resized, x: resized.x + 20, y: resized.y + 10 });

    await press("p");
    await drag([80, 350], [210, 350]);
    await drag([80, 400], [210, 400]);
    const before = await read(page);
    assert.deepEqual(before.drawings.map((d) => d.kind), ["rectangle", "pen", "pen"]);
    await press("e");
    await drag([130, 325], [130, 435], 1);
    assert.equal((await read(page)).drawings.length, 1);
    await press("Control+z");
    assert.deepEqual(await read(page), before);
    await press("Control+Shift+z");
    assert.equal((await read(page)).drawings.length, 1);
    await press("Control+z");

    await press("t");
    await page.mouse.click(...await point(150, 215));
    const editor = canvas.getByRole("textbox", { name: "画布文字" });
    await editor.waitFor();
    await page.keyboard.insertText("开始");
    await press("Shift+Enter");
    await page.keyboard.insertText("第二行");
    await press("Enter");
    assert.equal((await read(page)).drawings.at(-1).text, "开始\n第二行");
    await page.mouse.dblclick(...await point(154, 222));
    await editor.waitFor();
    await page.keyboard.insertText("取消");
    await press("Escape");
    const labeled = await read(page);
    assert.equal(labeled.drawings.at(-1).text, "开始\n第二行");

    await button("放大").click();
    await canvas.getByText("125%", { exact: true }).waitFor();
    await press("a");
    await drag([170, 475], [295, 475]);
    const arrow = (await read(page)).drawings.at(-1);
    assert.equal(arrow.kind, "arrow");
    assert.equal(arrow.width, 100);
    await press("Control+z");
    assert.deepEqual(await read(page), labeled);
    await press("r");
    await page.mouse.move(...await point(100, 460));
    await page.mouse.down();
    await page.mouse.move(...await point(270, 520));
    await press("Escape");
    await page.mouse.up();
    assert.deepEqual(await read(page), labeled);
    await press("v");
    await surface.focus();
    await press("Control+a");
    await press("Control+d");
    assert.equal((await read(page)).drawings.length, 8);
    await press("Delete");
    assert.deepEqual(await read(page), labeled);
    await page.getByRole("separator", { name: "调整右侧栏宽度" }).press("Home");
    await button("矩形").click();
    await button("展示全部内容").click();
    await page.emulateMedia({ colorScheme: "dark" });
    const style = await canvas.locator(".canvas-style").boundingBox();
    const toolbar = await canvas.locator(".canvas-toolbar").boundingBox();
    assert.ok(style.width < (await surface.boundingBox()).width && style.y + style.height < toolbar.y);
    await checkAccessibility(page);
    await page.reload();
    await show();
    await canvas.locator(".canvas-label").waitFor();
    assert.equal(await canvas.locator(".canvas-drawing").count(), 4);
    assert.deepEqual(await read(page), labeled);
  });

  test("keyboard tools, figure labels and draft insertion respect the active drawing selection", async (t) => {
    const page = await open(t, "/");
    const { canvas, button, show, press, point, drag } = controls(page);
    await show();
    await button("选择").focus();
    await press("ArrowDown");
    assert.ok(await button("平移画布").evaluate((el) => el === document.activeElement));
    await press("Home");
    await press("d");
    await drag([95, 180], [285, 292]);
    await page.mouse.dblclick(...await point(190, 230));
    const editor = canvas.getByRole("textbox", { name: "画布文字" });
    await editor.waitFor();
    await page.keyboard.insertText("确认付款？");
    await press("Enter");
    const [diamond] = (await read(page)).drawings;
    assert.equal(diamond.kind, "diamond");
    assert.equal(diamond.text, "确认付款？");
    await drag([190, 230], [240, 270]);
    const labeled = (await read(page)).drawings;
    assert.deepEqual(labeled, [{ ...diamond, x: diamond.x + 50, y: diamond.y + 40 }]);
    await press("o");
    await canvas.getByText("绿色", { exact: true }).locator("..").click();
    await drag([120, 400], [260, 475]);
    await press("Enter");
    await editor.waitFor();
    await page.keyboard.insertText("完成");
    await press("Enter");
    await press("l");
    await drag([240, 335], [240, 390]);
    const scene = await read(page);
    assert.deepEqual(scene.drawings.map((d) => d.kind), ["diamond", "ellipse", "line"]);
    await press("Control+a");
    const palette = canvas.getByRole("radiogroup", { name: "颜色" });
    assert.equal(await palette.locator(":checked").count(), 0);
    await palette.getByText("墨色").locator("..").click();
    assert.ok((await read(page)).drawings.every((d) => d.color === "ink"));
    await press("Control+z");
    await page.mouse.click(...await point(240, 276));
    await button("将选中草图插入对话草稿").click();
    const composer = page.getByRole("textbox", { name: "输入消息" });
    await composer.and(page.locator(":focus")).waitFor();
    await page.keyboard.insertText("保留这个分支");
    const draft = await composer.textContent();
    assert.match(draft, /确认付款？/);
    assert.ok(draft.endsWith("保留这个分支"));
    assert.match(draft, /frame_create/);
    assert.doesNotMatch(draft, /完成/);
    assert.deepEqual(await read(page), scene);
  });

  test("HTML edits keep drawings intact, annotations yield to playback, mixed moves undo together", async (t) => {
    const page = await open(t, "/");
    const { canvas, surface, button, show, press, point, drag } = controls(page);
    await show();
    await button("添加 HTML 原型").click();
    const dialog = page.getByRole("dialog");
    const source = dialog.getByRole("textbox", { name: "HTML 源码" });
    const html = '<button style="width:100%;height:100px">继续</button><script>document.querySelector("button").onclick=e=>e.target.textContent="完成"</script>';
    await source.fill(html);
    await dialog.getByLabel("画板名称").fill("原型");
    await dialog.getByLabel("宽度 (px)").fill("260");
    await dialog.getByLabel("高度 (px)").fill("300");
    await checkAccessibility(page);
    await button("添加到画布", dialog).click();
    const iframe = canvas.locator("iframe");
    await iframe.waitFor();
    assert.equal(await iframe.getAttribute("sandbox"), "");
    await page.mouse.dblclick(...await point(210, 290));
    assert.equal(await button("停止").count(), 0);
    await button("编辑 HTML").click();
    assert.equal(await source.inputValue(), html);
    await dialog.getByRole("switch").click();
    await button("保存更改", dialog).click();
    await canvas.locator("iframe[data-snapshot]").waitFor();

    await button("画笔").click();
    const rect = await iframe.boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + 55;
    await page.mouse.move(x - 50, y);
    await page.mouse.down();
    await page.mouse.move(x + 50, y, { steps: 4 });
    await page.mouse.up();
    const both = await read(page);
    assert.equal(both.drawings[0].width, 100);
    assert.equal(both.frames[0].html, html);
    await press("v");
    await page.mouse.dblclick(x, y + 120);
    await button("停止").waitFor();
    assert.equal(await iframe.getAttribute("sandbox"), "allow-scripts");
    await page.mouse.click(x, y);
    await iframe.contentFrame().getByRole("button", { name: "完成" }).waitFor();
    await press("Escape");
    await button("播放").waitFor();
    assert.deepEqual(await read(page), both);

    await drag([55, 170], [385, 550]);
    assert.equal(await canvas.locator("[data-selected]").count(), 2);
    await page.mouse.move(x, y + 140);
    await page.mouse.down();
    await page.mouse.move(x + 15, y + 160, { steps: 3 });
    await page.mouse.up();
    const moved = await read(page);
    for (const key of ["drawings", "frames"]) {
      assert.equal(moved[key][0].x, both[key][0].x + 15);
      assert.equal(moved[key][0].y, both[key][0].y + 20);
    }
    await surface.focus();
    await press("Control+z");
    assert.deepEqual(await read(page), both);
    await press("Delete");
    assert.deepEqual(await read(page), { version: 1, frames: [] });
    await press("Control+z");
    assert.deepEqual(await read(page), both);
    await button("橡皮擦").click();
    await page.mouse.click(x, y);
    assert.deepEqual(await read(page), { version: 1, frames: both.frames });
  });

  test("imported HTML reflows on resize and stays connected to its sketch across board switches", async (t) => {
    const page = await open(t, "/");
    const { canvas, surface, button, show, press, point, drag } = controls(page);
    await show();
    const add = button("添加 HTML 原型");
    const dialog = page.getByRole("dialog");
    await add.press("Enter");
    await dialog.waitFor();
    await press("Escape");
    await add.and(page.locator(":focus")).waitFor();
    await press("Enter");
    await dialog.getByLabel("宽度 (px)").fill("90");
    await dialog.getByLabel("高度 (px)").fill("200");
    await dialog.getByRole("switch").click();
    const html = "<style>p{display:none}@media(min-width:210px){p{display:block}}</style><h1>订单</h1><p>宽屏</p>";
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "订单.html", mimeType: "text/html", buffer: Buffer.from(html),
    });
    await dialog.locator('input[value="订单"]').waitFor();
    assert.equal(await dialog.getByRole("switch").isChecked(), false);
    const save = button("添加到画布", dialog);
    assert.ok(await save.isDisabled());
    await dialog.getByLabel("宽度 (px)").fill("180");
    await save.click();
    const iframe = canvas.locator("iframe");
    const wide = iframe.contentFrame().getByText("宽屏");
    await iframe.contentFrame().getByText("订单").waitFor();
    assert.equal(await wide.isVisible(), false);
    const view = await surface.boundingBox();
    const rect = await iframe.boundingBox();
    const left = rect.x - view.x, top = rect.y - view.y;
    await button("矩形").click();
    await drag([35, 130], [115, 200]);
    await press("a");
    await drag([73, 203], [left + 92, top - 4]);
    const initial = await read(page);
    const [box, arrow] = initial.drawings;
    const [frame] = initial.frames;
    assert.equal(frame.html, html);
    assert.deepEqual(arrow.from, { target: box.id, side: "bottom" });
    assert.deepEqual(arrow.to, { target: frame.id, side: "top" });
    await page.mouse.click(...await point(left + 60, top + 70));
    await drag([left, top], [left - 40, top - 20]);
    await wide.waitFor();
    const resized = await read(page);
    assert.deepEqual(resized.frames, [{ ...frame, width: 220, height: 220, x: frame.x - 40, y: frame.y - 20 }]);
    assert.deepEqual(resized.drawings[1], {
      ...arrow, width: arrow.width - 20, height: arrow.height - 20, points: [[0, 0], [arrow.width - 20, arrow.height - 20]],
    });
    await press("Control+z");
    assert.deepEqual(await read(page), initial);
    await wide.waitFor({ state: "hidden" });
    await press("Control+Shift+z");
    assert.deepEqual(await read(page), resized);
    await button("画布列表，当前为主画布").click();
    await button("新建画布", dialog).click();
    await button("创建画布", dialog).click();
    await button("画布列表，当前为画布 2").waitFor();
    assert.equal(await canvas.locator(".canvas-drawing, iframe").count(), 0);
    await button("画布列表，当前为画布 2").click();
    await button("主画布", dialog).click();
    await wide.waitFor();
    assert.equal(await canvas.locator(".canvas-drawing").count(), 2);
    assert.ok(await button("撤销").isDisabled());
    assert.deepEqual(await read(page), resized);
  });

  test("personal canvas list searches, renames, switches and confirms deletion by keyboard", async (t) => {
    const page = await open(t, "/");
    const { button, show, press, drag } = controls(page);
    await show();
    await page.getByRole("separator", { name: "调整右侧栏宽度" }).press("Home");
    const dialog = page.getByRole("dialog");
    const search = dialog.getByRole("searchbox", { name: "搜索画布" });
    const name = dialog.getByRole("textbox", { name: "画布名称" });
    const main = button("画布列表，当前为主画布");
    await main.press("Enter");
    await focused(search);
    assert.ok(await button("删除「主画布」", dialog).isDisabled());
    await checkAccessibility(page);
    await button("新建画布", dialog).click();
    await focused(name);
    await name.fill("  主画布 ");
    assert.ok(await button("创建画布", dialog).isDisabled());
    await name.fill("我的随笔");
    await press("Enter");
    const notes = button("画布列表，当前为我的随笔");
    await focused(notes);
    await button("矩形").click();
    await drag([80, 160], [235, 280]);
    const saved = await read(page);
    await notes.click();
    await button("重命名「我的随笔」", dialog).click();
    await name.fill("读书笔记");
    await press("Enter");
    await focused(search);
    await search.fill("不存在");
    await dialog.getByText("没有找到匹配的画布").waitFor();
    await press("Escape");
    assert.equal(await search.inputValue(), "");
    await page.emulateMedia({ colorScheme: "dark" });
    await checkAccessibility(page);
    await press("ArrowDown");
    await focused(button("主画布", dialog));
    await press("Enter");
    await focused(main);
    assert.deepEqual(await read(page), { version: 1, frames: [] });
    await main.click();
    await search.fill("笔记");
    await press("Enter");
    const renamed = button("画布列表，当前为读书笔记");
    await focused(renamed);
    assert.deepEqual(await read(page), saved);
    await page.reload();
    await show();
    await renamed.click();
    await button("删除「读书笔记」", dialog).click();
    await focused(button("取消", dialog));
    await press("Escape");
    assert.deepEqual(await read(page), saved);
    await button("删除「读书笔记」", dialog).click();
    await button("删除画布", dialog).click();
    await focused(main);
    await main.click();
    assert.equal(await dialog.getByRole("listitem").count(), 1);
    await press("Escape");
    await focused(main);
  });

  test("personal canvas keeps content, viewport and undo history when chat projects change", async (t) => {
    const page = await open(t, "/", (page) => workspace(page, `
      tauriBridge.listWorkspaces = async () => [
        { id: "sample", name: "演示项目", rootPath: "/sample" },
        { id: "next", name: "下一项目", rootPath: "/next" },
      ];
    `));
    await page.setViewportSize({ width: 1536, height: 850 });
    const { canvas, surface, button, show, drag } = controls(page);
    await show();
    assert.equal(await canvas.getByRole("button", { name: /项目/ }).count(), 0);
    await button("矩形").click();
    await drag([100, 160], [300, 270]);
    const saved = await read(page);
    const original = await surface.elementHandle();
    await button("放大").click();
    const zoom = canvas.getByRole("button", { name: /^当前缩放 / });
    await page.waitForFunction(() => document.querySelector(".canvas-bottom [aria-label^=当前缩放]")?.textContent !== "100%");
    const value = await zoom.textContent();
    for (const project of ["演示项目", "下一项目"]) {
      await button("在 " + project + " 中新聊天", page).click();
      await button("项目摘要", page).waitFor();
      assert.ok(await original.evaluate((el) => el.isConnected));
      assert.equal(await zoom.textContent(), value);
      assert.deepEqual(await read(page), saved);
      await button("画布列表，当前为主画布").click();
      assert.equal(await page.getByRole("dialog").getByRole("listitem").count(), 1);
      await page.keyboard.press("Escape");
    }
    await button("撤销").click();
    assert.deepEqual(await read(page), { version: 1, frames: [] });
    await button("重做").click();
    assert.deepEqual(await read(page), saved);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sololab:canvas:v1")).length), 0);
  });

  test("personal canvas recovery keeps legacy backups and a failed switch leaves the current scene visible", async (t) => {
    const page = await open(t, "/", (page) => page.addInitScript(() => {
      localStorage.setItem("sololab:canvas:v1:local", JSON.stringify({
        version: 1, frames: [], drawings: [
          { id: "note", kind: "text", text: "个人便签", x: 0, y: 0, width: 112, height: 32, color: "ink", size: "m" },
        ],
      }));
      localStorage.setItem("sololab:canvas:v1:project:broken", "not JSON");
    }));
    const { canvas, button, launch, drag, press } = controls(page);
    const dialog = page.getByRole("dialog");
    await launch();
    const skip = button("仅导入可用画布", page);
    await skip.waitFor();
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), localKey), null);
    await skip.click();
    await canvas.getByText("个人便签").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("sololab:canvas:v1:project:broken")), "not JSON");
    await button("画布列表，当前为主画布").click();
    await button("新建画布", dialog).click();
    const long = "W".repeat(48);
    await dialog.getByRole("textbox", { name: "画布名称" }).fill(long);
    await button("创建画布", dialog).click();
    const trigger = button("画布列表，当前为" + long);
    await trigger.waitFor();
    await button("矩形").click();
    await drag([95, 160], [255, 246]);
    await trigger.click();
    await button("删除「" + long + "」", dialog).click();
    await button("删除画布", dialog).waitFor();
    assert.ok(await dialog.evaluate((el) => el.clientWidth === el.scrollWidth));
    await press("Escape");
    await page.evaluate((key) => {
      const data = JSON.parse(localStorage.getItem(key));
      data.library.boards[0].name = "其他窗口改名";
      localStorage.setItem(key, JSON.stringify(data));
    }, localKey);
    await button("主画布", dialog).click();
    await dialog.getByRole("alert").filter({ hasText: "其他窗口" }).waitFor();
    await press("Escape");
    await trigger.waitFor();
    assert.ok(await trigger.isDisabled());
    assert.equal(await canvas.locator(".canvas-drawing").count(), 1);
    await button("重新加载", page).click();
    await trigger.click();
    await button("其他窗口改名", dialog).click();
    await canvas.getByText("个人便签").waitFor();
  });
}
