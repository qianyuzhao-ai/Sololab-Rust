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
const { openCanvasStorage, LegacyImportError } = await server.ssrLoadModule("/src/views/canvas/canvasStorage.ts");
const root = "sololab:canvas:v1:project:demo";
const standalone = "sololab:canvas:v1:local";
const webKey = "sololab:canvas:v2";
const frames = appendPages([], [{ name: "首页", width: 390, height: 844, html: "<main>Hello</main>" }]);
const label = { id: "note", kind: "text", text: "下一步", color: "blue", size: "m", x: -30, y: 20, width: 72, height: 24 };
const stroke = { id: "line", kind: "pen", color: "ink", size: "s", x: 0, y: 0, width: 2, height: 1, points: [[0, 1], [2, 0]] };
const second = { id: "b", name: "读书笔记", tokens: {} };
const empty = { version: 1, frames: [] };

function source(sourceId, html) {
  return { sourceId, error: null, data: {
    library: { version: 1, active: "main", boards: [{ id: "main", name: "主画布", tokens: {} }] },
    boards: { main: { version: 1, frames: [{ ...frames[0], html, previewScripts: true }], drawings: [stroke] } },
  } };
}

function setup(desktop = true) {
  const local = new Map();
  const errors = [];
  const writes = [];
  const disk = { snapshot: null, legacy: [] };
  const storage = {
    get length() { return local.size; },
    key: (i) => [...local.keys()][i] ?? null,
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  async function invoke(command, args = {}) {
    assert.equal(Object.hasOwn(args, "workspaceId"), false);
    if (command === "load_canvas_library") return structuredClone(disk);
    assert.equal(command, "save_canvas_library");
    const { expected, change } = structuredClone(args);
    if (expected !== (disk.snapshot?.revision ?? null)) throw Error("conflict");
    writes.push({ expected, change });
    if (change.kind === "initialize") {
      assert.equal(disk.snapshot, null);
      disk.snapshot = { data: change.data };
    } else if (change.kind === "scene") {
      assert.equal(disk.snapshot.data.library.active, change.id);
      disk.snapshot.data.boards[change.id] = change.board;
    } else {
      assert.equal(change.kind, "library");
      const boards = Object.fromEntries(change.library.boards.map(({ id }) => [id, disk.snapshot.data.boards[id] ?? empty]));
      disk.snapshot.data = { library: change.library, boards };
    }
    disk.snapshot.revision = "r" + writes.length;
    return disk.snapshot.revision;
  }
  globalThis.window = desktop ? { __TAURI_INTERNALS__: { invoke } } : {};
  return { local, disk, errors, writes, open: (skip = false) => openCanvasStorage((e) => errors.push(e), skip) };
}

test("one personal library merges local, project and WebView boards without clobbering names or IDs", async () => {
  const { local, open, writes, disk } = setup();
  local.set(standalone + ":library", JSON.stringify({
    active: "other",
    boards: [{ id: "main", name: "主画布", tokens: {} }, { id: "other", name: "详情", tokens: { "--brand": "red" } }],
  }));
  local.set(standalone, writeFrames(frames));
  local.set(standalone + ":board:other", JSON.stringify({ ...empty, drawings: [label] }));
  local.set(root, "stale WebView copy");
  local.set("sololab:canvas:v1:project:older", writeFrames(frames));
  disk.legacy.push(source("demo", "<p>A</p>"), source("second", "<p>B</p>"));
  const backup = new Map(local);
  const [store, concurrent] = await Promise.all([open(), open()]);
  const { boards, active } = store.library;
  assert.deepEqual(store.library, concurrent.library);
  assert.equal(active, "other");
  assert.deepEqual(boards.map((b) => b.name), ["主画布", "详情", "主画布（2）", "主画布（3）", "主画布（4）"]);
  assert.equal(new Set(boards.map((b) => b.id)).size, 5);
  assert.equal(boards[1].tokens["--brand"], "red");
  assert.deepEqual(store.scene("main").frames, frames);
  assert.deepEqual(store.scene("other").drawings, [label]);
  for (const [index, html] of [[2, "<p>A</p>"], [3, "<p>B</p>"], [4, frames[0].html]]) {
    const doc = store.scene(boards[index].id);
    assert.deepEqual(doc.frames, [{ ...frames[0], html, previewScripts: false }]);
    if (index !== 4) assert.deepEqual(doc.drawings, [stroke]);
  }
  assert.equal(disk.legacy[0].data.boards.main.frames[0].previewScripts, true);
  assert.equal(JSON.stringify(disk.snapshot).includes("sourceId"), false);
  assert.deepEqual(local, backup);
  disk.legacy = [source("new-project", "new")];
  local.set(standalone, "invalid");
  assert.deepEqual((await open()).library, store.library);
  assert.equal(writes.length, 1);
});

test("desktop writes each gesture and list change in order, including a rapid tab reopen", async () => {
  const { local, disk, writes, errors, open } = setup();
  const store = await open();
  store.saveScene("main", { frames, drawings: [stroke, label] });
  store.saveLibrary({ active: "b", boards: [...store.library.boards, second] });
  assert.throws(() => store.saveScene("main", { frames: [], drawings: [] }), /切换/);
  store.saveScene("b", { frames: [], drawings: [label] });
  const reopened = await open();
  assert.equal(local.size, 0);
  assert.deepEqual(writes.map(({ expected, change }) => [expected, change.kind]),
    [[null, "initialize"], ["r1", "scene"], ["r2", "library"], ["r3", "scene"]]);
  assert.equal(Object.hasOwn(writes.at(-1).change, "library"), false);
  assert.equal(reopened.library.active, "b");
  assert.deepEqual(reopened.scene("main"), { frames, drawings: [stroke, label] });
  assert.deepEqual(reopened.scene("b"), { frames: [], drawings: [label] });
  disk.snapshot.revision = "external";
  store.saveScene("b", { frames: [], drawings: [] });
  store.saveScene("b", { frames, drawings: [] });
  await assert.rejects(store.flush(), /conflict/);
  assert.equal(store.failed, true);
  assert.equal(errors.length, 1);
  assert.throws(() => store.saveScene("b", { frames: [], drawings: [] }), /conflict/);
  assert.deepEqual((await open()).scene("b").drawings, [label]);
});

test("migration never publishes partial data unless the user chooses to skip unreadable sources", async () => {
  const { local, disk, open, writes } = setup();
  local.set(standalone, JSON.stringify({ ...empty, drawings: [label] }));
  local.set(root, "invalid");
  await assert.rejects(open(), LegacyImportError);
  local.set(root, writeFrames(frames));
  disk.legacy.push({ sourceId: "demo", data: null, error: "missing file" });
  await assert.rejects(open(), /missing file/);
  assert.deepEqual(writes, []);
  const available = await open(true);
  assert.equal(available.library.boards.length, 1);
  assert.deepEqual(available.scene("main"), { frames: [], drawings: [label] });
  assert.equal(local.get(root), writeFrames(frames));
  disk.snapshot.data.library.active = "missing";
  await assert.rejects(open(true), /画布列表损坏/);
  assert.equal(writes.length, 1);
});

test("web preview has a single key, keeps v1 backups and rejects stale tabs", async () => {
  const { local, writes, errors, open } = setup(false);
  local.set(standalone, writeFrames(frames));
  const first = await open();
  const stale = await open();
  assert.deepEqual(first.scene("main").frames, frames);
  first.saveScene("main", { frames: [], drawings: [label] });
  assert.throws(() => stale.saveScene("main", { frames, drawings: [] }), /其他窗口/);
  assert.equal(errors.length, 1);
  assert.equal(local.get(standalone), writeFrames(frames));
  assert.deepEqual(JSON.parse(local.get(webKey)).boards.main.drawings, [label]);
  assert.deepEqual(writes, []);
});

test("mixed legacy boards expose only HTML and preserve opaque records and assets when saved", async () => {
  const { local, disk, open } = setup();
  const old = { ...frames[0], id: "component", html: "", react: { bundle: 0 } };
  const bundles = [{ js: "legacy code", styles: "", sources: {} }];
  const original = JSON.stringify({ version: 1, frames: [old, ...frames], bundles });
  local.set(standalone, original);
  const store = await open();
  assert.deepEqual(store.scene("main").frames, frames);
  const updated = [{ ...frames[0], html: "<p>Updated</p>" }];
  store.saveScene("main", { frames: updated, drawings: [] });
  await store.flush();
  const doc = disk.snapshot.data.boards.main;
  assert.deepEqual(doc.frames, [old, ...updated]);
  assert.deepEqual(doc.bundles, bundles);
  assert.equal(local.get(standalone), original);
  assert.deepEqual((await open()).scene("main").frames, updated);
});

test("renaming preserves content, deletion and clearing the last stroke survive restart on both backends", async () => {
  for (const desktop of [false, true]) {
    const { open } = setup(desktop);
    const store = await open();
    const main = store.library.boards[0];
    store.saveScene("main", { frames, drawings: [stroke] });
    store.saveLibrary({ active: "b", boards: [main, second] });
    store.saveScene("b", { frames: [], drawings: [label] });
    store.saveLibrary({ active: "main", boards: [main, { ...second, name: "改名" }] });
    const saved = await open();
    assert.deepEqual(saved.scene("main"), { frames, drawings: [stroke] });
    assert.deepEqual(saved.scene("b"), { frames: [], drawings: [label] });
    assert.equal(saved.library.boards[1].name, "改名");
    assert.throws(() => saved.saveLibrary({ active: "main", boards: [] }));
    saved.saveScene("main", { frames, drawings: [] });
    saved.saveLibrary({ active: "main", boards: [main] });
    const final = await open();
    assert.deepEqual(final.scene("main"), { frames, drawings: [] });
    assert.equal(final.library.boards.length, 1);
    assert.throws(() => final.scene("b"));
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
