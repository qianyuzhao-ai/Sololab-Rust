import { resolveLocalVideoLinkPath, resolveLocalImageLinkPath, toolImages } from "../src/components/message/toolImages.ts";
import { activityRuns, replacementInput, timelineAdapter } from "../src/components/message/adapters.ts";
import {
  extractLatestTurnPlan,
  parseAgySubagent,
  summarizePlanEntries,
} from "../src/components/message/agyStream.ts";
import { commandState, inlineChanges, findChange, groupResults, linkEditChanges } from "../src/components/message/results.ts";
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
import {
  formatPastedImageName,
  mergePromptAttachments,
  readAttachment,
} from "../src/components/prompt/attachments.ts";
import {
  estimateAttachmentBytes,
  formatFileAttachmentMeta,
  formatImageLightboxMeta,
  isCodeFilename,
} from "../src/components/attachmentMeta.ts";
import {
  clampPan,
  computeFitScale,
  computeMinScale,
  doubleClickZoomTarget,
  stepLightboxZoom,
  zoomAroundPoint,
} from "../src/components/lightboxMath.ts";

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

test("oversized files and images fall back to path references while keeping attachment display metadata", async () => {
  const bigCsv = new File([new Uint8Array(600 * 1024)], "sales.csv", {
    type: "text/csv",
  });
  await assert.rejects(readAttachment(bigCsv), /512 KB/);

  const csvAttachment = await readAttachment(bigCsv, {
    resolveOversizedPath: async ({ isImage }) => {
      assert.equal(isImage, false);
      return "/Users/demo/Downloads/sales.csv";
    },
  });
  assert.equal(csvAttachment.name, "sales.csv");
  assert.equal(csvAttachment.size, 600 * 1024);
  assert.equal(csvAttachment.path, "/Users/demo/Downloads/sales.csv");
  assert.equal(csvAttachment.previewImageUrl, undefined);
  assert.equal(csvAttachment.content.type, "text");
  assert.match(
    csvAttachment.content.text,
    /\/Users\/demo\/Downloads\/sales\.csv/,
  );

  const bigPng = new File([new Uint8Array(5 * 1024 * 1024)], "hero.png", {
    type: "image/png",
  });
  await assert.rejects(readAttachment(bigPng), /4 MB/);

  const imgAttachment = await readAttachment(bigPng, {
    resolveOversizedPath: async ({ isImage }) => {
      assert.equal(isImage, true);
      return "/Users/demo/Desktop/hero.png";
    },
    createImagePreviewUrl: () => "blob:mock-hero-preview",
  });
  assert.equal(imgAttachment.name, "hero.png");
  assert.equal(imgAttachment.size, 5 * 1024 * 1024);
  assert.equal(imgAttachment.path, "/Users/demo/Desktop/hero.png");
  assert.equal(imgAttachment.previewImageUrl, "blob:mock-hero-preview");
  assert.equal(imgAttachment.content.type, "text");
  assert.match(imgAttachment.content.text, /\/Users\/demo\/Desktop\/hero\.png/);
});

test("pasted screenshots get HH-MM-SS names and never collide even within the same second", () => {
  const t1 = new Date(2026, 11, 20, 6, 51, 21);
  const t2 = new Date(2026, 11, 20, 6, 51, 25);
  assert.equal(formatPastedImageName("png", t1), "截图-06-51-21.png");

  const shot1 = {
    name: "image.png",
    size: 1200,
    content: { type: "image", mimeType: "image/png", data: "AAAA" },
  };
  const shot2 = {
    name: "image.png",
    size: 2400,
    content: { type: "image", mimeType: "image/png", data: "BBBB" },
  };
  const shot3 = {
    name: "image.png",
    size: 3600,
    content: { type: "image", mimeType: "image/png", data: "CCCC" },
  };
  const webpShot = {
    name: "",
    size: 800,
    content: { type: "image", mimeType: "image/webp", data: "DDDD" },
  };

  const r1 = mergePromptAttachments([], [shot1], {
    maxAttachments: 8,
    source: "paste",
    now: t1,
  });
  assert.deepEqual(r1.issues, []);
  assert.deepEqual(r1.files.map((f) => f.name), ["截图-06-51-21.png"]);

  const r2 = mergePromptAttachments(r1.files, [shot2], {
    maxAttachments: 8,
    source: "paste",
    now: t2,
  });
  assert.deepEqual(r2.issues, []);
  assert.deepEqual(r2.files.map((f) => f.name), [
    "截图-06-51-21.png",
    "截图-06-51-25.png",
  ]);

  const r3 = mergePromptAttachments(r2.files, [shot3, webpShot], {
    maxAttachments: 8,
    source: "paste",
    now: t2,
  });
  assert.deepEqual(r3.issues, []);
  assert.deepEqual(r3.files.map((f) => f.name), [
    "截图-06-51-21.png",
    "截图-06-51-25.png",
    "截图-06-51-25-2.png",
    "截图-06-51-25.webp",
  ]);
});

