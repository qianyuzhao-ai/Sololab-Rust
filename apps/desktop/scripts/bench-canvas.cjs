// Run against a local Vite dev server with playwright-core and Chrome installed.
// node apps/desktop/scripts/bench-canvas.cjs http://localhost:1420 [--drawings]
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const tokens = path.resolve(__dirname, "../../../packages/ui/src/styles/tokens.css").replaceAll("\\", "/");
const strokes = process.argv.includes("--drawings") ? 320 : 0;

async function measure(browser, count) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  page.on("pageerror", error => console.error(error.message));
  await page.route("**/src/main.tsx*", async route => {
    const source = await (await route.fetch()).text();
    const version = source.match(/\?v=[a-f0-9]+/)?.[0] ?? "";
    await route.fulfill({ contentType: "application/javascript", body: `
      import React from "/node_modules/.vite/deps/react.js${version}"
      import client from "/node_modules/.vite/deps/react-dom_client.js${version}"
      import ${JSON.stringify("/@fs/" + tokens.replace(/^\//, ""))}
      import "/src/desktop.css"
      import CanvasPane from "/src/views/canvas/CanvasPane.tsx"
      import { appendPages } from "/src/views/canvas/model.ts"
      const html = '<main></main><script>document.querySelector("main").innerHTML="<p>Preview content</p>".repeat(20);setInterval(()=>{},20)</script>'
      const frames = appendPages([], Array.from({length:${count}}, (_, i) => ({
        name:"Page " + i, width:440, height:680, html, previewScripts:true
      })))
      const drawings = Array.from({length:${strokes}}, (_, i) => ({
        id:"stroke" + i, kind:"pen", color:i % 2 ? "mint" : "ink", size:"m",
        x:i * 41 % (frames.length * 490), y:i % 25 * 24, width:93, height:22,
        points:Array.from({length:32}, (_, j) => [j * 3, 11 + Math.cos(j) * 10])
      }))
      localStorage.setItem("sololab:canvas:v2", JSON.stringify({
        library:{ version:1, active:"main", boards:[{id:"main", name:"主画布", tokens:{}}] },
        boards:{ main:{version:1, frames, drawings} }
      }))
      const root = document.getElementById("root")
      root.style.cssText = "display:flex;height:100vh"
      window.commits = []
      client.createRoot(root).render(React.createElement(React.Profiler,
        {id:"canvas", onRender: (_, phase, ms) => window.commits.push(ms)},
        React.createElement(CanvasPane,{active:true,onInsertIntoChat(){}})))
    ` });
  });
  await page.goto(process.argv.slice(2).find(arg => arg !== "--drawings") ?? "http://localhost:1420");
  await page.waitForFunction(n => document.querySelectorAll("iframe[data-snapshot]").length === n, count);
  assert.equal(await page.locator('[data-kind="pen"]').count(), strokes);
  await page.waitForTimeout(600);
  // Verify movement before sampling so a dropped event cannot look fast.
  await page.evaluate(async () => {
    const viewport = document.querySelector('[aria-label="设计画布"]');
    const first = document.querySelector(".canvas-frame");
    const bounds = () => first.getBoundingClientRect();
    const initial = bounds();
    async function input(deltaY, ctrlKey) {
      viewport.dispatchEvent(new WheelEvent("wheel", { cancelable:true, clientX:550, clientY:425, ctrlKey, deltaY }));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    await input(10, false);
    if (Math.abs(bounds().top - initial.top + 10) > 0.1) throw Error("Pan did not move the canvas");
    await input(-10, false);
    await input(-10, true);
    if (bounds().width <= initial.width) throw Error("Zoom did not enlarge a frame");
    const title = first.querySelector(".canvas-frame-heading").getBoundingClientRect();
    if (Math.abs(title.height - 34) > 0.1) throw Error("Frame heading scaled with the page");
    await input(10, true);
  });
  const results = await page.evaluate(async () => {
    const viewport = document.querySelector('[aria-label="设计画布"]');
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    async function sample(zoom) {
      const intervals = [];
      window.commits = [];
      let last = await frame();
      for (let i = 0; i < 60; i++) {
        const sign = i % 20 < 10 ? 1 : -1;
        for (let j = 0; j < 3; j++) {
          viewport.dispatchEvent(new WheelEvent("wheel", {
            cancelable:true, clientX:550, clientY:425, ctrlKey:zoom, deltaY:sign * (zoom ? -1 : 3),
          }));
        }
        const next = await frame();
        intervals.push(next - last);
        last = next;
      }
      await frame();
      intervals.sort((a, b) => a - b);
      return {
        p50: +intervals[29].toFixed(1), p95: +intervals[56].toFixed(1),
        commits: window.commits.length,
        reactMs: +window.commits.reduce((a, b) => a + b, 0).toFixed(1),
      };
    }
    return { pan: await sample(false), zoom: await sample(true) };
  });
  await page.locator('.canvas-zoom [title="恢复 100%"]').click();
  await page.waitForTimeout(750);
  const mounted = await page.locator("iframe").count();
  assert.ok(mounted > 0 && mounted < count);
  await page.getByRole("button", { name:strokes ? "展示全部内容" : "展示全部画板" }).click();
  await page.waitForFunction(n => document.querySelectorAll("iframe[data-snapshot]").length === n &&
    document.querySelector(".canvas-frame").getBoundingClientRect().width < 200, count);
  await Promise.all(page.frames().filter(f => f.parentFrame()).map(f =>
    f.waitForFunction(() => document.querySelectorAll("main p").length === 20)));
  console.log(JSON.stringify({ count, strokes, ...results, mounted }));
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel:"chrome" });
  try {
    for (const count of [10, 30, 50]) await measure(browser, count);
  } finally {
    await browser.close();
  }
})();
