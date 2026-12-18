import assert from "node:assert/strict";
import test from "node:test";
import { comparePages, pathTo, planMove, searchNotes } from "../src/stores/noteTree.ts";

function page(id, createdAt, parentId = null) {
  return { id, createdAt, title: id, parentId, blocks: [] };
}

function move(pages, source, target, placement) {
  for (const { page, parentId, position } of planMove(pages, source, target, placement)) {
    Object.assign(page, { parentId, position });
  }
  return pages.sort(comparePages).filter((item) => !item.parentId).map((item) => item.id);
}

test("legacy pages use creation order and tight insertion gaps are reindexed", () => {
  const a = page("A", 10);
  const b = page("B", 11);
  const c = page("C", 12);
  const pages = [a, b, c];
  assert.deepEqual(move(pages, c, b, "before"), ["A", "C", "B"]);
  assert.deepEqual(move(pages, a, b, "after"), ["C", "B", "A"]);
  assert.deepEqual(move(pages, b, c, "before"), ["B", "C", "A"]);
});

test("subtrees move intact and cyclic drops are rejected", () => {
  const a = page("A", 10);
  const b = page("B", 20);
  const c = page("C", 30, "B");
  const pages = [a, b, c];
  assert.deepEqual(move(pages, b, a, "inside"), ["A"]);
  assert.deepEqual(pathTo(pages, c), [a, b, c]);
  assert.deepEqual(planMove(pages, a, c, "inside"), []);
  assert.deepEqual(planMove(pages, a, a, "before"), []);
  assert.deepEqual(move(pages, b, null, "inside"), ["A", "B"]);
  assert.deepEqual(pathTo(pages, c), [b, c]);
});

test("search indexes nested styled text and link labels but skips block metadata", () => {
  const note = page("项目记录", 10);
  note.blocks = [{
    type: "toggleListItem", content: [], children: [{
      type: "callout", children: [], content: [
        { type: "text", text: "参见" },
        { type: "link", href: "https://example.org", content: [{ text: "Guide" }] },
      ],
    }],
  }];
  assert.deepEqual(searchNotes([note], "项目"), [note]);
  assert.deepEqual(searchNotes([note], "参见guide"), [note]);
  assert.deepEqual(searchNotes([note], "callout"), []);
});
