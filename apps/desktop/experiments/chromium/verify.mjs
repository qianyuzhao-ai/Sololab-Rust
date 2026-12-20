// Run against the real macOS bundle. There is no dependency on a user's Chrome,
// default agent-browser session, SoloLab project, or logged-in account.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { evaluate, exercisePage } from "./cdp.mjs";

const run = promisify(execFile);
const out = resolve(import.meta.dirname, "../../../../target/chromium-lab");
const binary = join(out, "SoloLabChromiumLab.app/Contents/MacOS/SoloLabChromiumLab");
const capture = process.argv.includes("--capture");
const nativeOnly = process.argv.includes("--native-only");
const direct = process.argv.includes("--cdp-only");
assert.ok(!nativeOnly || !direct, "Choose only one mode");
const evidence = join(out, "evidence");
assert.ok(existsSync(binary), "Run ./build.sh first");
mkdirSync(evidence, { recursive: true });

const home = mkdtempSync("/tmp/sololab-agent-");
const env = {
  PATH: process.env.PATH, HOME: home, LANG: "en_US.UTF-8", NO_PROXY: "127.0.0.1,localhost",
  AGENT_BROWSER_SOCKET_DIR: join(home, "sockets"),
};
mkdirSync(env.AGENT_BROWSER_SOCKET_DIR);
const sessions = new Set();
const report = { checks: [] };
function pass(message) {
  console.log("✓ " + message);
  report.checks.push(message);
}

async function cli(...args) {
  return (await run("agent-browser", args, { cwd: home, env, timeout: 12000 })).stdout.trim();
}

async function agent(session, ...args) {
  sessions.add(session);
  const result = await cli("--json", "--session", session, ...args).catch(error => {
    if (!error.stdout) throw error;
    return error.stdout;
  });
  return JSON.parse(result);
}

async function pinned(session, ...args) {
  const result = await agent(session, "--pin-tab", ...args);
  assert.ok(result.success, result.error);
  return result.data;
}

function ref(snapshot, role, name) {
  const entries = Object.entries(snapshot.refs).filter(([, v]) => v.role === role && v.name === name);
  assert.equal(entries.length, 1, "Missing or ambiguous reference to " + name);
  return "@" + entries[0][0];
}

// Wait on actual view, page and process state instead of assuming startup timings.
async function waitFor(name, read, accept = Boolean) {
  const end = Date.now() + 10000;
  let last;
  do {
    if (host.exitCode !== null || host.signalCode) throw Error("Host exited while waiting for " + name);
    last = await read();
    if (accept(last)) return last;
    await pause(50);
  } while (Date.now() < end);
  throw Error("Timeout waiting for " + name + ", last value " + JSON.stringify(last));
}

const args = ["--verify"];
if (!nativeOnly) args.push("--cdp");
// Use a minimal search path, even on machines with agent-browser installed.
const start = performance.now();
const host = spawn(binary, args, { env: { ...process.env, PATH: "/usr/bin:/bin" } });
const exit = once(host, "exit");
const lines = createInterface({ input: host.stdout });
let ready, layout, state, workbench;
let errors = "";
host.stderr.on("data", chunk => { errors = (errors + chunk).slice(-4000); });
lines.on("line", line => {
  if (line.startsWith("WORKBENCH ")) workbench = JSON.parse(line.slice(10));
  if (line.startsWith("READY ")) ready = JSON.parse(line.slice(6));
  if (line.startsWith("LAB ")) layout = JSON.parse(line.slice(4));
  if (line.startsWith("STATE ")) state = JSON.parse(line.slice(6));
});
function send(command) {
  host.stdin.write(command + "\n");
}
async function workbenchState() {
  workbench = null;
  send("workbench");
  return waitFor("WKWebView input state", () => workbench);
}
async function nativeState() {
  state = null;
  send("state");
  return waitFor("AppKit first responder", () => state);
}

async function captureWindow(name) {
  if (!capture) return;
  await pause(200);
  assert.ok(layout.window > 0 && host.exitCode === null && !host.signalCode);
  await run("/usr/sbin/screencapture", ["-x", "-o", "-l" + layout.window, join(evidence, name + ".png")]);
}

async function select(project) {
  send(project);
  await waitFor("select " + project, () => layout.project, i => i === (project === "a" ? 0 : 1));
  assert.equal((await nativeState()).mounted, 1);
}

