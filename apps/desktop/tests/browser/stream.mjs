import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

// Exercise the real desktop controller and stream. Only the host is simulated.
const host = `
  tauriBridge.sendPrompt = async () => {};
  tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
    if (!preview) window.liveSession = sessionId;
    return { summary: { provider, sessionId, acpSessionId, cwd, readOnly: window.readOnly }, history: [] };
  };
  tauriBridge.subscribeEvents = async (listener) => {
    window.emit = (event) => listener({ sessionId: window.liveSession, ...event });
    return () => {};
  };
  tauriBridge.resolveElicitation = async (id, response) => {
    window.formReply = response;
    window.emit({ type: "elicitation_resolved", elicitationId: id, response });
    return true;
  };
  window.decisions = [];
  tauriBridge.resolvePermission = async (approvalId, optionId) => {
    window.decisions.push([approvalId, optionId]);
    return new Promise((resolve, reject) => {
      window.finish = (ok) => ok ? resolve(true) : reject(new Error("暂时无法提交"));
    });
  };
  tauriBridge.rollbackFileChange = async (sessionId, id) => {
    window.rollback = [sessionId, id];
    return new Promise((resolve, reject) => {
      window.finish = (ok) => ok ? resolve() : reject(new Error("文件已有其他改动"));
    });
  };
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async () => { throw new Error("denied"); } }
  });
`;

const path = "/sample/src/lib.rs";
const change = (id, source) => ({
  type: "file_diff_recorded",
  change: {
    id, sessionId: "codex:test", filePath: path, additions: 1, deletions: 1, source,
    unifiedDiff: `@@ -1 +1 @@\n-old\n+${id}\n`,
  },
});
const user = (text) => ({ type: "user_message_delta", messageId: text, text });
const command = (terminalId, command, exitStatus) => ({
  type: "terminal_output_updated", terminalId, command, output: "output of " + command, exitStatus,
});
const send = (page, ...events) => page.evaluate((events) => events.forEach(window.emit), events);

