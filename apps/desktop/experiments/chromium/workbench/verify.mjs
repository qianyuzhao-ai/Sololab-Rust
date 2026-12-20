// Drive only the disposable test app. Its window, profile, ACP child processes,
// browser pages, and workspaces belong to this run.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

const out = resolve(import.meta.dirname, "../../../../../target/desktop-chromium/smoke");
const name = "SoloLab Chromium Tests";
const binary = join(out, name + ".app/Contents/MacOS", name);
assert.ok(existsSync(binary), "Build the smoke app first");
const home = mkdtempSync(join(tmpdir(), "sololab-workbench-"));
const store = join(home, "Library/Application Support/com.sololab.app");
const bin = join(home, "bin");
const capture = process.argv.includes("--capture");
const evidence = join(out, "evidence");
for (const dir of [store, bin, evidence, join(home, "tmp")]) mkdirSync(dir, { recursive: true });
for (const cli of ["codex", "codex-acp", "pi", "pi-acp", "grok", "agy", "agent-browser"]) {
  writeFileSync(join(bin, cli), "#!/bin/sh\n" +
    (cli === "agent-browser" ? 'echo unexpected >> "$HOME/agent-browser.log"\n' : "") + "exit 1\n", { mode: 0o700 });
}
const workspaces = ["A", "B"].map(id => {
  const rootPath = join(home, "project-" + id);
  mkdirSync(rootPath);
  return { id, rootPath, name: id === "A" ? "订单管理" : "库存管理", createdAt: new Date().toISOString() };
});
const server = createServer((req, res) => {
  const project = new URL(req.url, "http://local").pathname.slice(1);
  if (project === "slow") { setTimeout(() => res.end(), 2200).unref(); return; }
  if (!["A", "B", "C"].includes(project)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(readFileSync(join(import.meta.dirname, "page.html"), "utf8").replaceAll("__PROJECT__", project));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const config = {
  workspaces,
  themePreference: "light",
  customAgents: [{ id: "fixture", displayName: "本地预览助手", acpCommand: process.execPath,
    acpArgs: [join(import.meta.dirname, "agent.mjs"), origin], env: { FIXTURE_ORIGIN: origin } }],
};
const stateFile = join(store, "workbench-state.json");
writeFileSync(stateFile, JSON.stringify(config));

async function run(expected) {
  const child = spawn(binary, [], { cwd: home, env: {
    HOME: home, CFFIXED_USER_HOME: home, TMPDIR: join(home, "tmp") + "/", SHELL: "/usr/bin/false",
    PATH: [bin, "/usr/bin", "/bin"].join(":"), USER: "fixture", LANG: "en_US.UTF-8",
    RUST_LOG: "warn", SOLOLAB_SMOKE: "1",
  } });
  const closed = once(child, "exit");
  const log = [];
  let windowId, status, last;
  createInterface({ input: child.stderr }).on("line", (line) => {
    log.push(line);
    if (log.length > 30) log.shift();
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (line.startsWith("SMOKE_VIEW ")) child.view = line.slice(11);
    if (line.startsWith("SMOKE_WINDOW ")) windowId = Number(line.slice(13));
    if (line.startsWith("SMOKE_STATE ")) status = JSON.parse(line.slice(12));
  });
  const snap = (file) => {
    if (capture && windowId > 0) execFileSync("/usr/sbin/screencapture", [
      "-x", "-o", "-l" + windowId, join(evidence, file + ".png"),
    ]);
  };
  try {
    const deadline = Date.now() + 95000;
    while (Date.now() < deadline && child.exitCode == null && child.signalCode == null) {
      child.stdin.write("status\n");
      await pause(120);
      if (!status || status.phase === last) continue;
      last = status.phase;
      console.log(expected, child.view, JSON.stringify(status).slice(0, 650));
      if (last === "error") throw Error(status.message);
      if (last === "done") { assert.equal(status.mode, expected); return; }
      if (last === "shortcut") child.stdin.write("address\n");
      if (last.startsWith("capture-")) {
        await pause(400);
        child.stdin.write("status\n");
        await pause(150);
        assert.equal(child.view, status.visible ? status.visible.slice(1) : "-1",
          "Unexpected native view during " + last);
        snap(last.slice(8));
        child.stdin.write("continue\n");
      }
    }
    throw Error("Unexpected exit or timeout: " + JSON.stringify(status));
  } catch (error) {
    snap("failed");
    console.error(log.join("\n").slice(-3000));
    throw error;
  } finally {
    child.stdin.end("quit\n");
    const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
    const [code, signal] = await closed;
    clearTimeout(timer);
    assert.equal(code, 0, "Application did not shut down cleanly: " + signal);
  }
}
try {
  await run("native");
  assert.ok(!existsSync(join(home, "agent-browser.log")), "Classic CLI was called");
  assert.ok(existsSync(join(store, "chromium-preview-classic")));
  await run("classic");
  writeFileSync(stateFile, JSON.stringify({ ...config, browserSecurity: { denyActions: ["eval"] } }));
  rmSync(join(store, "chromium-preview-classic"));
  await run("policy");
  console.log("PASS workbench");
} finally {
  server.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
}
