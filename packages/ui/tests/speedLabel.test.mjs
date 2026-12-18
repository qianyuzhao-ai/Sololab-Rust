import assert from "node:assert/strict";
import test from "node:test";
import { speedDisplay } from "../src/components/prompt/speedLabel.ts";

test("Codex speed tiers map to concise Chinese labels and consumption hints", () => {
  assert.deepEqual(
    speedDisplay({
      value: "off",
      name: "Standard",
      description: "Default speed, normal usage",
    }),
    {
      label: "标准",
      menuLabel: "标准 · 常规用量",
      description: "默认速度，常规用量",
      accelerated: false,
    },
  );
  assert.deepEqual(
    speedDisplay({
      value: "fast",
      name: "Fast",
      description: "1.5x speed, increased usage",
    }),
    {
      label: "快速 1.5×",
      menuLabel: "快速 1.5× · 更高额度消耗",
      description: "1.5 倍速度，更高额度消耗",
      accelerated: true,
    },
  );
  assert.deepEqual(
    speedDisplay({
      value: "ultrafast",
      name: "Ultrafast",
      description: "The fastest available responses",
    }),
    {
      label: "极速",
      menuLabel: "极速 · 最快响应",
      description: "最快响应速度，更高额度消耗",
      accelerated: true,
    },
  );
});

test("unknown speed tiers preserve ACP names and descriptions", () => {
  assert.deepEqual(
    speedDisplay({
      value: "turbo",
      name: "Turbo",
      description: "2x speed",
    }),
    {
      label: "Turbo",
      menuLabel: "Turbo · 2x speed",
      description: "2x speed",
      accelerated: true,
    },
  );
});
