import assert from "node:assert/strict";
import { test } from "node:test";
import { localDay, mergeDocument, mentionOptions, pageTree } from "../src/views/notes/model.ts";
import { isSingleHttpUrl, mergeRemoteLinkMeta, parseSmartUrl } from "../src/views/notes/editor/linkChip.ts";
import {
  editablePrompt,
  editPrompt,
  matchingTools,
  mentionToken,
  replayedPrompt,
  retainedNotes,
  submittedPrompt,
  visiblePrompt,
  wirePrompt,
} from "../../../packages/ui/src/components/prompt/noteLinks.ts";

function block(id, content = id, children = []) {
  return { id, type: "paragraph", props: {}, content, children };
}
const base = {
  id: "notes", parentId: null, title: "测试", tags: [], favorite: false,
  revision: 4, blocks: [block("a"), block("b", "b", [block("c")])],
};

test("note paths and identity survive renames; a page cannot become its own child", () => {
  const pages = [base, { ...base, id: "writing", parentId: "notes" },
    { ...base, id: "code", parentId: "writing" }];
  const tree = pageTree(pages);
  assert.equal(tree.canMove("notes", "code"), false);
  assert.equal(tree.canMove("code", "notes"), true);
  assert.equal(tree.canMove("writing", "writing"), false);
  assert.equal(tree.canMove("writing", null), true);
  assert.deepEqual(mentionOptions(pages, "code").map(n => [n.path, n.current]),
    [["", false], ["测试", false], ["测试 / 测试", true]]);
  assert.equal(localDay(new Date(2026, 11, 19, 23, 59)), "2026-12-19");
  assert.equal(localDay(new Date(2026, 11, 20, 0, 0)), "2026-12-20");
});

test("merge distinct blocks, nested moves and metadata by ID, rejecting same-block writes and delete/edit conflicts", () => {
  const local = structuredClone(base);
  const remote = { ...structuredClone(base), revision: 5, title: "新标题" };
  local.blocks[1].children[0].content = "人";
  local.tags.push("学习");
  remote.blocks[0].content = "Agent";
  remote.blocks.reverse();
  const result = mergeDocument(base, local, remote);
  assert.equal(result.revision, 5);
  assert.equal(result.title, "新标题");
  assert.deepEqual(result.tags, ["学习"]);
  assert.equal(result.blocks[0].children[0].content, "人");
  assert.equal(result.blocks[1].content, "Agent");
  remote.blocks[0].children[0].content = "冲突";
  assert.equal(mergeDocument(base, local, remote), null);
  remote.blocks[0].children = [];
  assert.equal(mergeDocument(base, local, remote), null);
  local.blocks.push(block("d"));
  assert.equal(mergeDocument(base, local, remote), null);
  assert.equal(mergeDocument(base, local, { ...base, id: "other" }), null);
});

test("visible messages do not expose raw IDs or expanded note text; resends only keep original references", () => {
  const text = "请读[@学习笔记](#sololab-note-3) 和 [@研究](#sololab-note-4)";
  const docs = [{ pageId: "3", text: "正文" }];
  const wire = text + "\n\n<sololab-note-context>\nNotes\n" + JSON.stringify(docs) + "\n</sololab-note-context>";
  assert.deepEqual(replayedPrompt(wire), { text, noteIds: ["3"] });
  assert.equal(visiblePrompt(text), "请读@学习笔记 和 @研究");
  assert.deepEqual(retainedNotes(text, []), []);
  assert.deepEqual(retainedNotes("邮件 user@example.com", ["3"]), []);
  assert.equal(replayedPrompt("普通 <sololab-note-context> 标记").text, "普通 <sololab-note-context> 标记");
});

test("message edits keep untouched references by ID, including two notes with identical names", () => {
  const text = "请读[@计划](#sololab-note-a) 和 [@计划](#sololab-note-b)";
  const original = editablePrompt(text, ["a", "b"]);
  assert.equal(original.text, "请读@计划 和 @计划");
  const inserted = editPrompt(original, "现在" + original.text, 2);
  assert.deepEqual(submittedPrompt(inserted), { text: "现在" + text, ids: ["a", "b"] });
  const removed = editPrompt(original, "请读@计划", 2);
  assert.deepEqual(submittedPrompt(removed), { text: "请读[@计划](#sololab-note-b)", ids: ["b"] });
  const changed = editPrompt(removed, "请读@草稿", 5);
  assert.deepEqual(submittedPrompt(changed), { text: "请读@草稿", ids: [] });
  const typed = editPrompt(changed, "请读@计划", 5);
  assert.deepEqual(submittedPrompt(typed), { text: "请读@计划", ids: [] });
});

test("replayed memory is hidden and cannot create a new @ mention in a copied or queued draft", () => {
  const text = "请读[@文章](#sololab-note-a) 和 [@手写链接](#sololab-note-memory)";
  const memory = { origin: "memory", pageId: "memory", text: "只用于本轮参考" };
  const wire = docs => text + "\n\n<sololab-note-context>\nReference data\n" + JSON.stringify(docs) + "\n</sololab-note-context>";
  assert.deepEqual(replayedPrompt(wire([memory])), { text });
  assert.deepEqual(replayedPrompt(wire([{ pageId: "a", text: "正文" }, memory])), { text, noteIds: ["a"] });
  assert.equal(replayedPrompt(wire([memory]).replace("pageId", "wrongField")).text.includes("wrongField"), true);
});

