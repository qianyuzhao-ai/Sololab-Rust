import { toolImages } from "../src/components/message/toolImages.ts";
import { commandState, findChange, groupResults, linkEditChanges } from "../src/components/message/results.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  completionLabel,
  executionSummary,
  parseAskQuestionTool,
  stepAction,
  stepTarget,
} from "../src/components/message/execution.ts";
import {
  groupTurns,
  splitTurn,
  timelineGroups,
} from "../src/components/message/turns.ts";
import { readAttachment } from "../src/components/prompt/attachments.ts";
import {
  estimateAttachmentBytes,
  formatFileAttachmentMeta,
  formatImageLightboxMeta,
  isCodeFilename,
} from "../src/components/attachmentMeta.ts";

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

test("stream results stay with their turn and a tool-bound terminal is not repeated", () => {
  const edit = tool("edit", "edit");
  edit.toolCall.fileChangeId = "v1";
  const run = tool("run", "execute");
  run.toolCall.terminalId = "tty";
  const turns = groupTurns([user("a"), edit, run, user("b"), tool("other", "execute")]);
  const first = { id: "v1", filePath: "src/lib.rs" };
  const last = { id: "v2", turnId: "b", filePath: "src/lib.rs" };
  const detached = { id: "v3", turnId: "missing", filePath: "other.rs" };
  const log = { terminalId: "standalone", turnId: "a" };
  const results = groupResults(turns, [detached, last, first], {
    tty: { terminalId: "tty", turnId: "a" },
    other: { terminalId: "other" },
    standalone: log,
  });
  assert.deepEqual(results.get("a"), { changes: [first], outputs: [log] });
  assert.deepEqual(results.get("b"), { changes: [last], outputs: [] });
  assert.deepEqual(results.get(undefined), { changes: [detached], outputs: [] });
  assert.deepEqual(groupResults([], [], { standalone: log }).get(undefined).outputs, [log]);
});

test("repeated edits keep their own snapshot regardless of event order", () => {
  const change = (id, turnId = "u") => ({ id, turnId, filePath: "src/lib.rs" });
  const old = tool("past", "edit");
  let entries = [user("previous"), old, user("u"), tool("a", "edit")];
  entries = linkEditChanges(entries, [change("first")], "u");
  const changes = [change("second"), change("first"), change("old", "previous")];
  entries = linkEditChanges(entries, changes, "u");
  entries = linkEditChanges([...entries, tool("b", "edit")], changes, "u");
  assert.equal(entries[3].toolCall.fileChangeId, "first");
  assert.equal(entries[4].toolCall.fileChangeId, "second");
  assert.equal(old.toolCall.fileChangeId, undefined);
  assert.equal(linkEditChanges(entries, changes, "u"), entries);
});

test("file jumps respect exact revisions, decoded paths, missing files and ambiguous names", () => {
  const newer = { filePath: "src/a file.ts", id: "new" };
  const older = { filePath: "src/a file.ts", id: "old" };
  const changes = [newer, older, { filePath: "test/a file.ts", id: "other" }];
  assert.equal(findChange(changes, "file:///sample/src/a%20file.ts#L5"), newer);
  assert.equal(findChange(changes, "./src/a file.ts:5:8", "old"), older);
  assert.equal(findChange(changes, "a file.ts"), undefined);
  assert.equal(findChange(changes, "missing.ts", "new"), undefined);
  assert.equal(findChange(changes, "%invalid"), undefined);
});

test("command rows distinguish waiting, running, stopping and process exit signals", () => {
  assert.deepEqual(commandState("pending"), { label: "等待执行", status: "pending" });
  assert.equal(commandState("in_progress").status, "running");
  assert.equal(commandState("cancelled").label, "已停止");
  assert.equal(commandState("running", null, true).label, "已停止");
  assert.equal(commandState("completed").label, "已执行");
  assert.equal(commandState("failed").status, "error");
  assert.equal(commandState("running", { exitCode: 0 }).label, "exit 0");
  assert.equal(commandState(null, { exitCode: 1 }).status, "error");
  for (const signal of ["SIG(15)", "WAIT_ERROR"]) {
    assert.deepEqual(commandState("running", { signal }), { label: signal, status: "error" });
  }
});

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

test("approvals stay visible and failed steps are counted in order", () => {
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
    ["activity", "entry", "activity"],
  );
  assert.equal(turn.groups[0].steps.length, 2);
  const steps = turn.groups[2].steps;
  assert.deepEqual(
    steps.map((step) => step.id),
    ["t", "u", "v"],
  );
  assert.match(executionSummary(steps), /共 3 步.*1 步失败/);
});

