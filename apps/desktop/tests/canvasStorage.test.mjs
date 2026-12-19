import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { appendPages, writeFrames } from "../src/views/canvas/model.ts";

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
after(() => server.close());
const { openCanvasStorage } = await server.ssrLoadModule("/src/views/canvas/canvasStorage.ts");
const root = "sololab:canvas:v1:project:demo";
const frames = appendPages([], [{ name: "首页", width: 390, height: 844, html: "<main>Hello</main>" }]);

function setup() {
  const local = new Map();
  const errors = [];
  const writes = [];
  const disk = { revision: null, project: null };
  const storage = {
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
    removeItem: (key) => local.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  globalThis.window = { __TAURI_INTERNALS__: {
    async invoke(command, args) {
      assert.equal(args.workspaceId, "demo");
      if (command === "load_project_canvas") return structuredClone(disk);
      assert.equal(command, "save_project_canvas");
      if (args.expected !== disk.revision) throw Error("conflict");
      writes.push(args.expected);
      disk.project = structuredClone(args.project);
      disk.revision = "r" + writes.length;
      return disk.revision;
    },
  } };
  return { local, disk, errors, writes, open: () => openCanvasStorage("demo", (error) => errors.push(error)) };
}

test("migrates all legacy boards once, leaves backups intact and prefers project files on reopen", async () => {
  const { local, open, writes, disk } = setup();
  local.set(root + ":library", JSON.stringify({
    active: "other",
    boards: [{ id: "main", name: "主画布", tokens: {} }, { id: "other", name: "详情", tokens: { "--brand": "red" } }],
  }));
  local.set(root, writeFrames(frames));
  local.set(root + ":board:other", writeFrames(frames));
  const backup = new Map(local);
  const store = await open();
  assert.equal(store.library.active, "other");
  assert.equal(store.library.boards[1].tokens["--brand"], "red");
  assert.deepEqual(store.scene("main").frames, frames);
  assert.deepEqual(store.scene("other").frames, frames);
  assert.deepEqual(local, backup);
  disk.project.boards.main.frames[0].html = "external";
  assert.equal((await open()).scene("main").frames[0].html, "external");
  assert.deepEqual(writes, [null]);
});

test("serializes rapid edits and board changes, then stops on disk conflict", async () => {
  const { disk, writes, errors, open } = setup();
  const store = await open();
  assert.deepEqual(writes, []);
  store.saveScene("main", { frames, drawings: [] });
  store.saveLibrary({ active: "b", boards: [...store.library.boards, { id: "b", name: "B", tokens: {} }] });
  store.saveScene("b", { frames, drawings: [] });
  await store.flush();
  assert.deepEqual(writes, [null, "r1", "r2"]);
  assert.deepEqual((await open()).scene("b").frames, frames);
  disk.revision = "external";
  store.saveScene("b", { frames: [], drawings: [] });
  await assert.rejects(store.flush(), /conflict/);
  assert.equal(store.failed, true);
  assert.equal(errors.length, 1);
  assert.throws(() => store.saveScene("main", { frames: [], drawings: [] }), /conflict/);
  assert.deepEqual((await open()).scene("b").frames, frames);
});

test("aborts migration without writing when a legacy document is corrupt", async () => {
  const { local, open, writes } = setup();
  local.set(root, "invalid");
  await assert.rejects(open());
  assert.deepEqual(writes, []);
  assert.equal(local.get(root), "invalid");
});

test("standalone canvas stays local and never calls the host", async () => {
  const { local } = setup();
  const store = await openCanvasStorage(null, assert.fail);
  store.saveScene("main", { frames, drawings: [] });
  await store.flush();
  assert.equal(local.get("sololab:canvas:v1:local"), writeFrames(frames));
});

test("mixed legacy boards expose only HTML and preserve opaque records during migration and saves", async () => {
  const { local, disk, open } = setup();
  const old = { ...frames[0], id: "component", html: "", react: { bundle: 0 } };
  const bundles = [{ js: "legacy code", styles: "", sources: {} }];
  const original = JSON.stringify({ version: 1, frames: [old, ...frames], bundles });
  local.set(root, original);
  const store = await open();
  assert.deepEqual(store.scene("main").frames, frames);
  const updated = [{ ...frames[0], html: "<p>Updated</p>" }];
  store.saveScene("main", { frames: updated, drawings: [] });
  await store.flush();
  assert.deepEqual(disk.project.boards.main.frames, [old, ...updated]);
  assert.deepEqual(disk.project.boards.main.bundles, bundles);
  assert.equal(local.get(root), original);
  assert.deepEqual((await open()).scene("main").frames, updated);
});

const label = { id: "note", kind: "text", text: "下一步", color: "blue", size: "m", x: -30, y: 20, width: 72, height: 24 };
const stroke = { id: "line", kind: "pen", color: "ink", size: "s", x: 0, y: 0, width: 2, height: 1, points: [[0, 1], [2, 0]] };

test("drawings round-trip alone and alongside HTML, including board switches and removing the last stroke", async () => {
  for (const project of [false, true]) {
    const { open } = setup();
    const reopen = project ? open : () => openCanvasStorage(null, assert.fail);
    const store = await reopen();
    store.saveScene("main", { frames, drawings: [stroke, label] });
    store.saveLibrary({ active: "b", boards: [...store.library.boards, { id: "b", name: "B", tokens: {} }] });
    store.saveScene("b", { frames: [], drawings: [label] });
    await store.flush();
    const saved = await reopen();
    assert.deepEqual(saved.scene("main"), { frames, drawings: [stroke, label] });
    assert.deepEqual(saved.scene("b"), { frames: [], drawings: [label] });
    saved.saveScene("main", { frames, drawings: [] });
    await saved.flush();
    assert.deepEqual((await reopen()).scene("main"), { frames, drawings: [] });
  }
});

test("malformed sketches and drawing IDs colliding with HTML or archived frames abort migration", async () => {
  const { local, open, writes } = setup();
  const old = { ...frames[0], id: "legacy", react: {} };
  for (const drawings of [null, {}, [label, label], [{ ...label, id: frames[0].id }], [{ ...label, id: old.id }],
    [{ ...stroke, points: [] }], [{ ...stroke, points: [[0, "NaN"]] }], [{ ...label, color: "url(bad)" }]]) {
    local.set(root, JSON.stringify({ version: 1, frames: [old, ...frames], drawings }));
    await assert.rejects(open(), /绘图/);
  }
  assert.deepEqual(writes, []);
});