test("non-paste attachments deduplicate identical files while disambiguating distinct same-name files", () => {
  const fileA = {
    name: "index.ts",
    path: "/repo/a/index.ts",
    content: { type: "text", text: "附件 index.ts\nexport const a = 1;" },
  };
  const fileB = {
    name: "index.ts",
    path: "/repo/b/index.ts",
    content: { type: "text", text: "附件 index.ts\nexport const b = 2;" },
  };
  const merged = mergePromptAttachments([fileA], [fileA, fileB], {
    maxAttachments: 8,
    source: "picker",
  });
  assert.deepEqual(merged.issues, ["已添加附件 index.ts"]);
  assert.deepEqual(merged.files.map((f) => f.name), ["index.ts", "index-2.ts"]);
  assert.match(merged.files[1].content.text, /^附件 index-2\.ts\nexport const b = 2;/);
});

test("attachment metadata formats code/doc labels, byte sizes and lightbox dimensions", () => {
  assert.equal(isCodeFilename("tokens.css"), true);
  assert.equal(isCodeFilename("notes.md"), false);
  assert.equal(formatFileAttachmentMeta("tokens.css", 14 * 1024), "CSS · 14 KB");
  assert.equal(
    formatFileAttachmentMeta("archive.zip", 1.5 * 1024 * 1024 * 1024),
    "ZIP · 1.5 GB",
  );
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

test("lightbox math fits wide/large images without upscaling icons and clamps pan cleanly", () => {
  // 976x408 wide screenshot in a 900x600 stage fits completely without clipping
  const wideFit = computeFitScale({ width: 976, height: 408 }, { width: 900, height: 600 });
  assert.ok(wideFit > 0.92 && wideFit < 0.93);
  assert.ok(976 * wideFit <= 900.01);
  assert.ok(408 * wideFit <= 600.01);

  // Small 64x64 icon never upscales past 1:1 on open
  assert.equal(computeFitScale({ width: 64, height: 64 }, { width: 900, height: 600 }), 1);

  // Large 2200x1320 Retina image scales down cleanly; stepping up visits natural stops
  const largeFit = computeFitScale({ width: 2200, height: 1320 }, { width: 1000, height: 600 });
  assert.ok(Math.abs(largeFit - 1000 / 2200) < 0.001);
  assert.equal(stepLightboxZoom(largeFit, 1, largeFit), 0.5);
  assert.equal(stepLightboxZoom(0.5, -1, largeFit), largeFit);
  assert.equal(doubleClickZoomTarget(largeFit), 1);
  assert.equal(doubleClickZoomTarget(1), 2);

  // Ultra-high-res image lowers minScale below 0.25 so fitScale stays reachable
  assert.equal(computeMinScale(0.12), 0.12);
  assert.equal(computeMinScale(0.9), 0.25);

  // Pan bounds stay at 0 when image fits, and clamp to half the overflow when zoomed
  assert.deepEqual(
    clampPan({ x: 120, y: -80 }, { width: 976, height: 408 }, wideFit, { width: 900, height: 600 }),
    { x: 0, y: 0 },
  );
  assert.deepEqual(
    clampPan({ x: 999, y: -999 }, { width: 1000, height: 500 }, 2, { width: 800, height: 600 }),
    { x: 600, y: -200 },
  );

  // Cursor-anchored zoom shifts pan toward the clicked corner within valid bounds
  const anchored = zoomAroundPoint(
    { x: 0, y: 0 },
    1,
    2,
    { x: 200, y: 0 },
    { width: 1000, height: 500 },
    { width: 800, height: 600 },
  );
  assert.deepEqual(anchored, { x: -200, y: 0 });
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

  // A linked MCP form is only one interaction during the tool call.
  const mcp = { ...askTool, toolCall: { ...askTool.toolCall, isMcp: true,
    status: "completed", textOutput: "green" } };
  const [mcpTurn] = groupTurns([user("u"), mcp, {
    id: "form", kind: "question", request: { toolCallId: mcp.toolCall.toolCallId, fields: [] },
  }]);
  assert.equal(mcpTurn.groups[1].steps[0].toolCall.textOutput, "green");
  assert.equal(mcpTurn.groups[2].entry.id, "form");

  // Standalone historical ask_question tool call remains visible
  const [historyTurn] = groupTurns([user("u"), askTool]);
  assert.deepEqual(
    historyTurn.groups.map((g) => (g.type === "entry" ? g.entry.id : g.id)),
    ["u", "tool-ask"],
  );
});

test("provider adapters separate commands, MCP calls, review and local discovery", () => {
  const codex = timelineAdapter("codex");
  const agy = timelineAdapter("agy");
  const exec = tool("call", "execute").toolCall;
  const edit = tool("e", "edit").toolCall;
  assert.equal(codex.toolTitle({ ...edit, title: "Editing files" }), "已修改 lib.rs");
  assert.equal(agy.toolTitle({ ...edit, title: "File lib.rs" }), "已修改 lib.rs");
  assert.equal(codex.classify(exec), "command");
  assert.equal(codex.classify({ ...exec, isMcp: true }), "mcp");
  assert.equal(codex.classify(tool("guardian_assessment:1", "think").toolCall), "review");
  assert.equal(agy.classify(exec), "tool");
  assert.equal(agy.classify({ ...exec, rawInput: { CommandLine: "pwd" } }), "command");
  assert.equal(agy.review(exec), undefined);
  assert.equal(agy.review({ ...exec, autoReview: { approved: false } }), "未自动放行");
  const web = tool("web", "search");
  web.toolCall.title = "Web search: example";
  const steps = [tool("a"), tool("b", "search"), web, tool("c", "read", "failed"), tool("d")];
  assert.deepEqual(activityRuns(steps, codex).map(run => run.map(s => s.id)),
    [["a", "b"], ["web"], ["c"], ["d"]]);
});

test("progress never hides a trailing tool and partial answers survive folding", () => {
  const codex = timelineAdapter("codex");
  const agy = timelineAdapter("agy");
  const [unfinished] = groupTurns([user("u"), reply("checking"), tool("r")]);
  assert.equal(splitTurn(unfinished).process.length, 0);
  const [turn] = groupTurns([user("u"), { ...reply("p"), phase: "partial_answer" },
    tool("r"), reply("update"), tool("edit"), reply("answer")]);
  const visible = (adapter) => splitTurn(turn, false, adapter.preserve).visible.map(g => g.entry.id);
  assert.deepEqual(visible(codex), ["u", "p", "answer"]);
  assert.deepEqual(visible(agy), ["u", "p", "update", "answer"]);
});

test("only a visible completed edit can own an inline diff", () => {
  const edit = tool("e", "edit");
  edit.toolCall.fileChangeId = "diff";
  const changes = [{ id: "diff" }];
  const [turn] = groupTurns([user("u"), edit, reply("answer")]);
  assert.equal(inlineChanges(timelineGroups(turn, true), changes).size, 1);
  assert.equal(inlineChanges(timelineGroups(turn), changes).size, 0);
  edit.toolCall.status = "pending";
  assert.equal(inlineChanges(timelineGroups(turn, true), changes).size, 0);
});

test("agy step progress folds after completion but structured answers remain visible", () => {
  const agy = timelineAdapter("agy");
  const progress = { ...reply("p"), messageId: "step-5", text: "已读取代码，接下来运行测试。" };
  const delivery = { ...reply("d"), messageId: "step-8", text: "改动见 [说明](file:///list.mjs)" };
  const [turn] = groupTurns([user("u"), progress, tool("r"), delivery, tool("e"), reply("end")]);
  assert.deepEqual(splitTurn(turn, false, agy.preserve).visible.map(g => g.entry.id), ["u", "d", "end"]);
  assert.equal(agy.preserve({ ...progress, messageId: undefined }), true);
  const input = { Path: "list.mjs", Target: "before", Replacement: "after" };
  assert.deepEqual(replacementInput(input), { path: "list.mjs", before: "before", after: "after" });
  assert.equal(replacementInput({ ...input, extra: true }), undefined);
});

test("provider subagent actions preserve start, wait and completion order", () => {
  const codex = timelineAdapter("codex");
  const agy = timelineAdapter("agy");
  const agent = {
    ...tool("a", "other").toolCall,
    rawInput: { activityKind: "started", agentThreadId: "a", agentPath: "/root/reader" },
  };
  assert.equal(codex.classify(agent), "subagent");
  assert.equal(codex.toolTitle(agent), "启动子代理 reader");
  assert.equal(agy.classify(agent), "tool");
  assert.equal(codex.toolTitle({ ...agent, title: "wait",
    rawInput: { senderThreadId: "s", receiverThreadIds: [] } }), "等待子代理");
  agent.rawInput.activityKind = "completed";
  assert.equal(codex.toolTitle(agent), "子代理已完成 reader");
  const invoke = { ...agent, toolName: "invoke_subagent", rawInput: { Role: "分析" } };
  assert.equal(agy.classify(invoke), "subagent");
  assert.equal(agy.toolTitle(invoke), "子代理 分析");
  assert.equal(agy.toolTitle({ ...agent, isMcp: true,
    rawInput: { ServerName: "flowprobe", ToolName: "probe_status" } }), "flowprobe: probe_status");
  assert.equal(codex.review({ ...agent, autoReview: { approved: false } }), "已拒绝");
});

test("only hide an exact Codex question echo next to its form", () => {
  const echo = { ...reply("f"), messageId: "call_1", text: "选择？\n- 猫\n- 狗" };
  const form = { id: "q", kind: "question", request: {
    message: "选择？", fields: [{ label: "选择？", options: [
      { id: "猫", label: "猫" }, { id: "狗", label: "狗" },
      { id: "None of the above", label: "None of the above" },
    ] }],
  } };
  const groups = (entries, provider = "codex") =>
    groupTurns([user("u"), ...entries], undefined, provider)[0].groups.map(g => g.entry.id);
  assert.deepEqual(groups([echo, form]), ["u", "q"]);
  assert.deepEqual(groups([echo]), ["u", "f"]);
  assert.deepEqual(groups([echo, form], "agy"), ["u", "f", "q"]);
  assert.deepEqual(groups([{ ...echo, text: echo.text + "\n附加说明" }, form]), ["u", "f", "q"]);
});

test("video links decode local paths and leave external URLs alone", () => {
  assert.equal(resolveLocalVideoLinkPath("/Desktop/%E5%88%98%20X.mp4"), "/Desktop/刘 X.mp4");
  assert.equal(resolveLocalVideoLinkPath("streamdown://file//tmp/a.MOV#t=1"), "/tmp/a.MOV");
  assert.equal(resolveLocalVideoLinkPath("./demo.m4v"), "./demo.m4v");
  for (const url of ["https://example.com/a.mp4", "//cdn/a.mp4", "file://remote/a.mov", "%zz.mp4", "/a.mp4.txt"]) {
    assert.equal(resolveLocalVideoLinkPath(url), undefined);
  }
});

test("resolveLocalImageLinkPath recognizes local image links and ignores web or non-image URLs", () => {
  assert.equal(resolveLocalImageLinkPath("/tmp/plan7763.png"), "/tmp/plan7763.png");
  assert.equal(resolveLocalImageLinkPath("file:///tmp/plan7763.png"), "/tmp/plan7763.png");
  assert.equal(resolveLocalImageLinkPath("streamdown://file//tmp/plan7763.png"), "/tmp/plan7763.png");
  assert.equal(
    resolveLocalImageLinkPath("file://localhost/tmp/%E9%A2%84%E8%A7%88.WEBP?v=1"),
    "/tmp/预览.WEBP",
  );
  assert.equal(resolveLocalImageLinkPath("./screenshots/after.jpg"), "./screenshots/after.jpg");
  assert.equal(resolveLocalImageLinkPath("https://example.com/plan7763.png"), undefined);
  assert.equal(resolveLocalImageLinkPath("//cdn.example.com/plan7763.png"), undefined);
  assert.equal(resolveLocalImageLinkPath("/tmp/report.md"), undefined);
  assert.equal(resolveLocalImageLinkPath("streamdown://file//project/src/App.tsx#L10"), undefined);
  assert.equal(resolveLocalImageLinkPath("#sololab-note-1.png"), undefined);
});

test("agy groups consecutive invoke_subagent calls into parallel waves while preserving order", () => {
  const agy = timelineAdapter("agy");
  const codex = timelineAdapter("codex");
  const subagentStep = (id, status, role) => ({
    id,
    kind: "tool",
    toolCall: {
      toolCallId: id,
      toolName: "invoke_subagent",
      title: `子代理 ${role}`,
      kind: "other",
      status,
      locations: [],
      rawInput: { TypeName: "image-generator", Role: role, Prompt: `Generate ${role}` },
    },
  });
  const thought = { id: "th1", kind: "thought", text: "中间总结", streaming: false };
  const steps = [
    subagentStep("s1", "completed", "Harbor Photo"),
    subagentStep("s2", "in_progress", "Cat Photo"),
    subagentStep("s3", "failed", "Night Street"),
    thought,
    subagentStep("s4", "pending", "Bistro Photo"),
  ];

  assert.deepEqual(
    activityRuns(steps, agy).map((run) => run.map((s) => s.id)),
    [["s1", "s2", "s3"], ["th1"], ["s4"]],
  );
  assert.deepEqual(
    activityRuns(steps, codex).map((run) => run.map((s) => s.id)),
    [["s1"], ["s2"], ["s3"], ["th1"], ["s4"]],
  );
});

test("parseAgySubagent extracts structured metadata and stopped state", () => {
  const parsed = parseAgySubagent("s1", {
    toolCallId: "s1",
    toolName: "invoke_subagent",
    title: "子代理 Harbor Photo",
    kind: "other",
    status: "in_progress",
    durationMs: 8400,
    textOutput: "正在渲染…",
    locations: [{ path: "public/harbor.webp" }, { path: "public/harbor.webp" }],
    rawInput: {
      TypeName: "image-generator",
      Role: "Harbor Photo Generator",
      Model: "inherit",
      Workspace: "branch",
      Prompt: "Generate harbor dusk photo",
    },
  });
  assert.equal(parsed.role, "Harbor Photo Generator");
  assert.equal(parsed.typeLabel, "图像生成");
  assert.equal(parsed.typeBadgeVariant, "purple");
  assert.equal(parsed.model, undefined);
  assert.equal(parsed.workspace, "branch");
  assert.equal(parsed.status, "running");
  assert.equal(parsed.locations.length, 1);

  const stopped = parseAgySubagent("s2", {
    toolCallId: "s2",
    toolName: "invoke_subagent",
    title: "子代理",
    kind: "other",
    status: "pending",
    locations: [],
    rawInput: { TypeName: "research", Model: "flash" },
  }, true);
  assert.equal(stopped.role, "research");
  assert.equal(stopped.typeLabel, "调研");
  assert.equal(stopped.typeBadgeVariant, "blue");
  assert.equal(stopped.model, "flash");
  assert.equal(stopped.status, "cancelled");
});

test("extractLatestTurnPlan only reads the latest turn plan and summarizePlanEntries counts statuses", () => {
  const oldPlan = { id: "p1", kind: "plan", entries: [{ content: "Old", status: "done" }] };
  const newPlan = {
    id: "p2",
    kind: "plan",
    entries: [
      { content: "Step 1", status: "completed" },
      { content: "Step 2", status: "in_progress" },
      { content: "Step 3", status: "failed" },
      { content: "Step 4", status: "skipped" },
      { content: "Step 5", status: "pending" },
    ],
  };

  assert.equal(extractLatestTurnPlan([user("u1"), oldPlan, user("u2")]), null);
  assert.deepEqual(
    extractLatestTurnPlan([user("u1"), oldPlan, user("u2"), newPlan]),
    { id: "p2", entries: newPlan.entries },
  );

  const summary = summarizePlanEntries(newPlan.entries);
  assert.equal(summary.total, 5);
  assert.equal(summary.done, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.active?.content, "Step 2");
  assert.equal(summary.allDone, false);

  const finished = summarizePlanEntries([
    { content: "A", status: "done" },
    { content: "B", status: "skipped" },
  ]);
  assert.equal(finished.allDone, true);
});