test("progress updates keep the chain key and never group across replies or questions", () => {
  const thought = {
    id: "a",
    kind: "thought",
    text: "分析项目",
    streaming: false,
  };
  const subagent = {
    id: "s",
    kind: "subagent",
    subagent: { status: "completed" },
  };
  const [turn] = groupTurns([
    thought,
    subagent,
    tool("t", "execute", "in_progress"),
    reply("r"),
    tool("f"),
    { kind: "question", id: "q" },
    tool("g"),
  ]);
  assert.deepEqual(
    turn.groups.map((g) => g.type),
    ["activity", "entry", "activity", "entry", "activity"],
  );
  const chain = turn.groups[0];
  assert.match(executionSummary(chain.steps), /共 3 步.*正在执行命令/);
  assert.match(executionSummary(chain.steps, true), /已停止/);
  const [finished] = groupTurns([thought, subagent, tool("t", "execute")]);
  assert.equal(chain.id, finished.groups[0].id);
  assert.match(executionSummary(finished.groups[0].steps), /已完成 3 步/);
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
  assert.equal(file.size, 8);
  await assert.rejects(
    readAttachment(new File([new Uint8Array([0, 2])], "binary")),
  );
});

test("attachment metadata formats code/doc labels, byte sizes and lightbox dimensions", () => {
  assert.equal(isCodeFilename("tokens.css"), true);
  assert.equal(isCodeFilename("notes.md"), false);
  assert.equal(formatFileAttachmentMeta("tokens.css", 14 * 1024), "CSS · 14 KB");
  assert.equal(formatFileAttachmentMeta("README"), "FILE");
  assert.equal(
    formatImageLightboxMeta({ width: 1440, height: 900 }, 420 * 1024),
    "1440 × 900 · 420 KB",
  );
  assert.equal(
    estimateAttachmentBytes({
      name: "demo.png",
      content: { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
    }),
    8,
  );
});

test("completion folds all progress messages and steps into one history in order", () => {
  const [turn] = groupTurns([
    user("u"),
    reply("plan"),
    tool("read"),
    reply("update"),
    tool("edit", "edit"),
    reply("result"),
  ]);
  assert.equal(splitTurn(turn, true).visible, turn.groups);
  const { visible, process } = splitTurn(turn);
  assert.deepEqual(
    visible.map((g) => g.entry.id),
    ["u", "result"],
  );
  assert.deepEqual(
    process.map((g) => (g.type === "activity" ? g.id : g.entry.id)),
    ["plan", "read", "update", "edit"],
  );
});

test("interrupted or incomplete replies keep progress visible", () => {
  for (const ending of [
    [],
    [{ ...reply("r"), stopped: true }],
    [{ ...reply("r"), streaming: true }],
    [reply("r"), { kind: "error", id: "e" }],
  ]) {
    const [turn] = groupTurns([user("u"), tool("t"), ...ending]);
    assert.equal(splitTurn(turn).process.length, 0);
  }
});

test("pending decisions and media remain accessible with the final result", () => {
  const [turn] = groupTurns([
    tool("t"),
    { kind: "approval", id: "a" },
    { kind: "question", id: "q", request: {} },
    { kind: "media", id: "m" },
    reply("r"),
  ]);
  assert.deepEqual(
    splitTurn(turn).visible.map((g) => g.entry.id),
    ["a", "q", "m", "r"],
  );
});

test("completion header measures wall time and omits missing or invalid timings", () => {
  const start = "2026-12-17T09:00:00Z";
  const time = Date.parse(start);
  assert.equal(
    completionLabel(start, time + 83000),
    "执行完成 · 耗时 1 分 23 秒",
  );
  assert.equal(
    completionLabel(start, time + 3600000),
    "执行完成 · 耗时 1 小时",
  );
  assert.equal(completionLabel(start, time + 501), "执行完成 · 耗时不到 1 秒");
  assert.equal(completionLabel("", time), "执行完成");
  assert.equal(completionLabel(start), "执行完成");
  assert.equal(completionLabel(start, time - 1), "执行完成");
});

test("image chunks keep the surrounding answer text visible in order", () => {
  const [turn] = groupTurns([
    reply("plan"),
    tool("run", "execute"),
    reply("caption"),
    { kind: "media", id: "image", items: [] },
    reply("summary"),
  ]);
  const { visible, process } = splitTurn(turn);
  assert.deepEqual(
    visible.map((group) => group.entry.id),
    ["caption", "image", "summary"],
  );
  assert.equal(process.length, 2);
});

test("image reads prefer actual tool output and recover paths in history", () => {
  const read = {
    kind: "read",
    status: "completed",
    locations: [],
    title: "View Image /project/a b/128x128.png",
  };
  assert.deepEqual(toolImages(read), ["/project/a b/128x128.png"]);
  assert.deepEqual(
    toolImages({ ...read, rawInput: { path: "images/头像.jpg" } }),
    ["images/头像.jpg"],
  );
  assert.deepEqual(
    toolImages({
      ...read,
      locations: [
        { path: "a.png" },
        { path: "a.png" },
        { path: "src/main.rs" },
      ],
    }),
    ["a.png"],
  );
  const imageUrls = ["data:image/png;base64,iVBORw0KGgo="];
  assert.deepEqual(toolImages({ ...read, imageUrls }), imageUrls);
  assert.deepEqual(toolImages({ ...read, status: "failed" }), []);
  assert.deepEqual(toolImages({ ...read, title: "Read README.md" }), []);
});

test("step rows identify files without displaying the path or the detailed output", () => {
  const read = tool("read");
  assert.equal(stepTarget(read), "lib.rs");
  read.toolCall.locations = [];
  read.toolCall.title = 'View Image "/tmp/图标 128.png"';
  assert.equal(stepTarget(read), "图标 128.png");
  assert.equal(stepTarget({ kind: "thought", text: "详细内容" }), "");
  assert.equal(
    stepTarget({ kind: "subagent", subagent: { role: "审查" } }),
    "审查",
  );
});

test("timeline collapses progress once and keeps live replies separate", () => {
  const [turn] = groupTurns([
    user("u"),
    tool("read"),
    reply("progress"),
    tool("edit"),
    reply("answer"),
    { ...reply("blank"), text: " " },
  ]);
  assert.deepEqual(
    timelineGroups(turn, true).map((g) => g.type),
    ["entry", "process", "entry", "process", "entry"],
  );
  const groups = timelineGroups(turn);
  assert.deepEqual(
    groups.map((g) => g.type),
    ["entry", "process", "entry"],
  );
  assert.deepEqual(
    groups[1].parts.map((g) => g.id ?? g.entry.id),
    ["read", "progress", "edit"],
  );
  assert.equal(groups[2].entry.id, "answer");
});

test("timeline preserves questions, approvals, notices and compaction in place", () => {
  const [turn] = groupTurns([
    user("u"),
    tool("a"),
    { kind: "question", id: "q", request: { selectedOptionId: "ok" } },
    { kind: "approval", id: "p" },
    tool("b"),
    { kind: "notice", id: "n" },
    { kind: "divider", id: "d" },
    tool("c"),
    reply("r"),
  ]);
  assert.deepEqual(
    timelineGroups(turn).map((g) => g.id ?? g.entry.id),
    ["u", "a", "q", "p", "b", "n", "d", "c", "r"],
  );
});

test("subagent updates appear in one card before the answer", () => {
  const agent = (status) => ({
    kind: "subagent",
    id: status,
    subagent: { subagentId: "a", status },
  });
  const [turn] = groupTurns([
    user("u"),
    agent("in_progress"),
    tool("t"),
    agent("completed"),
    reply("r"),
  ]);
  const groups = timelineGroups(turn);
  assert.deepEqual(
    groups.map((g) => g.type),
    ["entry", "process", "agents", "entry"],
  );
  assert.deepEqual(groups[2].agents, [
    { subagentId: "a", status: "completed" },
  ]);
  assert.deepEqual(
    groups[1].parts[0].steps.map((s) => s.id),
    ["t"],
  );
});

test("ask_question tool calls are parsed cleanly and deduplicated when linked to an elicitation", () => {
  const askTool = {
    id: "tool-ask",
    kind: "tool",
    toolCall: {
      toolCallId: "call_ask_1",
      kind: "other",
      title: "Run ask_question",
      status: "pending",
      locations: [],
      rawInput: {
        questions: [
          {
            is_multi_select: false,
            question: "这次调整的范围是？",
            options: [
              "(Recommended) 同步更新 Figma 和源码",
              "仅调整 Figma",
            ],
          },
          {
            is_multi_select: true,
            question: "选择语言",
            options: ["Rust", "TypeScript"],
          },
        ],
      },
    },
  };

  const parsed = parseAskQuestionTool(askTool.toolCall);
  assert.deepEqual(parsed, [
    {
      question: "这次调整的范围是？",
      multiSelect: false,
      options: [
        { label: "同步更新 Figma 和源码", recommended: true },
        { label: "仅调整 Figma", recommended: false },
      ],
    },
    {
      question: "选择语言",
      multiSelect: true,
      options: [
        { label: "Rust", recommended: false },
        { label: "TypeScript", recommended: false },
      ],
    },
  ]);
  assert.equal(stepAction(askTool), "向你提问");
  assert.equal(
    parseAskQuestionTool({
      title: "Read file",
      kind: "read",
      rawInput: { path: "a.ts" },
    }),
    null,
  );

  // Linked elicitation hides duplicate Run ask_question tool step in live turns
  const [liveTurn] = groupTurns([
    user("u"),
    askTool,
    {
      id: "question-e1",
      kind: "question",
      request: {
        elicitationId: "e1",
        sessionId: "s1",
        toolCallId: "call_ask_1",
        message: "The agent has 2 questions.",
        fields: [],
        createdAt: "2026-12-18T00:00:00Z",
      },
    },
  ]);
  assert.deepEqual(
    liveTurn.groups.map((g) => (g.type === "entry" ? g.entry.id : g.id)),
    ["u", "question-e1"],
  );

  // Standalone historical ask_question tool call remains visible
  const [historyTurn] = groupTurns([user("u"), askTool]);
  assert.deepEqual(
    historyTurn.groups.map((g) => (g.type === "entry" ? g.entry.id : g.id)),
    ["u", "tool-ask"],
  );
});
