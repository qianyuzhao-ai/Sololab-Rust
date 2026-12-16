import assert from "node:assert/strict";
import test from "node:test";
import { groupTurns } from "../src/components/message/turns.ts";
import { readAttachment } from "../src/components/prompt/attachments.ts";

const user = (id) => ({ id, kind: "user", text: "同一问题" });
const reply = (id) => ({ id, kind: "assistant", text: "正文" });
function tool(id, kind = "read", status = "completed") {
  return {
    id,
    kind: "tool",
    toolCall: {
      toolCallId: id,
      kind,
      status,
      locations: [{ path: "src/lib.rs" }],
    },
  };
}

test("each user message starts a distinct turn with one final answer", () => {
  const turns = groupTurns([
    user("u"),
    reply("a"),
    tool("t"),
    reply("b"),
    user("u2"),
    reply("c"),
  ]);
  assert.deepEqual(
    turns.map((t) => [t.id, t.answer]),
    [
      ["u", "b"],
      ["u2", "c"],
    ],
  );
});

test("approvals and unsuccessful tools break adjacent groups", () => {
  const [turn] = groupTurns([
    tool("r"),
    tool("s", "search"),
    { id: "p", kind: "approval" },
    tool("t"),
    tool("u", "read", "failed"),
    tool("v", "edit"),
  ]);
  assert.deepEqual(
    turn.groups.map((g) => g.type),
    ["reads", "entry", "reads", "entry", "edits"],
  );
  assert.equal(turn.groups[0].tools.length, 2);
});

test("a failed turn does not mark the following turn as failed", () => {
  const turns = groupTurns([user("a"), { kind: "error", id: "e" }, user("b")]);
  assert.deepEqual(
    turns.map((t) => t.failed),
    [true, false],
  );
});

test("text attachments retain source formatting and reject binary input", async () => {
  const file = await readAttachment(new File(["  hello\n"], "test.txt"));
  assert.equal(file.content.text, "附件 test.txt\n  hello\n");
  await assert.rejects(
    readAttachment(new File([new Uint8Array([0, 2])], "binary")),
  );
});