export function streamTests({ open, workspace, checkAccessibility, focused }) {
  async function chat(t, { readOnly = false, provider = "codex" } = {}) {
    const page = await open(t, "/", async (page) => {
      await page.addInitScript((value) => { window.readOnly = value; }, readOnly);
      await workspace(page, host, provider);
    });
    await page.getByRole("button", { name: "示例会话", exact: true }).click();
    await page.waitForFunction(() => window.liveSession);
    return page;
  }

  test("conversation JSON reads unopened history without changing the active session", async t => {
    const page = await open(t, "/", page => workspace(page, host + `
      tauriBridge.listSessions = async () => Array.from({ length: 6 }, (_, i) => ({
        sessionId: String(i), cwd: "/elsewhere", title: "会话 " + i,
        updatedAt: "2026-01-0" + (6 - i) + "T00:00:00Z",
      }));
      tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
        if (!preview) window.liveSession = acpSessionId;
        return { summary: { provider, sessionId, acpSessionId, cwd }, history: [
          { sessionId, type: "user_message_delta", text: "内容 " + acpSessionId },
        ] };
      };
    `));
    const row = i => page.getByRole("button", { name: "会话 " + i, exact: true });
    await row(0).click();
    await page.waitForFunction(() => window.liveSession === "0");
    await row(5).press("Shift+F10");
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "导出为 JSON…" }).click();
    const file = await download;
    const data = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.equal(data.turns[0].input.replayText, "内容 5");
    assert.equal(data.session.acpSessionId, "5");
    assert.equal(await row(0).getAttribute("aria-current"), "page");
    assert.equal(await page.evaluate(() => window.liveSession), "0");
  });

  test("conversation JSON preserves replay context and live ACP input in turn order", async t => {
    const page = await open(t, "/", page => workspace(page, host + String.raw`
      tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
        if (!preview) window.liveSession = sessionId;
        return { summary: { provider, sessionId, acpSessionId, cwd }, history: [
          { sessionId, type: "user_message_delta", text: "旧消息" + "\n\n" +
            ["<sololab-memory-context>", "memory", '[{"memoryId":"m","text":"历史记忆"}]', "</sololab-memory-context>"].join("\n") },
          { sessionId, type: "message_delta", text: "第一轮回复" },
        ] };
      };
      tauriBridge.sendPrompt = async (_, text, files, notes, prepared) => {
        prepared(text + "\n\n" +
          ["<sololab-note-context>", "notes", '[{"pageId":"p","text":"发送时的笔记"}]', "</sololab-note-context>"].join("\n"));
        window.emit({ type: "message_delta", text: "第二轮回复" });
        window.emit({ type: "turn_completed", stopReason: "end_turn", turnTokens: { inputTokens: 42 } });
      };
    `));
    const row = page.getByRole("button", { name: "示例会话", exact: true });
    await row.click();
    await page.waitForFunction(() => window.liveSession);
    const input = page.getByRole("textbox", { name: "输入消息" });
    await input.click();
    await page.keyboard.insertText("新消息");
    await page.keyboard.press("Enter");
    await page.getByText("第二轮回复", { exact: true }).first().waitFor();
    await row.click({ button: "right" });
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "导出为 JSON…" }).click();
    const file = await download;
    assert.match(file.suggestedFilename(), /[.]json$/);
    const data = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.equal(data.turns.length, 2);
    const [first, second] = data.turns;
    assert.equal(first.input.source, "history_replay");
    assert.equal(first.input.text, "旧消息");
    assert.equal(first.input.contextSections[0].items[0].text, "历史记忆");
    assert.equal(first.entries[0].text, "第一轮回复");
    assert.equal(second.input.request.params.sessionId, "test");
    assert.match(second.input.request.params.prompt[0].text, /发送时的笔记/);
    assert.equal(second.input.contextSections[0].items[0].pageId, "p");
    assert.equal(second.input.turnTokens.inputTokens, 42);
    assert.equal(second.entries[0].text, "第二轮回复");
  });

  test("background replies stay unread across pinning until opened", async (t) => {
    const page = await chat(t);
    const row = page.locator('#workspace-sidebar [data-variant="session"]');
    const dot = row.getByTitle("回复已完成，未读");
    const editor = page.getByRole("textbox", { name: "输入消息" });
    const start = async () => {
      await editor.fill("检查未读状态");
      await editor.press("Enter");
      await row.getByTitle("执行中", { exact: true }).waitFor({ state: "attached" });
    };
    const finish = (stopReason) => send(page, { type: "message_delta", text: "检查完毕" },
      { type: "turn_completed", stopReason });
    const leave = () => page.getByRole("button", { name: "新聊天", exact: true }).click();
    await start();
    await leave();
    await finish("end_turn");
    await dot.waitFor();
    await row.hover();
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await dot.waitFor();
      const color = await dot.evaluate((el) => getComputedStyle(el).backgroundColor);
      const [red, green, blue] = color.match(/\d+/g).map(Number);
      assert.ok(green > red && green > blue, color);
    }
    await row.press("Shift+F10");
    await page.getByRole("menuitem", { name: "置顶", exact: true }).click();
    await dot.waitFor();
    assert.equal(await row.getAttribute("aria-description"), "回复已完成，未读");
    await row.click();
    await dot.waitFor({ state: "detached" });
    await start();
    await finish("end_turn");
    await row.getByTitle("执行中", { exact: true }).waitFor({ state: "detached" });
    await leave();
    assert.equal(await dot.count(), 0);
    await row.click();
    await start();
    await leave();
    await finish("cancelled");
    await row.getByTitle("执行中", { exact: true }).waitFor({ state: "detached" });
    assert.equal(await dot.count(), 0);
  });

  test("an active chat only reads a completed reply when the window regains focus", async (t) => {
    const page = await chat(t);
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.fill("检查窗口焦点");
    await editor.press("Enter");
    await page.getByText("正在处理", { exact: true }).waitFor();
    await page.evaluate(() => {
      document.hasFocus = () => false;
      window.dispatchEvent(new Event("blur"));
    });
    await send(page, { type: "message_delta", text: "完成" }, { type: "turn_completed", stopReason: "end_turn" });
    const dot = page.getByTitle("回复已完成，未读");
    await dot.waitFor();
    await page.evaluate(() => {
      delete document.hasFocus;
      window.dispatchEvent(new Event("focus"));
    });
    await dot.waitFor({ state: "detached" });
  });

  test("dictation uses the current editable focus and reports when clipboard fallback is needed", async (t) => {
    const page = await chat(t);
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.focus();
    const insert = () => page.evaluate(async () => {
      const { insertTranscript } = await import("/src/bridge/voiceInsertion.ts");
      return insertTranscript("听写结果");
    });
    assert.equal(await insert(), true);
    assert.equal(await editor.textContent(), "听写结果");
    await page.evaluate(() => {
      const form = document.createElement("div");
      form.innerHTML = '<input type="password"><textarea readonly></textarea><input type="text" value="前中后">';
      document.body.append(form);
      form.firstChild.focus();
    });
    assert.equal(await insert(), false);
    await page.evaluate(() => document.activeElement.nextSibling.focus());
    assert.equal(await insert(), false);
    await page.evaluate(() => {
      const input = document.activeElement.nextSibling;
      input.focus();
      input.setSelectionRange(1, 2);
    });
    assert.equal(await insert(), true);
    assert.equal(await page.evaluate(() => document.activeElement.value), "前听写结果后");
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await insert(), false);
    assert.equal(await editor.textContent(), "听写结果");
  });

  test("inline Mermaid follows the pointer and reserves ordinary wheel input for the conversation", async (t) => {
    const page = await chat(t);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await send(page, user("画图"), { type: "message_delta", text: "正文\n\n".repeat(40) + "```mermaid\ngraph TD\n A --> B\n```" },
      { type: "turn_completed", stopReason: "end_turn" });
    const diagram = page.locator('[data-streamdown="mermaid"] [role="application"]');
    await diagram.hover();
    assert.equal(await diagram.evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    const viewport = page.locator(".sl-conversation-scroll");
    const before = await viewport.evaluate(el => el.scrollTop);
    const transform = await diagram.evaluate(el => el.style.transform);
    await page.mouse.wheel(0, -60);
    await page.waitForFunction(top => document.querySelector(".sl-conversation-scroll").scrollTop < top, before);
    assert.equal(await diagram.evaluate(el => el.style.transform), transform);

    await diagram.dispatchEvent("wheel", { ctrlKey: true, deltaY: -10, cancelable: true, bubbles: true });
    await page.waitForFunction(initial =>
      document.querySelector('[data-streamdown="mermaid"] [role="application"]').style.transform !== initial, transform);

    const { x, y, width, height } = await diagram.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 40, y + height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(el => new DOMMatrix(getComputedStyle(el).transform).m41 === 40,
      await diagram.elementHandle());
  });

  test("streaming reflow keeps the reply in view until the reader scrolls up", async (t) => {
    const page = await chat(t);
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "dark" });
    await send(page, user("历史消息"), { type: "message_delta", text: "历史正文\n\n".repeat(40) },
      { type: "turn_completed", stopReason: "end_turn" });
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.fill("继续检查");
    await editor.press("Enter");
    await page.getByText("正在处理", { exact: true }).waitFor();
    await send(page, { type: "message_delta", text: "检查进度" });
    const reply = page.getByText("检查进度", { exact: true });
    await reply.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector(".sl-conversation-scroll");
      return el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 2;
    });
    const drift = await reply.evaluate(async (node) => {
      const frame = () => new Promise(requestAnimationFrame);
      const top = node.getBoundingClientRect().top;
      // Simulate a late layout change above the viewport during a tool update.
      await frame();
      document.querySelector("[data-turn-id]").style.paddingTop = "120px";
      window.emit({ type: "tool_call_updated", toolCall: {
        toolCallId: "lookup", title: "检查文件", kind: "execute", status: "in_progress", locations: [],
      } });
      let max = 0;
      for (let i = 0; i < 8; i++) {
        await frame();
        max = Math.max(max, node.getBoundingClientRect().top - top);
      }
      return max;
    });
    assert.ok(drift <= 2, `reply jumped down by ${drift}px`);
    const viewport = page.locator(".sl-conversation-scroll");
    await viewport.evaluate((el) => {
      el.dispatchEvent(new WheelEvent("wheel", { deltaY: -500, bubbles: true }));
      el.scrollTop = 0;
    });
    await page.getByRole("button", { name: "回到底部" }).waitFor();
    await page.locator("[data-turn-id]").first().evaluate((el) => { el.style.paddingTop = "240px"; });
    await send(page, { type: "thought_delta", text: "继续分析" });
    await page.getByText("思考摘要", { exact: true }).waitFor();
    assert.equal(await viewport.evaluate((el) => el.scrollTop), 0);
  });

  test("history images stay mounted when tool events update the next reply", async (t) => {
    const page = await chat(t);
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    await send(page, user("展示截图"), change("first", "acp_fs_write"),
      { type: "message_delta", text: `![历史截图](${png})` },
      { type: "turn_completed", stopReason: "end_turn" });
    await send(page, user("继续检查"), { type: "message_delta", text: "正在检查" });
    await page.getByText("正在检查", { exact: true }).waitFor();
    const image = page.locator('img[alt="历史截图"]');
    const original = await image.elementHandle();
    await send(page, {
      type: "tool_call_updated",
      toolCall: { toolCallId: "lookup", title: "检查文件", kind: "execute", status: "in_progress", locations: [] },
    });
    await page.getByText("检查文件", { exact: true }).waitFor();
    assert.ok(await image.evaluate((node, previous) => node === previous, original));
  });

  test("local video links open a playable preview instead of external navigation", async (t) => {
    // Two blue frames in a codec available in both browser test engines.
    const clip = "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHNTbuMU6uEElTDZ1OsggEa7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpyrXsYMPQkBNgI1MYXZmNjMuMTYuMTAwV0GNTGF2ZjYzLjE2LjEwMBZUrmvIrgEAAAAAAAA/14EBc8WI5EKJSRVHIHKcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QdzWUA4JCwgSC6gRKagQJVsIRVuYEBElTDZ9hzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYzLjE2LjEwMHNzsmPAi2PFiORCiUkVRyByZ8ihRaOHRU5DT0RFUkSHlExhdmM2My4yNC4xMDAgbGlidnB4H0O2ddnngQCjvYEAAIDQAgCdASogABIAAEcIhYWIhYSIAgICdaoD+AIIIQg9AP7/TRL//FhX8WFfxYV/8WFf/PzO7cX85gCjlYEB9ACxAQAFEKwAGAAYWC/0AAhwAA==";
    const page = await open(t, "/", async (page) => {
      await workspace(page, host);
      await page.route("**/src/views/SessionStage.tsx*", async (route) => {
        const res = await route.fetch();
        const body = (await res.text()).replace(
          /loadVideo:\s*isTauriRuntime\(\)\s*\?\s*loadVideo\s*:\s*(?:void 0|undefined)/,
          "loadVideo: window.mockReadVideo",
        );
        await route.fulfill({ response: res, body });
      });
      await page.addInitScript((b64) => {
        window.mockReadVideo = async (path) => {
          if (path !== "/Users/test/Desktop/刘海 小猫.mp4") throw "视频不存在";
          return new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "video/webm" });
        };
      }, clip);
    });
    await page.getByRole("button", { name: "示例会话", exact: true }).click();
    await page.waitForFunction(() => window.liveSession);
    await send(page, user("视频"), {
      type: "message_delta",
      text: "[下载视频](</Users/test/Desktop/刘海 小猫.mp4>)\n\n[丢失](file:///tmp/missing.mov)",
    }, { type: "turn_completed", stopReason: "end_turn" });
    await page.getByText("视频不存在").waitFor();
    const card = page.getByRole("button", { name: "放大播放 刘海 小猫.mp4" });
    await card.click();
    const player = page.getByRole("dialog").locator("video[controls]");
    await player.waitFor();
    await page.waitForFunction(() => document.querySelector("video[controls]")?.videoWidth === 32);
    await page.keyboard.press("Escape");
    await player.waitFor({ state: "detached" });
  });

  test("local image links in replies render inline preview cards and open the lightbox on click", async (t) => {
    const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";
    const page = await open(t, "/", async (page) => {
      await workspace(page, host);
      await page.route("**/src/views/SessionStage.tsx*", async (route) => {
        const res = await route.fetch();
        const body = (await res.text()).replace(
          /loadImage:\s*isTauriRuntime\(\)\s*\?\s*loadImage\s*:\s*(?:void 0|undefined)/,
          "loadImage: window.mockReadImage || (isTauriRuntime() ? loadImage : void 0)",
        );
        await route.fulfill({ response: res, body });
      });
      await page.addInitScript((b64) => {
        const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        window.mockImageRequests = [];
        window.mockReadImage = async (path) => {
          window.mockImageRequests.push(path);
          if (path === "/tmp/missing.png") throw "图片不存在";
          return new Blob([raw], { type: "image/png" });
        };
      }, pngBase64);
    });
    await page.getByRole("button", { name: "示例会话", exact: true }).click();
    await page.waitForFunction(() => window.liveSession);

    await send(page, user("预览调整效果"), {
      type: "message_delta",
      text: [
        "调整后预览",
        "",
        "[Codex](/tmp/plan7763.png) · [Antigravity](file:///tmp/plan7764.png) · [Grok](./preview.webp)",
        "",
        "[失效图](/tmp/missing.png)",
      ].join("\n"),
    }, { type: "turn_completed", stopReason: "end_turn" });

    const codexPreview = page.getByRole("button", { name: "放大预览 Codex" });
    await codexPreview.waitFor();
    await page.getByRole("button", { name: "放大预览 Antigravity" }).waitFor();
    await page.getByRole("button", { name: "放大预览 Grok" }).waitFor();
    await page.getByText("图片不存在").waitFor();

    // Gallery row omits floating separator dots between preview cards.
    assert.equal(await page.getByText("·", { exact: true }).count(), 0);
    assert.deepEqual(
      await page.evaluate(() => [...new Set(window.mockImageRequests)].sort()),
      ["./preview.webp", "/tmp/missing.png", "/tmp/plan7763.png", "/tmp/plan7764.png"],
    );

    await codexPreview.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "Codex" }).waitFor();
    await checkAccessibility(page);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    // Keyboard activation restores focus to the preview card on Escape.
    await codexPreview.focus();
    await codexPreview.press("Enter");
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await focused(codexPreview);
  });

  for (const provider of ["codex", "agy"]) {
    test(`${provider} updates one timeline plan and preserves delivered text after completion`, async (t) => {
      const page = await chat(t, { provider });
      const plan = (status) => ({ type: "plan_updated", entries: [{ content: "检查组件", status }] });
      const tool = (id, kind) => ({
        type: "tool_call_updated", toolCall: { toolCallId: id, title: id, kind, status: "completed", locations: [] },
      });
      await send(page, user("修复列表"), { type: "message_delta", text: "我先检查组件。" },
        plan("in_progress"), tool("lookup", "search"), tool("file", "read"), plan("completed"),
        { type: "message_delta", text: "已有结论", phase: provider === "codex" ? "partial_answer" : undefined });
      const turn = page.locator("[data-turn-id]");
      const checklist = turn.getByRole("button", { name: provider === "codex" ? /执行计划.*1 \/ 1/ : /任务清单.*1 \/ 1/ });
      await checklist.press("Enter");
      await turn.getByText("检查组件", { exact: true }).waitFor();
      await turn.getByRole("button", { name: /搜索 1 次，读取 1 次/ }).click();
      await turn.getByText("lookup", { exact: true }).waitFor();
      const task = tool("read_status", "execute");
      if (provider === "agy") task.toolCall.autoReview = { approved: true };
      else task.toolCall.isMcp = true;
      await send(page, task);
      if (provider === "agy") await turn.getByText("自动放行").waitFor();
      await turn.getByText("read_status", { exact: true }).waitFor();
      assert.equal(await turn.getByRole("button", { name: /read_status.*已执行/ }).count(), 0);
      await send(page, { type: "message_delta", text: "最终答复" }, { type: "turn_completed", stopReason: "end_turn" });
      await turn.getByText("最终答复").waitFor();
      await turn.getByText("已有结论").waitFor();
      assert.equal(await turn.getByText(/^(Codex|agy)$/i).count(), 0);
      await checkAccessibility(page);
    });
  }

  test("Codex async question uses one form and preserves wire values", async (t) => {
    const page = await chat(t);
    const label = "你选猫还是狗？";
    await send(page, user("选择"), { type: "message_delta", messageId: "call_echo",
      text: label + "\n- 猫\n- 狗" }, { type: "elicitation_requested", request: {
      elicitationId: "choice", message: label, fields: [{
        kind: "single_select", key: "question_0", otherKey: "question_0_note", label,
        options: [{ id: "猫", label: "猫" }, { id: "狗", label: "狗" }, {
          id: "None of the above", label: "None of the above",
          description: "Provide a different answer in the note field.",
        }],
      }],
    } });
    const group = page.getByRole("radiogroup", { name: label });
    await group.waitFor();
    assert.equal(await page.getByText(label, { exact: true }).count(), 1);
    await group.getByRole("radio", { name: /其他/ }).click();
    await page.getByPlaceholder("其他想法或补充说明（可选）").fill("兔子");
    await page.getByRole("button", { name: "提交回答" }).click();
    await page.waitForFunction(() => window.formReply);
    assert.deepEqual(await page.evaluate(() => window.formReply), {
      action: "accept", content: { question_0: "None of the above", question_0_note: "兔子" },
    });
    await group.waitFor({ state: "hidden" });
    await page.getByText(/其他 · 兔子/).waitFor();
  });

  test("multi-question form advances to the final question without submitting on next", async (t) => {
    const page = await chat(t);
    await send(page, user("两个问题"), { type: "elicitation_requested", request: {
      elicitationId: "two-step", message: "The agent has 2 questions.", fields: [
        {
          kind: "single_select", key: "question_0", label: "第一题：选择范围",
          options: [{ id: "small", label: "只改界面" }, { id: "full", label: "前后端一起改" }],
        },
        {
          kind: "single_select", key: "question_1", label: "第二题：选择颜色",
          options: [{ id: "light", label: "浅色" }, { id: "dark", label: "深色" }],
        },
      ],
    } });
    const first = page.getByRole("radiogroup", { name: "第一题：选择范围" });
    await first.waitFor();
    await first.getByRole("radio", { name: "只改界面" }).click();
    await page.getByRole("button", { name: "下一题" }).click();
    const second = page.getByRole("radiogroup", { name: "第二题：选择颜色" });
    await second.waitFor();
    assert.equal(await page.evaluate(() => window.formReply ?? null), null);
    await page.getByText("2 / 2", { exact: true }).waitFor();
    await second.getByRole("radio", { name: "深色" }).click();
    await page.getByRole("button", { name: "提交回答" }).click();
    await page.waitForFunction(() => window.formReply);
    assert.deepEqual(await page.evaluate(() => window.formReply), {
      action: "accept", content: { question_0: "small", question_1: "dark" },
    });
    await second.waitFor({ state: "hidden" });
    await page.getByText("已回答（2 题）").waitFor();
  });

  test("returning from settings keeps the chat between the sidebar and window edge", async t => {
    const page = await chat(t);
    await page.setViewportSize({ width: 1240, height: 800 });
    await page.evaluate(() => document.documentElement.classList.add("mac-vibrancy"));
    await send(page, user("检查布局"), { type: "message_delta", text: "回复" });
    await page.locator("[data-turn-id]").first().waitFor();
    const button = name => page.getByRole("button", { name, exact: true });
    const bounds = () => page.locator(".sl-workarea").evaluate(area => {
      const sidebar = document.querySelector(".sl-sidebar").getBoundingClientRect();
      const rect = area.getBoundingClientRect();
      return [sidebar.right, rect.left, rect.right, window.innerWidth];
    });
    const initial = await bounds();
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      if (colorScheme === "dark") await button("打开右侧扩展工作台").click();
      const stage = page.locator(".sl-session-stage");
      const before = await stage.boundingBox();
      await button("设置").click();
      await page.getByRole("main", { name: "设置" }).waitFor();
      assert.deepEqual(await bounds(), initial);
      assert.equal(await stage.isVisible(), false);
      assert.equal(await page.locator(".sl-inspector").isVisible(), false);
      await button("返回应用").click();
      await stage.waitFor();
      assert.deepEqual(await stage.boundingBox(), before);
      const actual = await bounds();
      assert.equal(actual[0], actual[1]);
      assert.equal(actual[2], actual[3]);
      assert.deepEqual(actual, initial);
    }
  });

  test("new chat keeps the composer aligned with active conversations", async t => {
    const page = await chat(t);
    await send(page, user("位置对齐"));
    await page.locator("[data-turn-id]").first().waitFor();
    const composer = page.locator("[data-prompt-composer]");
    const bounds = () => composer.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return [rect.left, rect.right, window.innerHeight - rect.bottom];
    });
    const conversation = await bounds();
    await page.getByRole("button", { name: "新聊天", exact: true }).click();
    await page.locator(".sl-chat-welcome").waitFor();
    assert.deepEqual(await bounds(), conversation);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1000, height: 1100 });
    assert.equal((await bounds())[2], conversation[2]);
  });

  test("empty prompt composer keeps caret inset inside its scroll viewport and focuses synchronously", async (t) => {
    const page = await chat(t);
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.waitFor();
    const area = page.locator("[data-prompt-composer] form > div.cursor-text");
    const box = await area.boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 6);
    await focused(editor);
    const metrics = await editor.evaluate((el) => {
      const style = getComputedStyle(el);
      const paragraph = el.querySelector("p");
      const pStyle = paragraph ? getComputedStyle(paragraph) : null;
      const scroll = el.closest('[data-slot="scroll-shadow"]');
      const placeholder = el.closest(".relative")?.querySelector("span[aria-hidden]");
      const sel = window.getSelection();
      return {
        padLeft: parseFloat(style.paddingLeft),
        padRight: parseFloat(style.paddingRight),
        caretColor: style.caretColor,
        color: style.color,
        pMinWidth: pStyle ? parseFloat(pStyle.minWidth) : 0,
        pMinHeight: pStyle ? parseFloat(pStyle.minHeight) : 0,
        editorLeft: el.getBoundingClientRect().left,
        scrollLeft: scroll?.getBoundingClientRect().left ?? 0,
        placeholderLeft: placeholder?.getBoundingClientRect().left ?? 0,
        selType: sel?.type ?? "",
      };
    });
    assert.ok(metrics.padLeft >= 8);
    assert.ok(metrics.padRight >= 2);
    assert.equal(metrics.caretColor, metrics.color);
    assert.ok(metrics.pMinWidth >= 2);
    assert.ok(metrics.pMinHeight >= 20);
    assert.ok(Math.abs((metrics.scrollLeft + metrics.padLeft) - metrics.placeholderLeft) <= 1);
    assert.equal(metrics.selType, "Caret");
  });

  test("project summary preserves expanded output across widths and removes stopped processes", async (t) => {
    const page = await open(t, "/", (page) => workspace(page, `
      let processes = ["pnpm dev", "cargo watch"].map((command, i) => ({
        command, id: String(i), elapsedSeconds: 12, output: i ? "" : "Local: http://localhost:1420/",
      }));
      listProjectProcesses = async () => processes;
      stopProjectProcess = async (workspace, id) => {
        if (workspace !== "sample") throw new Error("unexpected workspace");
        processes = processes.filter((row) => row.id !== id);
      };
    `));
    await page.setViewportSize({ width: 1536, height: 850 });
    await page.getByRole("button", { name: "在 演示项目 中新聊天", exact: true }).click();
    const button = page.getByRole("button", { name: "项目摘要" });
    await button.click();
    const summary = page.locator("#project-summary");
    await summary.getByText("/sample").waitFor();
    await checkAccessibility(page);
    await summary.getByText("pnpm dev", { exact: true }).click();
    await summary.getByRole("link").waitFor();
    assert.equal(await summary.evaluate((el) => el.offsetWidth), 300);
    assert.equal(await summary.evaluate((el) => getComputedStyle(el).position), "static");
    await page.setViewportSize({ width: 900, height: 720 });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#project-summary")).position === "absolute");
    await summary.getByRole("link").waitFor();
    await summary.getByRole("button", { name: "停止 pnpm dev" }).click();
    await summary.getByText("1 个运行中").waitFor();
    assert.equal(await summary.getByText(/pnpm dev/).count(), 0);
    await summary.getByRole("button", { name: "停止 cargo watch" }).click();
    await summary.getByText("暂无运行中的进程").waitFor();
    assert.equal(await summary.locator("section").count(), 0);
    await page.keyboard.press("Escape");
    await focused(button);
  });

  test("assistant web addresses open in the inspector and fenced code stays literal", async (t) => {
    const page = await chat(t);
    const url = "http://localhost:1420/proto/git-panel?q=1#diff";
    await send(page, user("启动服务"), { type: "message_delta",
      text: "运行地址：" + "`" + url + "`" + "\n\nhttps://example.org/page\n\n[文档](https://example.org/docs)\n\n```sh\n" + url + "\n```" },
      { type: "turn_completed", stopReason: "end_turn" });
    const body = page.locator("[data-message-body]");
    const link = body.getByRole("link", { name: url });
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), url);
    assert.equal(await body.getByRole("link").count(), 3);
    await link.press("Enter");
    await page.getByText(/桌面端打开内置浏览器/).waitFor();
    await link.click();
    assert.equal(await page.getByRole("button", { name: "关闭浏览器", exact: true }).count(), 1);
  });

  test("terminal, browser and canvas tabs open independently of the stream", async (t) => {
    const page = await chat(t);
    await send(page, user("检查右栏工具"));
    await page.getByRole("button", { name: "打开右侧扩展工作台" }).click();
    const tools = page.getByRole("group", { name: "打开工具" });
    const add = page.getByRole("button", { name: "打开新标签页" });
    await tools.getByRole("button", { name: "终端" }).click();
    // Web mode loads the real panes and displays their desktop-only notices.
    const terminal = page.getByText(/桌面端打开交互式终端/);
    await terminal.waitFor();
    await add.click();
    await tools.getByRole("button", { name: "浏览器" }).click();
    await page.getByText(/桌面端打开内置浏览器/).waitFor();
    await add.click();
    await tools.getByRole("button", { name: "画布" }).click();
    await page.getByRole("toolbar", { name: "画布工具" }).waitFor();
    await page.getByRole("button", { name: "终端 1", exact: true }).click();
    await terminal.waitFor();
    await page.getByText("检查右栏工具", { exact: true }).waitFor();
  });

  test("read-only sessions replace the composer until retry succeeds", async (t) => {
    const page = await chat(t, { readOnly: true });
    const editor = page.getByRole("textbox", { name: "输入消息" });
    const retry = page.getByRole("button", { name: "重试", exact: true });
    await page.getByText("已在另一个应用中打开").waitFor();
    assert.equal(await editor.count(), 0);
    await send(page, user("只读记录"));
    await page.getByText("只读记录", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "编辑并重新发送" }).count(), 0);
    await retry.focus();
    await page.evaluate(() => { window.readOnly = false; });
    await page.keyboard.press("Enter");
    await editor.fill("继续聊天");
    assert.equal(await retry.count(), 0);
  });

  test("read-only history shows snapshots without approval or rollback actions", async (t) => {
    const page = await chat(t, { readOnly: true });
    await send(page, user("检查历史记录"), change("recorded", "acp_fs_write"), {
      type: "permission_requested",
      request: { approvalId: "old", sessionId: "codex:test", title: "检查", locations: [], options: [] },
    });
    await page.getByRole("button", { name: "查看文件差异：" + path }).click();
    await page.getByText("recorded", { exact: true }).waitFor();
    await page.getByText("授权请求已失效").waitFor();
    assert.equal(await page.getByRole("button", { name: /回滚/ }).count(), 0);
    assert.equal(await page.getByRole("group", { name: "允许执行操作？" }).count(), 0);
  });

  test("the launcher includes global notes and approvals have just one interactive copy", async (t) => {
    const page = await chat(t);
    const request = {
      type: "permission_requested",
      request: {
        approvalId: "approval", sessionId: "codex:test", title: "pnpm test", kind: "execute", rawInput: "pnpm test",
        locations: [{ path, line: 6 }],
        options: [
          { kind: "allow_once", optionId: "once", name: "仅允许一次 ↵" },
          { kind: "reject_once", optionId: "no", name: "拒绝 (Esc)" },
        ],
      },
    };
    await send(page, user("运行测试"), request, request);
    await page.getByRole("button", { name: "打开右侧扩展工作台" }).click();
    const tools = page.getByRole("group", { name: "打开工具" });
    await tools.waitFor();
    assert.deepEqual(await tools.getByRole("button").allTextContents(), ["终端", "浏览器", "画布", "Git", "笔记"]);
    const approval = page.getByRole("group", { name: "允许运行命令？" });
    await approval.waitFor();
    assert.equal(await page.locator("[data-turn-id]").getByRole("group", { name: "允许运行命令？" }).count(), 1);
    assert.equal(await approval.getByText("pnpm test", { exact: true }).count(), 1);
    await checkAccessibility(page);
    const allow = page.getByRole("button", { name: "仅允许一次", exact: true });
    const reject = page.getByRole("button", { name: "拒绝", exact: true });
    await allow.press("Enter");
    await approval.getByRole("status").waitFor();
    assert.ok(await reject.isDisabled());
    await page.getByRole("navigation", { name: "主导航" }).getByText("新聊天").click();
    await approval.waitFor({ state: "hidden" });
    const row = page.getByRole("button", { name: "示例会话", exact: true });
    assert.equal(await row.getAttribute("aria-description"), "等待权限审批");
    await row.click();
    await approval.getByRole("status").waitFor();
    assert.ok(await reject.isDisabled());
    await page.evaluate(() => window.finish(false));
    await approval.getByRole("alert").waitFor();
    await reject.press("Enter");
    await approval.getByRole("status").waitFor();
    assert.equal(await approval.getByRole("alert").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.decisions), [["approval", "once"], ["approval", "no"]]);
    await page.evaluate(() => window.finish(true));
    await send(page, { type: "permission_resolved", approvalId: "approval", outcome: { outcome: "selected", optionId: "no" } });
    await page.getByText("已选择 · 拒绝", { exact: true }).waitFor();
    assert.equal(await approval.count(), 0);
  });

  test("edit and Markdown links open the matching turn's diff, including repeat jumps", async (t) => {
    const page = await chat(t);
    const answer = { type: "message_delta", text: "查看 [文件差异](file:///sample/src/lib.rs#L1)" };
    await send(page, user("第一次修改"), change("first", "acp_fs_write"), {
      type: "tool_call_updated",
      toolCall: { toolCallId: "edit", kind: "edit", status: "completed", title: "编辑文件", locations: [{ path: "src/lib.rs" }] },
    }, answer, { type: "turn_completed", stopReason: "end_turn" });
    const first = page.locator("[data-turn-id]").first();
    const trigger = first.getByRole("button", { name: "查看文件差异：" + path });
    await trigger.waitFor();
    await send(page, user("第二次修改"), change("second", "agent_tool_diff"), answer);
    const last = page.locator("[data-turn-id]").last();
    await last.getByRole("button", { name: "查看文件差异：" + path }).click();
    await last.getByText("second", { exact: true }).waitFor();
    assert.equal(await last.getByRole("button", { name: /回滚/ }).count(), 0);
    await first.getByRole("button", { name: /执行过程/ }).click();
    await first.getByRole("button", { name: /编辑文件/ }).click();
    await first.getByRole("button", { name: "查看差异：src/lib.rs" }).click();
    await focused(trigger);
    await first.getByText("first", { exact: true }).waitFor();
    await trigger.press("Enter");
    await first.getByRole("link", { name: "文件差异" }).press("Enter");
    await focused(trigger);
    assert.equal(await trigger.getAttribute("aria-expanded"), "true");
    assert.equal(await page.getByRole("button", { name: "打开右侧扩展工作台" }).getAttribute("aria-pressed"), "false");
    await checkAccessibility(page);
    const rollback = first.getByRole("button", { name: "回滚 " + path });
    await rollback.press("Enter");
    await first.getByText("回滚中…").waitFor();
    assert.ok(await rollback.isDisabled());
    assert.deepEqual(await page.evaluate(() => window.rollback), ["codex:test", "first"]);
    await page.evaluate(() => window.finish(false));
    await first.getByRole("alert").filter({ hasText: "文件已有其他改动" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "关闭错误提示" }).count(), 0);
    await rollback.press("Enter");
    await first.getByText("回滚中…").waitFor();
    assert.equal(await first.getByRole("alert").count(), 0);
    await page.evaluate(() => window.finish(true));
    await first.getByText("已回滚").waitFor();
    assert.equal(await rollback.count(), 0);
  });

  test("agy shows one approval per pending command and reports the actual exit code", async (t) => {
    const page = await chat(t, { provider: "agy" });
    const rawInput = { CommandLine: "node test.mjs", BypassSandbox: true, WaitMsBeforeAsync: 5000, toolSummary: "Run tests" };
    const autoReview = { approved: false, decision: "escalated", trigger: "default_fallback" };
    const tool = { toolCallId: "call_1", kind: "execute", locations: [], title: "node test.mjs", rawInput };
    await send(page, user("运行测试"),
      { type: "tool_call_updated", toolCall: { ...tool, autoReview, status: "pending" } },
      { type: "permission_requested", request: {
        ...tool, autoReview, approvalId: "request", options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      }});
    const turn = page.locator("[data-turn-id]");
    await turn.getByRole("button", { name: "允许一次" }).waitFor();
    assert.equal((await turn.innerText()).split("node test.mjs").length, 2);
    await turn.getByText("Run tests").waitFor();
    await turn.getByText("请求在沙盒外执行").waitFor();
    await turn.getByText("自动审查未放行，已转人工确认").waitFor();
    await send(page,
      { type: "permission_resolved", approvalId: "request", outcome: { outcome: "selected", optionId: "allow" } },
      { type: "tool_call_updated", toolCall: { ...tool, status: "completed", exitStatus: { exitCode: 1 }, textOutput: "failure" } });
    const row = turn.getByRole("button", { name: /node test.mjs.*已转人工确认.*exit 1/ });
    await row.press("Enter");
    await turn.getByText("failure", { exact: true }).waitFor();
    assert.equal(await row.locator("[data-status=error]").count(), 1);
    await checkAccessibility(page);
  });

  test("Codex output deltas append in place and a final snapshot replaces them", async (t) => {
    const page = await chat(t);
    const update = (fields) => ({
      type: "tool_call_updated",
      toolCall: { toolCallId: "run", locations: [], ...fields },
    });
    await send(page, user("运行测试"),
      update({ title: "pnpm test", kind: "execute", status: "in_progress", outputDelta: "first" }),
      update({ outputDelta: " second" }), update({ exitStatus: { exitCode: 2 } }));
    await page.getByRole("button", { name: /pnpm test.*exit 2/ }).click();
    const output = page.getByRole("region", { name: "命令输出：pnpm test" });
    await output.filter({ hasText: "first second" }).waitFor();
    await send(page, update({ textOutput: "final snapshot", status: "failed" }));
    await output.filter({ hasText: "final snapshot" }).waitFor();
    assert.equal(await output.textContent(), "final snapshot");
  });

  test("a command follows new output until the reader scrolls up", async (t) => {
    const page = await chat(t);
    const update = (status, textOutput) => ({
      type: "tool_call_updated",
      toolCall: { toolCallId: "log", title: "pnpm build", kind: "execute", locations: [], status, textOutput },
    });
    await send(page, user("构建应用"), update("pending", ""));
    assert.equal(await page.getByRole("button", { name: /执行过程/ }).count(), 0);
    const row = page.getByRole("button", { name: /pnpm build.*等待执行/ });
    await row.click();
    assert.equal(await row.locator('[data-slot="trace-line"][data-status="pending"]').count(), 1);
    const log = page.getByRole("region", { name: "命令输出：pnpm build" });
    await log.waitFor();
    const lines = "build log\n".repeat(100);
    await send(page, update("in_progress", lines));
    await page.waitForFunction(() => {
      const el = document.querySelector('pre[aria-label="命令输出：pnpm build"]');
      return el && el.scrollTop > 0 && el.scrollHeight - el.scrollTop <= el.clientHeight + 2;
    });
    await log.evaluate((el) => new Promise((resolve) => {
      el.addEventListener("scroll", () => resolve(), { once: true });
      el.scrollTop = 0;
    }));
    await send(page, update("completed", lines + "done"));
    await log.filter({ hasText: "done" }).waitFor();
    assert.equal(await log.evaluate((el) => el.scrollTop), 0);
  });

  test("standalone and linked command output survive updates without duplicates", async (t) => {
    const page = await chat(t);
    await send(page, command("a", "pnpm build", { signal: "WAIT_ERROR" }));
    const standalone = page.getByRole("button", { name: /pnpm build.*WAIT_ERROR/ });
    await standalone.click();
    await page.getByText("output of pnpm build").waitFor();
    await send(page, user("运行检查"), command("b", "pnpm check", { signal: "SIG(15)" }), {
      type: "tool_call_updated",
      toolCall: { toolCallId: "exec", terminalId: "b", kind: "execute", status: "in_progress", locations: [] },
    });
    const turn = page.locator("[data-turn-id]");
    assert.equal(await turn.getByRole("button", { name: /执行过程/ }).count(), 0);
    const linked = turn.getByRole("button", { name: /pnpm check.*SIG\(15\)/ });
    await linked.click();
    assert.equal(await page.getByRole("button", { name: /pnpm check/ }).count(), 1);
    assert.equal(await linked.locator("[data-status=error]").count(), 1);
    await turn.getByText("output of pnpm check").waitFor();
    await send(page, { ...command("a", "pnpm build"), output: "final buffer" });
    await page.getByText("final buffer").waitFor();
    assert.equal(await standalone.count(), 1);
    assert.equal(await turn.getByText("final buffer").count(), 0);
    await turn.getByRole("button", { name: "复制终端输出" }).click();
    await turn.getByRole("alert").filter({ hasText: "复制失败" }).waitFor();
    await checkAccessibility(page);
  });

  test("toggling the sidebar while streaming animates without per-frame workarea reflows", async (t) => {
    const page = await chat(t);
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "dark" });
    await send(page, user("历史消息"), { type: "message_delta", text: "历史正文\n\n".repeat(25) },
      { type: "turn_completed", stopReason: "end_turn" });
    const editor = page.getByRole("textbox", { name: "输入消息" });
    await editor.fill("流式回复测试");
    await editor.press("Enter");
    await page.getByText("正在处理", { exact: true }).waitFor();

    const measureToggle = async (targetLabel) => {
      const workareaWidthBefore = await page.locator(".sl-workarea").evaluate((el) => el.clientWidth);
      const result = await page.evaluate(async (label) => {
        const workarea = document.querySelector(".sl-workarea");
        const workbench = document.querySelector(".sl-workbench");
        const widths = [];
        const observer = new ResizeObserver(() => {
          widths.push(Math.round(workarea.clientWidth));
        });
        observer.observe(workarea);

        let streaming = true;
        let step = 0;
        const pump = () => {
          if (!streaming) return;
          window.emit({ type: "message_delta", text: `流式片段 ${step++} ` });
          requestAnimationFrame(pump);
        };
        requestAnimationFrame(pump);

        const button = document.querySelector(`button[aria-label="${label}"]`);
        button.click();
        await new Promise((r) => setTimeout(r, 320));
        streaming = false;
        observer.disconnect();
        return {
          widths,
          animating: workbench.dataset.sidebarAnimating ?? null,
          widthAfter: workarea.clientWidth,
        };
      }, targetLabel);
      return { workareaWidthBefore, ...result };
    };

    const closeRun = await measureToggle("收起左侧栏");
    assert.equal(closeRun.animating, null, "close transition should clean up animating state");
    assert.ok(closeRun.widthAfter > closeRun.workareaWidthBefore, "workarea should expand when sidebar closes");
    // ResizeObserver fires once on initial observe + at most once for the single layout commit.
    assert.ok(new Set(closeRun.widths).size <= 2,
      `expected at most 2 distinct widths during sidebar close, got: ${closeRun.widths.join(", ")}`);

    const openRun = await measureToggle("展开左侧栏");
    assert.equal(openRun.animating, null, "open transition should clean up animating state");
    assert.ok(openRun.widthAfter < openRun.workareaWidthBefore, "workarea should narrow when sidebar opens");
    assert.ok(new Set(openRun.widths).size <= 2,
      `expected at most 2 distinct widths during sidebar open, got: ${openRun.widths.join(", ")}`);

    // Interrupt mid-animation and ensure the sidebar still settles cleanly.
    await page.getByRole("button", { name: "收起左侧栏" }).click();
    await page.waitForTimeout(80);
    await page.getByRole("button", { name: "展开左侧栏" }).click();
    await page.waitForTimeout(320);
    const settled = await page.evaluate(() => {
      const wb = document.querySelector(".sl-workbench");
      const sidebar = document.querySelector(".sl-sidebar");
      return {
        open: wb.dataset.sidebarOpen,
        animating: wb.dataset.sidebarAnimating ?? null,
        sidebarRight: Math.round(sidebar.getBoundingClientRect().right),
        sidebarWidth: Math.round(sidebar.offsetWidth),
      };
    });
    assert.equal(settled.open, "true");
    assert.equal(settled.animating, null);
    assert.equal(settled.sidebarRight, settled.sidebarWidth);

    // Opening and closing the right inspector while streaming also avoids per-frame stage reflows.
    const measureInspectorToggle = async (targetLabel) => {
      const stageWidthBefore = await page.locator(".sl-session-stage").evaluate((el) => el.clientWidth);
      const result = await page.evaluate(async (label) => {
        const stage = document.querySelector(".sl-session-stage");
        const workarea = document.querySelector(".sl-workarea");
        const widths = [];
        const observer = new ResizeObserver(() => {
          widths.push(Math.round(stage.clientWidth));
        });
        observer.observe(stage);

        let streaming = true;
        let step = 0;
        const pump = () => {
          if (!streaming) return;
          window.emit({ type: "message_delta", text: `右侧栏流式 ${step++} ` });
          requestAnimationFrame(pump);
        };
        requestAnimationFrame(pump);

        const button = document.querySelector(`button[aria-label="${label}"]`);
        button.click();
        await new Promise((r) => setTimeout(r, 320));
        streaming = false;
        observer.disconnect();
        return {
          widths,
          animating: workarea.dataset.inspectorAnimating ?? null,
          widthAfter: stage.clientWidth,
        };
      }, targetLabel);
      return { stageWidthBefore, ...result };
    };

    const inspectorOpenRun = await measureInspectorToggle("打开右侧扩展工作台");
    assert.equal(inspectorOpenRun.animating, null, "inspector open transition should clean up animating state");
    assert.ok(inspectorOpenRun.widthAfter < inspectorOpenRun.stageWidthBefore, "stage should narrow when inspector opens");
    assert.ok(new Set(inspectorOpenRun.widths).size <= 2,
      `expected at most 2 distinct widths during inspector open, got: ${inspectorOpenRun.widths.join(", ")}`);

    const inspectorCloseRun = await measureInspectorToggle("收起右侧扩展栏");
    assert.equal(inspectorCloseRun.animating, null, "inspector close transition should clean up animating state");
    assert.ok(inspectorCloseRun.widthAfter > inspectorCloseRun.stageWidthBefore, "stage should expand when inspector closes");
    assert.ok(new Set(inspectorCloseRun.widths).size <= 2,
      `expected at most 2 distinct widths during inspector close, got: ${inspectorCloseRun.widths.join(", ")}`);
  });

  test("agy task dock never duplicates or leaks across session switches", async (t) => {
    const consoleErrors = [];
    const page = await open(t, "/", async (page) => {
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      await workspace(page, host + `
        tauriBridge.listSessions = async () => [
          { sessionId: "s-a", cwd: "/elsewhere", title: "会话 A", updatedAt: "2026-01-03T00:00:00Z" },
          { sessionId: "s-b", cwd: "/elsewhere", title: "会话 B", updatedAt: "2026-01-02T00:00:00Z" },
          { sessionId: "s-c", cwd: "/elsewhere", title: "会话 C", updatedAt: "2026-01-01T00:00:00Z" },
        ];
        tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
          if (!preview) window.liveSession = sessionId;
          const history = acpSessionId === "s-a"
            ? [
                { sessionId, type: "user_message_delta", text: "任务 A" },
                { sessionId, type: "plan_updated", entries: [
                  { content: "A1", status: "done" },
                  { content: "A2", status: "done" },
                ] },
                { sessionId, type: "message_delta", text: "完成 A" },
                { sessionId, type: "turn_completed", stopReason: "end_turn" },
              ]
            : acpSessionId === "s-b"
              ? [
                  { sessionId, type: "user_message_delta", text: "任务 B" },
                  { sessionId, type: "plan_updated", entries: [
                    { content: "B1", status: "done" },
                    { content: "B2", status: "in_progress" },
                    { content: "B3", status: "pending" },
                  ] },
                ]
              : [
                  { sessionId, type: "user_message_delta", text: "普通会话 C" },
                  { sessionId, type: "message_delta", text: "无任务清单" },
                  { sessionId, type: "turn_completed", stopReason: "end_turn" },
                ];
          return { summary: { provider, sessionId, acpSessionId, cwd }, history };
        };
      `, "agy");
    });

    const rowA = page.getByRole("button", { name: "会话 A", exact: true });
    const rowB = page.getByRole("button", { name: "会话 B", exact: true });
    const rowC = page.getByRole("button", { name: "会话 C", exact: true });
    const docks = page.locator('section[aria-label="实时任务清单"]');

    await rowA.click();
    await docks.first().waitFor();
    assert.equal(await docks.count(), 1);

    // Switch to B: A's dock must unmount cleanly and only B's dock remains.
    await rowB.click();
    await docks.first().getByText("B2").waitFor();
    assert.equal(await docks.count(), 1);

    // Expand B, then switch back to A: B's dock must unmount cleanly.
    await docks.first().locator("button").first().click();
    await docks.first().getByText("B3").waitFor();
    assert.equal(await docks.count(), 1);

    await rowA.click();
    await docks.first().getByText("全部步骤已完成").waitFor();
    assert.equal(await docks.count(), 1);

    // Verify A's dock still expands, collapses, and dismisses after round-trip switching.
    const triggerA = docks.first().getByRole("button", { name: /全部步骤已完成/ });
    await triggerA.click();
    await docks.first().getByText("A1").waitFor();
    await triggerA.click();
    await docks.first().getByText("A1").waitFor({ state: "hidden" });
    await docks.first().getByRole("button", { name: "隐藏任务清单" }).click();
    await docks.first().waitFor({ state: "detached" });
    assert.equal(await docks.count(), 0);

    // Switch to C (no plan) -> 0 docks, then back to B -> exactly 1 dock.
    await rowC.click();
    await page.getByText("无任务清单").waitFor();
    assert.equal(await docks.count(), 0);

    await rowB.click();
    await docks.first().getByText("B2").waitFor();
    assert.equal(await docks.count(), 1);

    assert.deepEqual(
      consoleErrors.filter((msg) => /same key|two children/i.test(msg)),
      [],
    );
  });
}
