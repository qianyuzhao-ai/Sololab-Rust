import assert from "node:assert/strict";
import test from "node:test";
import { modeLabel } from "../src/components/prompt/modeLabel.ts";

test("Codex permission names use short Chinese labels", () => {
  assert.deepEqual(
    ["Read-only", "Workspace access", "Auto review", "Full access"].map(modeLabel),
    ["只读", "工作区读写", "自动审核", "完全访问"],
  );
});

test("agy and Grok modes keep distinct names even when IDs coincide", () => {
  assert.deepEqual(
    ["Default", "Accept edits", "Auto", "Plan", "Agent", "Ask"].map(modeLabel),
    ["默认权限", "自动接受编辑", "自动审批", "计划模式", "智能体模式", "问答模式"],
  );
  assert.equal(modeLabel("Custom policy"), "Custom policy");
});