async function verify() {
  await waitFor("native pane", () => ready && layout);
  const portFile = join(ready.profile, "DevToolsActivePort");
  await waitFor("two native documents", nativeState, s => s.loaded === 2 && s.mounted === 1);
  report.formsReadyMs = Math.round(performance.now() - start);
  if (nativeOnly) {
    await captureWindow("native-a");
    await select("b");
    await captureWindow("native-b");
    await select("a");
    assert.ok(!existsSync(portFile) && !errors.includes("DevTools listening"));
    pass("无需 agent-browser 或 CDP 即可加载两个页面并切换，窗口只挂载当前页面");
    return;
  }
  const port = await waitFor("CEF debugging port", () => existsSync(portFile) && Number(readFileSync(portFile, "utf8").split("\n")[0]));
  const get = async path => (await fetch("http://127.0.0.1:" + port + "/json/" + path, {
    signal: AbortSignal.timeout(3000),
  })).json();
  report.browser = (await get("version")).Browser;
  console.log(report.browser);
  const url = project => "http://127.0.0.1:" + ready.port + "/" + project;
  const targets = await waitFor("two independent pages", () => get("list"),
    list => ["a", "b"].every(key => list.some(page => page.type === "page" && page.url === url(key))));
  const a = targets.find(page => page.url === url("a"));
  const b = targets.find(page => page.url === url("b"));
  assert.notEqual(a.id, b.id);
  for (const target of [a, b]) {
    await waitFor("interactive fixture", () => evaluate(target, '!!document.getElementById("entry")'));
    assert.equal(await evaluate(target, '"__TAURI_INTERNALS__" in window'), false);
  }
  pass("两个 Chromium 页面已就绪，无 Tauri IPC 注入");

  const storage = 'JSON.stringify([localStorage.getItem("project"), document.cookie])';
  await evaluate(a, 'localStorage.setItem("project","a"); document.cookie="project=a; path=/"');
  assert.deepEqual(JSON.parse(await evaluate(a, storage)), ["a", "project=a"]);
  assert.deepEqual(JSON.parse(await evaluate(b, storage)), [null, ""]);
  pass("同源 Cookie 和 localStorage 互相隔离");

  const count = target => evaluate(target, 'Number(document.getElementById("count").textContent)');
  const text = target => evaluate(target, 'document.getElementById("entry").value');
  if (direct) {
    await Promise.all([exercisePage(a, "A", 1, evidence), exercisePage(b, "B", 2, evidence)]);
    assert.deepEqual(await Promise.all([count(a), count(b)]), [1, 2]);
    assert.deepEqual(await Promise.all([text(a), text(b)]), ["直接输入 A", "直接输入 B"]);
    assert.equal(layout.project, 0);
    pass("直接通过 CDP 读取无障碍树，按名称定位、输入、并发点击并分别截图");
    return;
  }

  report.agent = await cli("--version");
  console.log(report.agent);
  async function bind(session, target) {
    const result = await agent(session, "--cdp", String(port), "tab", target.id);
    assert.ok(result.success, result.error);
    const { tabs } = await pinned(session, "tab", "list");
    assert.equal(tabs.find(tab => tab.active)?.targetId, target.id);
    assert.equal(tabs.length, 2);
    return pinned(session, "snapshot", "-i");
  }
  const box = await workbenchState();
  send("mouse " + box.x + " " + box.y + " 0");
  await waitFor("workbench input focus", workbenchState, s => s.focused);
  const first = await bind("a", a);
  assert.equal((await nativeState()).focus, -1, "visible tab activation stole workbench focus");
  send("type");
  await waitFor("typing in WKWebView after attach", workbenchState, s => s.typed && s.focused);
  assert.equal(await text(a), "");
  pass("首次连接可见页面时，工作台输入框保留键盘焦点");

  const input = await evaluate(a, 'document.getElementById("entry").getBoundingClientRect().toJSON()');
  send("mouse " + (input.x + 18) + " " + (input.y + input.height / 2) + " 0");
  await waitFor("native input focus", () => evaluate(a, 'document.activeElement.id'), id => id === "entry");
  const focused = await nativeState();
  assert.equal(focused.focus, 0);
  report.firstResponder = focused.responder;
  await evaluate(a, `window.events = []; for (const name of ["compositionstart","compositionupdate","compositionend"]) {
    document.getElementById("entry").addEventListener(name, event => window.events.push([name, event.data]));
  }`);
  send("ime");
  await waitFor("Chinese composition", () => text(a), value => value === "中文");
  const composition = await evaluate(a, "window.events");
  assert.equal(composition[0][0], "compositionstart");
  assert.ok(composition.some(([name, data]) => name === "compositionupdate" && data === "zhongwen"));
  assert.deepEqual(composition.at(-1), ["compositionend", "中文"]);
  report.composition = composition;
  pass("AppKit 鼠标聚焦和 NSTextInputClient 中文组字提交");

  const second = await bind("b", b);
  assert.equal((await nativeState()).focus, 0);
  await pinned("b", "fill", ref(second, "textbox", "项目 B 输入框"), "后台预览 B");
  send("type");
  await waitFor("keyboard after background attach", () => text(a), value => value === "中文a");
  assert.equal(await text(b), "后台预览 B");
  pass("首次连接后台 B 并填写后，键盘按键仍进入前台 A");

  const click = (session, snapshot) => pinned(session, "click", ref(snapshot, "button", "计数 " + session.toUpperCase()));
  await Promise.all([click("a", first), click("b", second)]);
  await click("b", second);
  assert.deepEqual(await Promise.all([count(a), count(b)]), [1, 2]);
  assert.equal(layout.project, 0);
  pass("两个 agent-browser 会话并发按快照引用点击，A 计数 1、B 计数 2");
  for (const session of ["a", "b"]) {
    const path = join(evidence, "agent-" + session + ".png");
    await pinned(session, "screenshot", path);
    assert.equal(readFileSync(path).readUInt32BE(), 0x89504e47);
  }
  pass("两个会话都能截图，包括未挂在窗口上的 B");
  const sample = await evaluate(a, 'document.getElementById("sample").getBoundingClientRect().toJSON()');
  send("mouse " + (sample.x + 1) + " " + (sample.y + sample.height / 2) + " " + (sample.width - 8));
  await waitFor("text selection", () => evaluate(a, 'getSelection().toString()'), s => s === "在这里拖动鼠标选择文字");
  await captureWindow("project-a");
  send("wheel");
  const scroll = target => evaluate(target, 'document.getElementById("scroll").scrollTop');
  const offset = await waitFor("scroll", () => scroll(a), value => value > 0);
  assert.equal(await scroll(b), 0);
  pass("AppKit 拖选中文和滚轮滚动，B 滚动位置不变");

  await select("b");
  await captureWindow("project-b");
  await select("a");
  assert.equal(await scroll(a), offset);
  assert.equal(await text(a), "中文a");
  assert.equal(await text(b), "后台预览 B");
  assert.equal((await get("list")).find(target => target.url === a.url)?.id, a.id);
  pass("切换 A → B → A 后保留原页面、输入与滚动位置");

  async function checkSize(target) {
    const { width, height } = layout;
    return waitFor("viewport " + target.title + " " + width + " × " + height,
      () => evaluate(target, "[innerWidth, innerHeight]"),
      ([w, h]) => w === width && h === height);
  }
  const initial = await checkSize(a);
  const delta = initial[0] < 560 ? -100 : 100;
  // Let WebKit capture the pointer before the drag crosses into the native pane.
  send("drag-start");
  await waitFor("Tauri pointer capture", workbenchState, s => s.dragging);
  send("drag " + delta);
  await waitFor("Tauri separator drag", () => layout.width, width => width === initial[0] - delta);
  send("drag-end");
  await waitFor("release Tauri pointer", workbenchState, s => !s.dragging);
  const split = await checkSize(a);
  send("resize 960 600");
  await waitFor("window resize", () => layout.height, height => height !== initial[1]);
  const resized = await checkSize(a);
  report.viewports = [initial, split, resized];
  pass("拖动工作台分隔线和调整窗口后，前台 Chromium 视口与布局一致");

  // Hidden Chromium renderers can defer the latest resize until a frame is requested.
  report.hiddenBeforeCapture = await evaluate(b, "[innerWidth, innerHeight]");
  const path = join(evidence, "resized-b.png");
  await pinned("b", "screenshot", path);
  const png = readFileSync(path);
  const scale = await evaluate(b, "devicePixelRatio");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], resized.map(n => Math.round(n * scale)));
  await checkSize(b);
  await select("b");
  await checkSize(b);
  await captureWindow("resized");
  await select("a");
  await checkSize(a);
  pass("后台 B 的截图和重新显示后的两个视口都符合新尺寸");

  send("drop-b");
  await waitFor("remove B", () => get("list"), list => !list.some(page => page.id === b.id));
  const stale = await agent("b", "--pin-tab", "snapshot", "-i");
  assert.equal(stale.code, "tab_gone");
  assert.equal(await count(a), 1);
  ref(await pinned("a", "snapshot", "-i"), "button", "计数 A");
  pass("关闭 B 后绑定失效并返回 tab_gone，A 仍可操作");
}

try {
  try {
    await verify();
  } finally {
    const closed = await Promise.allSettled([...sessions].map(session => cli("--session", session, "close")));
    if (host.exitCode === null && !host.signalCode) {
      // Exercise both Apple-menu termination and the Tauri window close path.
      if (nativeOnly && layout) send("app-quit");
      else host.stdin.end("quit\n");
    }
    const timeout = setTimeout(() => host.kill("SIGKILL"), 12000);
    const status = await exit;
    clearTimeout(timeout);
    assert.deepEqual(status, [0, null], "CEF host failed to shut down cleanly " + status);
    assert.ok(closed.every(result => result.status === "fulfilled"), "Session cleanup failed");
    assert.ok(!ready || !existsSync(ready.profile), "CEF profile was not removed");
  }
  pass("正常退出，CEF 临时配置已清理");
  writeFileSync(join(evidence, nativeOnly ? "native.json" : direct ? "cdp.json" : "report.json"), JSON.stringify(report, null, 2) + "\n");
} catch (error) {
  console.error(errors);
  throw error;
} finally {
  rmSync(home, { force: true, recursive: true });
}