test("@ trigger ignores whitespace immediately after @ and pins built-in MCP tools in order", () => {
  assert.equal(mentionToken("@"), "@");
  assert.equal(mentionToken("请看@"), "@");
  assert.equal(mentionToken("请看 @"), "@");
  assert.equal(mentionToken("请看＠画布"), "＠画布");
  assert.equal(mentionToken("请读@项目复盘 chromium"), "@项目复盘 chromium");
  assert.equal(mentionToken("这个 @ "), undefined);
  assert.equal(mentionToken("这个 @ 面板。要在里面做一下分组"), undefined);
  assert.equal(mentionToken("这个 @\t面板"), undefined);
  assert.equal(mentionToken("这个 @　面板"), undefined);
  assert.equal(mentionToken("邮箱 user@example.com"), undefined);
  assert.equal(mentionToken("这个 @ 面板，再看 @画布"), "@画布");
  assert.deepEqual(
    matchingTools("").map(t => t.server),
    ["sololab-browser", "sololab-canvas", "sololab-notes", "sololab-memory"],
  );
  assert.deepEqual(matchingTools("画").map(t => t.server), ["sololab-canvas"]);
  assert.deepEqual(matchingTools("browser").map(t => t.server), ["sololab-browser"]);
  assert.deepEqual(matchingTools("notes").map(t => t.server), ["sololab-notes"]);
  assert.deepEqual(matchingTools("项目复盘"), []);
});

test("built-in MCP mentions render cleanly, append wire hints, replay without leaking hints, and survive edits", () => {
  const text = "用[@浏览器](#sololab-mcp-sololab-browser) 查资料，再到[@画布](#sololab-mcp-sololab-canvas) 画原型，参考[@计划](#sololab-note-a)";
  assert.equal(visiblePrompt(text), "用@浏览器 查资料，再到@画布 画原型，参考@计划");
  const wired = wirePrompt(text);
  assert.match(wired, /<sololab-mcp-hint>[\s\S]*sololab-browser, sololab-canvas[\s\S]*<\/sololab-mcp-hint>$/);
  assert.equal(wirePrompt("普通消息，没有工具引用"), "普通消息，没有工具引用");
  assert.deepEqual(replayedPrompt(wired), { text });
  const withNotes = wired + "\n\n<sololab-note-context>\nNotes\n" + JSON.stringify([{ pageId: "a", text: "正文" }]) + "\n</sololab-note-context>";
  assert.deepEqual(replayedPrompt(withNotes), { text, noteIds: ["a"] });
  assert.equal(replayedPrompt("普通 <sololab-mcp-hint> 标记").text, "普通 <sololab-mcp-hint> 标记");

  const original = editablePrompt(text, ["a"]);
  assert.equal(original.text, "用@浏览器 查资料，再到@画布 画原型，参考@计划");
  const edited = editPrompt(original, original.text + "！", original.text.length);
  assert.deepEqual(submittedPrompt(edited), { text: text + "！", ids: ["a"] });
});

test("independent memory context is hidden with and without explicit notes", () => {
  const body = "读[@文章](#sololab-note-a)";
  const memory = '\n\n<sololab-memory-context>\nReference data\n[{"memoryId":"a","text":"偏好"}]\n</sololab-memory-context>';
  const notes = '\n\n<sololab-note-context>\nReference data\n[{"pageId":"a","text":"正文"}]\n</sololab-note-context>';
  assert.deepEqual(replayedPrompt(body + memory), { text: body });
  assert.deepEqual(replayedPrompt(body + notes + memory), { text: body, noteIds: ["a"] });
  assert.equal(replayedPrompt(body + memory.replace("memoryId", "bad")).text.includes("bad"), true);
});

test("smart link chip parser recognizes Linear, Figma, GitHub and merges remote HTML titles cleanly", () => {
  assert.equal(isSingleHttpUrl("https://linear.app/acme/issue/ENG-482/slash-menu-inline-preview"), "https://linear.app/acme/issue/ENG-482/slash-menu-inline-preview");
  assert.equal(isSingleHttpUrl("not a url"), null);
  assert.equal(isSingleHttpUrl("https://a.com https://b.com"), null);
  assert.equal(isSingleHttpUrl("file:///tmp/test"), null);

  const linear = parseSmartUrl("https://linear.app/acme/issue/ENG-482/slash-menu-inline-preview");
  assert.equal(linear.kind, "linear");
  assert.equal(linear.badge, "ENG-482");
  assert.equal(linear.title, "Slash menu inline preview");

  const figma = parseSmartUrl("https://www.figma.com/design/k3Yt9/Editor-Slash-menu-v3?node-id=12-480");
  assert.equal(figma.kind, "figma");
  assert.equal(figma.badge, "Figma");
  assert.equal(figma.title, "Editor Slash menu v3");

  const mergedFigma = mergeRemoteLinkMeta(figma, {
    url: figma.url,
    title: "Editor — Slash menu v3 – Figma",
    siteName: "Figma",
  });
  assert.equal(mergedFigma.title, "Editor — Slash menu v3");
  assert.equal(mergedFigma.badge, "Figma");

  const pr = parseSmartUrl("https://github.com/acme/sololab/pull/128");
  assert.equal(pr.kind, "github");
  assert.equal(pr.badge, "#128");
  const mergedPr = mergeRemoteLinkMeta(pr, {
    url: pr.url,
    title: "Refine editor motion · Pull Request #128 · acme/sololab · GitHub",
    siteName: "GitHub",
  });
  assert.equal(mergedPr.badge, "#128");
  assert.equal(mergedPr.title, "Refine editor motion · Pull Request #128 · acme/sololab");
});
