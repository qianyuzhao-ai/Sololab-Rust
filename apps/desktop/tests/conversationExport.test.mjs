import assert from "node:assert/strict";
import test from "node:test";
import { conversationExport } from "../src/stores/conversationExport.ts";

test("export retains ordered attachments, tool results and usage while omitting local previews", () => {
  const files = [
    { name: "file.txt", path: "/private/file.txt", content: { type: "text", text: "文档" } },
    { name: "pic.png", previewImageUrl: "blob:local", content: { type: "image", mimeType: "image/png", data: "YWJj" } },
  ];
  const snapshot = conversationExport({
    acpSessionId: "native", runningTurn: true,
    timeline: [
      { kind: "notice", id: "intro" },
      { kind: "user", id: "u", text: "阅读", preparedText: "阅读", files, contextUsage: { used: 11, size: 100 } },
      { kind: "tool", toolCall: { rawOutput: "result" } },
      { kind: "assistant", text: "处理中", streaming: true },
    ],
    terminals: { t: { turnId: "u", output: "out" } },
    fileChanges: [{ turnId: "u", unifiedDiff: "+text" }],
  });
  assert.equal(snapshot.beforeFirstTurn[0].id, "intro");
  const { input, entries } = snapshot.turns[0];
  assert.deepEqual(input.request.params.prompt, [{ type: "text", text: "阅读" }, ...files.map(file => file.content)]);
  assert.equal(input.contextUsage.used, 11);
  assert.equal(entries[0].toolCall.rawOutput, "result");
  assert.ok(snapshot.session.running && entries[1].streaming);
  assert.equal(snapshot.terminals.t.turnId, input.id);
  assert.equal(snapshot.fileChanges[0].turnId, input.id);
  assert.doesNotMatch(JSON.stringify(snapshot), /blob:local|private/);
});

test("local input and replay never fabricate ACP requests or parse user-authored tags", () => {
  const text = "用户原文\n\n<sololab-memory-context>\nexample\n[]\n</sololab-memory-context>";
  const { turns } = conversationExport({ timeline: [
    { kind: "user", text },
    { kind: "user", text, replayText: text },
  ] });
  assert.deepEqual(turns.map(turn => turn.input.source), ["local_draft", "history_replay"]);
  for (const { input } of turns) {
    assert.equal(input.request, undefined);
    assert.equal(input.contextSections, undefined);
  }
});
