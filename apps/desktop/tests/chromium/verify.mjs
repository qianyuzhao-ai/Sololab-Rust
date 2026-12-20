// Drive only the disposable test app. Its window, profile, ACP child processes,
// browser pages, and workspaces belong to this run.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

const out = resolve(import.meta.dirname, "../../../../target/desktop-chromium/smoke");
const release = process.argv.includes("--release");
const target = process.argv.includes("--intel") ? "x86_64-apple-darwin" : "";
const profile = resolve(out, "../cargo", target, release ? "release" : "debug");
assert.ok(!(release && process.argv.includes("--dev")), "Use --dev with the debug build");
const binary = process.argv.includes("--dev") ? join(profile, "sololab-desktop") :
  join(profile, "bundle/macos/Sololab.app/Contents/MacOS/sololab-desktop");
assert.ok(existsSync(binary), "Build the smoke app first");
const home = mkdtempSync(join(tmpdir(), "sololab-workbench-"));
const store = join(home, "Library/Application Support/com.sololab.app");
const bin = join(home, "bin");
const capture = process.argv.includes("--capture");
const png = capture ? createRequire(import.meta.url)("playwright-core/lib/utilsBundle").PNG : undefined;
// Check the actual composited window, not a CDP capture of the renderer. The
// two project forms have distinct accent colors in light and dark themes.
function painted(file) {
  const { width, height, data } = png.sync.read(readFileSync(join(evidence, file + ".png")));
  let orders = 0, stock = 0, darkOrders = 0;
  for (let y = Math.round(height * .22); y < height * .77; y++) {
    for (let x = Math.round(width * .6); x < width * .99; x++) {
      const offset = 4 * (y * width + x);
      const r = data[offset], g = data[offset + 1], b = data[offset + 2];
      if (g > r + 36 && g > b + 12) {
        orders++;
        if (g > 155) darkOrders++;
      }
      if (b > r + 48 && b > g + 36) stock++;
    }
  }
  if (file === "dark") return darkOrders > 500 && stock < 500;
  return file === "stock" ? stock > 500 && orders < 500 : orders > 500 && stock < 500;
}
const downloads = join(home, "Downloads");
const evidence = join(out, "evidence");
for (const dir of [store, bin, evidence, downloads, join(home, "tmp")]) mkdirSync(dir, { recursive: true });
for (const cli of ["codex", "codex-acp", "pi", "pi-acp", "grok", "agy", "agent-browser"]) {
  writeFileSync(join(bin, cli), "#!/bin/sh\n" +
    (cli === "agent-browser" ? 'echo unexpected >> "$HOME/agent-browser.log"\n' : "") + "exit 1\n", { mode: 0o700 });
}
const workspaces = ["A", "B"].map(id => {
  const rootPath = join(home, "project-" + id);
  mkdirSync(rootPath);
  return { id, rootPath, name: id === "A" ? "订单管理" : "库存管理", createdAt: new Date().toISOString() };
});
let forbiddenRequests = 0;
const server = createServer((req, res) => {
  const project = new URL(req.url, "http://local").pathname.slice(1);
  if (project === "missing" && req.url.includes("probe=1")) forbiddenRequests++;
  if (project === "blocked") { forbiddenRequests++; res.end("not allowed"); return; }
  if (project === "redirect") { res.writeHead(302, { Location: origin.replace("127.0.0.1", "localhost") + "/blocked" }); res.end(); return; }
  if (project === "policy") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><script>
      const url = location.origin.replace("127.0.0.1", "localhost") + "/blocked";
      Promise.allSettled([fetch(url, { mode: "no-cors" }), fetch("/redirect", { mode: "no-cors" })])
        .then(() => document.title = "限制已生效");
    </script>`);
    return;
  }
  if (["transfer", "cancel", "dismiss"].includes(project)) {
    const chunk = Buffer.alloc(32768, 65);
    const count = project === "cancel" ? 250 : 3;
    res.writeHead(200, { "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="' + project + '.bin"', "Content-Length": count * chunk.length });
    let sent = 0;
    const timer = setInterval(() => {
      res.write(chunk);
      if (++sent === count) res.end();
    }, 50);
    res.on("close", () => clearInterval(timer));
    return;
  }
  if (project === "asset") {
    const timer = setTimeout(() => res.writeHead(204).end(), 30000).unref();
    res.on("close", () => clearTimeout(timer));
    return;
  }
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
    const deadline = Date.now() + (target ? 210000 : 95000);
    while (Date.now() < deadline && child.exitCode == null && child.signalCode == null) {
      child.stdin.write("status\n");
      await pause(120);
      if (!status || status.phase === last) continue;
      last = status.phase;
      console.log(expected, child.view, JSON.stringify(status).slice(0, 650));
      if (last === "error") throw Error(status.message + " (forbidden requests received: " + forbiddenRequests + ")");
      if (last === "done") { assert.equal(status.mode, expected); return; }
      if (last === "address" && capture) child.stdin.write("present\n");
      const shortcut = {
        shortcut: "l", "shortcut-find": "f", "shortcut-zoom": "=", "shortcut-bookmark": "d",
        "shortcut-close": "w", "shortcut-restore": "T", "shortcut-tab": "t", "shortcut-blank-close": "w",
      }[last];
      if (shortcut) child.stdin.write(shortcut + "\n");
      if (last.startsWith("capture-")) {
        if (capture) child.stdin.write("present\n");
        await pause(400);
        const wanted = status.visible ? status.visible.slice(1) : "-1";
        // Dialog exit and geometry transitions can finish on different AppKit
        // turns. Observe the real mounted view, including the hidden state.
        for (let i = 0; i < 30; i++) {
          child.stdin.write("status\n");
          await pause(100);
          if (child.view === wanted) break;
        }
        assert.equal(child.view, wanted, "Unexpected native view during " + last);
        if (capture) {
          assert.ok(windowId > 0, "Missing workbench window");
          const file = last.slice(8);
          for (let i = 0; ; i++) {
            snap(file);
            if (!status.visible || painted(file)) break;
            assert.ok(i < 9, "Wrong page or empty native surface during " + last);
            child.stdin.write("present\n");
            await pause(300);
          }
        }
        child.stdin.write("continue\n");
      }
    }
    throw Error("Unexpected exit or timeout: " + JSON.stringify(status));
  } catch (error) {
    console.error(log.join("\n").slice(-4800));
    if (child.exitCode == null && child.signalCode == null) {
      try { snap("failed"); } catch { /* The test window may have closed already. */ }
    }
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
  const catalog = join(store, release ? "browser-v1" : "browser-dev-v1", "Library");
  for (const file of readdirSync(catalog).filter(name => name.endsWith(".json"))) {
    const saved = JSON.parse(readFileSync(join(catalog, file), "utf8"));
    if (saved.bookmarks.some(row => row.url === origin + "/A")) {
      assert.ok(saved.closed.some(row => row.url === origin + "/C"), "Committed popup missing from disk");
      assert.ok(!JSON.stringify(saved).includes("/slow"), "Cancelled request retained before commit");
    }
  }
  assert.ok(!existsSync(join(home, "agent-browser.log")), "Classic CLI was called");
  assert.equal(forbiddenRequests, 0, "A blocked request reached the server");
  const output = extension => {
    const files = readdirSync(downloads).filter(file => file.endsWith(extension));
    assert.equal(files.length, 1, "Expected a single " + extension + " export");
    const [name] = files;
    return readFileSync(join(downloads, name));
  };
  const pdf = output(".pdf");
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.includes(Buffer.from("%%EOF")));
  const mp4 = output(".mp4");
  for (const tag of ["ftyp", "moov", "mdat", "avc1"]) assert.ok(mp4.includes(Buffer.from(tag)), "Missing " + tag);
  const har = output(".har").toString("utf8");
  assert.ok(!har.includes("do-not-retain"));
  const entries = JSON.parse(har).log.entries.filter(row => row.request.url.endsWith("/missing"));
  assert.equal(entries.length, 12, "HAR must cover both batches even after clearing the drawer");
  assert.equal(entries.filter(row => row.response.status === 200).length, 6);
  assert.equal(entries.filter(row => row.response.status === 0 && row.response.statusText).length, 6);
  const transfers = readdirSync(downloads).filter(file => file.endsWith(".bin"))
    .map(file => readFileSync(join(downloads, file))).sort((a, b) => a.length - b.length);
  assert.equal(transfers.length, 2, "Only two permitted downloads may complete");
  assert.deepEqual(transfers[0], Buffer.from("item,count\nfixture,5\n"));
  assert.deepEqual(transfers[1], Buffer.alloc(3 * 32768, 65));
  for (const mode of ["reopen", "cleared"]) {
    const saved = JSON.parse(readFileSync(stateFile, "utf8"));
    saved.customAgents[0].acpArgs = [join(import.meta.dirname, "agent.mjs"), mode, origin];
    writeFileSync(stateFile, JSON.stringify(saved));
    await run(mode);
  }
  const root = join(store, release ? "browser-v1" : "browser-dev-v1", "Library");
  const indexes = readdirSync(root).filter(name => name.endsWith(".json")).map(file => readFileSync(join(root, file), "utf8"));
  assert.equal(indexes.length, 2);
  assert.ok(!indexes.some(index => /do-not-retain|isolated-only|sessionId|documentId/.test(index)));
  console.log("PASS workbench", { pdf: pdf.length, mp4: mp4.length, har: har.length });
} finally {
  server.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
}
