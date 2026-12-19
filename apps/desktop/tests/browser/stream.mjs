import assert from "node:assert/strict";
import { test } from "node:test";

// Exercise the real desktop controller and stream. Only the host is simulated.
const host = `
  tauriBridge.loadSession = async (provider, sessionId, acpSessionId, cwd, preview) => {
    if (!preview) window.liveSession = sessionId;
    return { summary: { provider, sessionId, acpSessionId, cwd, readOnly: window.readOnly }, history: [] };
  };
  tauriBridge.subscribeEvents = async (listener) => {
    window.emit = (event) => listener({ sessionId: window.liveSession, ...event });
    return () => {};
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
  async function chat(t, { readOnly = false } = {}) {
    const page = await open(t, "/", async (page) => {
      await page.addInitScript((value) => { window.readOnly = value; }, readOnly);
      await workspace(page, host);
    });
    await page.getByRole("button", { name: "示例会话", exact: true }).click();
    await page.waitForFunction(() => window.liveSession);
    return page;
  }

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

  test("the launcher keeps three tools and approvals have just one interactive copy", async (t) => {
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
    assert.deepEqual(await tools.getByRole("button").allTextContents(), ["终端", "浏览器", "画布"]);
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

  test("a command follows new output until the reader scrolls up", async (t) => {
    const page = await chat(t);
    const update = (status, textOutput) => ({
      type: "tool_call_updated",
      toolCall: { toolCallId: "log", title: "pnpm build", kind: "execute", locations: [], status, textOutput },
    });
    await send(page, user("构建应用"), update("pending", ""));
    await page.getByRole("button", { name: /执行过程.*1 条命令/ }).click();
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
    await turn.getByRole("button", { name: /执行过程.*1 条命令/ }).click();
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
}
