import assert from "node:assert/strict";
import test from "node:test";
import { resolveSpeedToggle } from "../src/components/prompt/speedLabel.ts";

const codexOptions = [
  { value: "off", name: "Standard", description: "Default speed, normal usage" },
  { value: "fast", name: "Fast", description: "1.5x speed, increased usage" },
];

test("toggles between standard and fast 1.5x with clear tooltip copy", () => {
  assert.deepEqual(resolveSpeedToggle(codexOptions, "off"), {
    active: false,
    nextValue: "fast",
    ariaLabel: "开启快速模式 (1.5×)",
    tooltipTitle: "快速模式 (1.5×)",
    tooltipDescription: "1.5 倍响应速度，消耗更多额度 · 点击开启",
  });

  assert.deepEqual(resolveSpeedToggle(codexOptions, "fast"), {
    active: true,
    nextValue: "off",
    ariaLabel: "关闭快速模式 (1.5×)",
    tooltipTitle: "快速模式 (1.5×) · 已开启",
    tooltipDescription: "1.5 倍响应速度，消耗更多额度 · 点击关闭",
  });
});

test("hides toggle when fewer than two speed options are available", () => {
  assert.equal(resolveSpeedToggle([], "off"), null);
  assert.equal(resolveSpeedToggle([codexOptions[0]], "off"), null);
});
