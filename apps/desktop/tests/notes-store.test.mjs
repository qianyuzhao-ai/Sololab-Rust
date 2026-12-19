import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { NotesStore } = await tsImport("../src/views/notes/store.ts", import.meta.url);
Object.defineProperty(globalThis, "localStorage", { value: { setItem() {}, getItem() {} }, configurable: true });

function paragraph(id, text) {
  return { id, type: "paragraph", props: {}, children: [], content: [{ type: "text", text, styles: {} }] };
}

async function fixture() {
  let doc = { id: "p", title: "阅读", tags: [], parentId: null, favorite: false, day: null, revision: 1,
    blocks: [paragraph("a", "上半段"), paragraph("b", "下半段")] };
  const calls = [];
  let before = () => {};
  const store = new NotesStore(async req => {
    calls.push(req);
    await before(req);
    switch (req.kind) {
      case "index": return { pages: [structuredClone(doc)] };
      case "read": return structuredClone(doc);
      case "save":
        if (req.document.revision !== doc.revision) throw Error("笔记已在其他位置更新");
        doc = structuredClone({ ...req.document, revision: doc.revision + 1 });
        return structuredClone(doc);
      case "saveCopy": return { ...req.document, id: "copy", revision: 1 };
      default: assert.fail("Unexpected request " + req.kind);
    }
  });
  await store.open(doc.id);
  return {
    store, calls, doc: () => doc, before: f => { before = f; },
    remote: changes => { doc = { ...doc, ...changes, revision: doc.revision + 1 }; },
  };
}

test("a queued change is saved before a note reference is resolved and the last revision is sent once", async () => {
  const { store, before, doc, calls } = await fixture();
  const first = Promise.withResolvers();
  let pause = true;
  before(req => { if (req.kind === "save" && pause) { pause = false; return first.promise; } });
  store.edit({ title: "第一稿" });
  const writing = store.flush();
  store.edit({ title: "第二稿" });
  const sending = store.references(["p", "p"]);
  first.resolve();
  await writing;
  assert.deepEqual(await sending, [{pageId: "p", revision: 3}]);
  assert.equal(doc().title, "第二稿");
  assert.equal(calls.filter(req => req.kind === "save").length, 2);
  assert.equal(store.pending, false);
});

test("retry an uncertain save with its original ID and do not navigate away on an error", async () => {
  const {store, calls, before} = await fixture();
  before(req => { if (req.kind === "save") throw Error("磁盘空间不足"); });
  store.edit({title: "最后一段"});
  await assert.rejects(store.open("tasks"), /磁盘空间不足/);
  assert.equal(store.snapshot().location.id, "p");
  assert.equal(store.snapshot().current.title, "最后一段");
  assert.equal(store.snapshot().dirty, true);
  before(() => {});
  await store.open("tasks");
  const [a,b] = calls.filter(req => req.kind === "save");
  assert.equal(a.requestId, b.requestId);
  assert.equal(store.snapshot().location.id, "tasks");
});

test("Agent and human changes to disjoint blocks merge even after editor normalization", async () => {
  const { store, remote, doc } = await fixture();
  const normalized = paragraph("b", "下半段");
  normalized.props = { backgroundColor: "default", textAlignment: "left", textColor: "default" };
  normalized.content = [{ styles: {}, text: "下半段", type: "text" }];
  store.edit({ blocks: [paragraph("a", "人"), normalized] });
  remote({blocks: [doc().blocks[0], paragraph("b", "Agent")]});
  await store.externalChange();
  await store.flush();
  assert.deepEqual(doc().blocks.map(b => b.content[0].text), ["人", "Agent"]);
  assert.equal(store.snapshot().conflict, undefined);
  assert.equal(store.snapshot().dirty, false);
});

test("a conflict holds the local draft until an atomic copy is made, leaving the remote page untouched", async () => {
  const {store, remote, doc, calls} = await fixture();
  store.edit({title:"人"});
  remote({title:"Agent"});
  await assert.rejects(store.flush(), /已在其他位置更新/);
  await assert.rejects(store.references(["p"]), /冲突/);
  assert.equal(store.snapshot().current.title,"人");
  assert.equal(store.snapshot().conflict.title,"Agent");
  await store.saveCopy();
  assert.deepEqual(calls.filter(r => r.kind.startsWith("save")).map(r => r.kind), ["save","saveCopy"]);
  assert.equal(store.snapshot().current.id,"copy");
  assert.equal(store.snapshot().current.title,"人");
  assert.equal(doc().title,"Agent");
});

test("an unfinished composition is never sent or replaced by an external change", async () => {
  const {store, remote} = await fixture();
  store.composing = true;
  remote({title:"Agent 已更新"});
  await store.externalChange();
  assert.equal(store.snapshot().current.title,"阅读");
  await assert.rejects(store.references(["p"]),/完成中文输入/);
  const done = Promise.withResolvers();
  const stop = store.subscribe(() => { if (store.snapshot().current.title === "Agent 已更新") done.resolve(); });
  store.composing = false;
  store.resume();
  await done.promise;
  stop();
});
