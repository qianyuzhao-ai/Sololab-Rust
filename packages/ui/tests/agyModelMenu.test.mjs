import assert from "node:assert/strict";
import test from "node:test";
import { groupAgyModels } from "../src/components/prompt/agyModelMenu.ts";

test("agy preserves family order and groups each model's own effort levels", () => {
  const models = [
    "Gemini 4 Neon (High)",
    "Gemini 4 Neon (XHigh)",
    "Gemini 4 Neon (Medium)",
    "Gemini 4 Carbon (Medium)",
    "Gemini 4 Hydrogen (High)",
    "Orchestrator (Carbon)",
    "Claude Opus 5.5 (High)",
    "Claude Sonnet 5.5 (Low)",
    "Claude Opus 5.5 (Medium)",
  ].map((name, i) => ({ name, modelId: String(i) }));
  const groups = groupAgyModels(models, "0");
  assert.deepEqual(
    groups.map((g) => g.name),
    [
      "Gemini 4 Neon",
      "Gemini 4 Carbon",
      "Gemini 4 Hydrogen",
      "Orchestrator",
      "Claude Opus 5.5",
      "Claude Sonnet 5.5",
    ],
  );
  assert.equal(groups[0].active, true);
  assert.equal(groups[0].detail, "High");
  assert.equal(groups[4].detail, "Medium");
  assert.deepEqual(
    groups[0].choices.map((c) => c.label),
    ["Medium", "High", "XHigh"],
  );
  assert.deepEqual(
    groups[4].choices.map((c) => c.model.modelId),
    ["8", "6"],
  );
});

test("Orchestrator offers its own ACP IDs, including unfamiliar variants", () => {
  const ids = [
    "gemini-pro-orchestrator-neon",
    "gemini-pro-orchestrator",
    "gemini-pro-orchestrator-argon",
    "other",
  ];
  const models = ["Neon", "Carbon", "Argon", "Other"].map((variant, i) => ({
    name: `Orchestrator (${variant})`,
    modelId: ids[i],
  }));
  const [group] = groupAgyModels(models, ids[2], ids[0]);
  assert.equal(group.detail, "Claude Opus 5.5");
  assert.deepEqual(
    group.choices.map((c) => c.label),
    ["Gemini 4 Neon", "Gemini 4 Carbon", "Claude Opus 5.5", "Other"],
  );
  assert.deepEqual(
    group.choices.map((c) => c.model.modelId),
    ids,
  );
});

test("standalone models retain non-effort suffixes", () => {
  const [item] = groupAgyModels([
    { name: "Model (Preview)", modelId: "preview" },
  ]);
  assert.equal(item.name, "Model (Preview)");
  assert.equal(item.detail, "");
  assert.deepEqual(groupAgyModels([]), []);
});
