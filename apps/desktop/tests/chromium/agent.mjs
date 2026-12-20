// Deterministic ACP fixture. Use the application's actual MCP registration,
// active-turn checks, JSON-RPC stdio adapter and CDP transport.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { randomUUID } from "node:crypto";

let server, stdout, sequence = 0, original;
const sessionId = randomUUID();
const send = packet => console.log(JSON.stringify({ jsonrpc: "2.0", ...packet }));
async function rpc(method, params) {
  const id = ++sequence;
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n");
  const { value } = await stdout.next();
  const response = JSON.parse(value);
  assert.equal(response.id, id);
  if (response.error) throw Error(response.error.message);
  return response.result;
}
async function call(tool, args = {}, failure) {
  const result = await rpc("tools/call", { name: "browser_" + tool, arguments: args });
  const item = result.content[0];
  if (failure) {
    assert.ok(result.isError && failure.test(item.text), "expected rejection for " + tool + ": " + item.text);
    return;
  }
  if (result.isError) throw Error(tool + " failed: " + item.text);
  return item.type === "image" ? item.data : JSON.parse(item.text);
}
const snapshot = async () => (await call("snapshot")).snapshot;
const ref = (text, role) => {
  const line = text.split("\n").find(l => l.startsWith("- " + role + " "));
  const number = line?.match(/\[ref=(e\d+)\]/)?.[1];
  assert.ok(number, "missing " + role + " in " + text.slice(0, 300));
  return "@" + number;
};
async function exercise(task) {
  const status = await call("status");
  assert.equal(status.engine, "chromium");
  const project = task.includes("库存") ? "B" : "A";
  const note = project === "A" ? "优先处理加急单" : "核对入库清单";
  const url = process.env.FIXTURE_ORIGIN + "/" + project;
  if (task.includes("下载")) {
    await call("click", { selector: task.includes("附件") ? "#cancel" : task.includes("CSV") ? "#blob" : "#transfer" });
    return "已点击测试页面的下载链接。";
  }
  if (task.includes("开发工具")) {
    await call("click", { selector: "#save" });
    return "已提交测试请求。";
  }
  if (task.includes("检查限制")) {
    await call("snapshot", {}, /禁止/);
    await call("network", {}, /禁止/);
    await call("wait", { selector: "#save" }, /禁止/);
    await call("open", { url: url.replace("127.0.0.1", "localhost") }, /不允许访问/);
    const { tabs } = await call("tabs", { action: "list" });
    assert.equal(tabs.length, 1);
    assert.equal(tabs[0].url, null);
    assert.equal(tabs[0].title, null);
    return "网页和网络读取限制已生效。";
  }
  if (task.includes("检查隔离")) {
    const list = await call("tabs", { action: "list" });
    assert.equal(list.tabs.length, 1);
    assert.equal(list.tabs[0].tabId, original);
    return "当前对话只能访问自己的共享页。";
  }
  if (task.includes("人工接管")) {
    const { snapshot } = await call("handoff", { reason: "请检查当前订单备注" });
    assert.ok(snapshot.includes(note));
    return "人工核对已完成，页面内容已重新读取。";
  }
  if (task.includes("后台")) {
    assert.equal(status.boundTabId, original);
    await call("click", { selector: "#save" });
    assert.ok((await snapshot()).includes("保存 3 次"));
    return "后台预览已更新。";
  }
  if (task.includes("关闭后")) {
    await call("snapshot", {}, /关闭/);
    return "已关闭的标签无法继续访问。";
  }
  if (task.includes("独立对话")) {
    assert.equal((await call("tabs", { action: "list" })).tabs.length, 0);
    const { tabId } = await call("open", { url });
    assert.equal((await call("tabs", { action: "list" })).tabs.length, 1);
    assert.ok(tabId && (await snapshot()).includes("保存 0 次"));
    return "已打开独立预览。";
  }
  if (task.includes("详情链接")) {
    await call("click", { selector: "#popup" });
    return "已打开详情页。";
  }
  if (task.includes("标签管理")) {
    const created = await call("tabs", { action: "new", url });
    assert.equal(created.tabs.length, 2);
    assert.notEqual(created.boundTabId, original);
    await call("tabs", { action: "switch", tabId: original });
    await call("tabs", { action: "close", tabId: created.boundTabId });
    assert.equal((await call("tabs", { action: "list" })).tabs.length, 1);
    return "已核对标签切换和关闭。";
  }
  const before = await call("tabs", { action: "list" });
  assert.equal(before.tabs.length, 1,
    "Unexpected initial targets for " + project + ": " + JSON.stringify(before));
  assert.equal(before.tabs[0].url, url);
  await call("wait", { selector: "#field" });
  const tabs = await call("tabs", { action: "list" });
  assert.equal(tabs.tabs.length, 1, "Target vanished while waiting for field");
  assert.equal(tabs.tabs[0].url, url);
  original = tabs.boundTabId;
  assert.ok(original);
  const tree = await snapshot();
  assert.ok(tree.includes("当前工作区 " + project), "workspace storage mismatch: " + tree.slice(0, 360));
  const field = ref(tree, "textbox"), button = ref(tree, "button");
  await call("fill", { selector: field, text: note });
  await call("press", { key: "Enter" });
  await call("click", { selector: button });
  await pause(200);
  const after = await snapshot();
  assert.ok(after.includes(note) && after.includes("保存 2 次") && !after.includes("原有内容"), after.slice(0, 400));
  await call("click", { selector: button }, /失效/);
  const logs = await call("console");
  assert.ok(JSON.stringify(logs).includes("本地诊断 " + project));
  const requests = await call("network", { errorsOnly: true });
  assert.ok(requests.entries.some(r => r.url.endsWith("/missing") && r.status === 404), JSON.stringify(requests));
  assert.ok(!JSON.stringify([logs, requests]).includes("do-not-retain"));
  assert.ok((await call("screenshot")).startsWith("iVBORw0KGgo"));
  const down = await call("scroll", { direction: "down", pixels: 150 });
  assert.ok(down.scrollY > 0, "Did not scroll the document");
  const up = await call("scroll", { direction: "up", pixels: 500 });
  assert.equal(up.scrollY, 0);
  return "已填写并保存“" + note + "”。你可以在右侧继续检查预览。";
}
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  try {
    let result = {};
    if (method === "initialize") result = { protocolVersion: 1, agentInfo: { name: "preview", version: "1" } };
    if (method === "session/list") result = { sessions: [] };
    if (method === "session/new") {
      const browser = params.mcpServers?.find(s => s.name === "sololab-browser");
      if (browser) {
        const env = Object.fromEntries(browser.env.map(e => [e.name, e.value]));
        server = spawn(browser.command, browser.args, { env: { ...process.env, ...env } });
        stdout = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
        await rpc("initialize", { protocolVersion: "2025-06-18" });
        assert.equal((await rpc("tools/list", {})).tools.length, 13);
      }
      result = { sessionId };
    }
    if (method === "session/prompt") {
      const text = await exercise(params.prompt[0].text.split("\n")[0]);
      send({ method: "session/update", params: { sessionId, update: {
        sessionUpdate: "agent_message_chunk", content: { type: "text", text },
      } } });
      result = { stopReason: "end_turn" };
    }
    send({ id, result });
  } catch (error) {
    send({ id, error: { code: -32603, message: String(error).slice(0, 550) } });
  }
}
server?.stdin.end();
