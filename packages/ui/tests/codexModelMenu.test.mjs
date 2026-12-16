import assert from "node:assert/strict";
import test from "node:test";
import { codexModelMenu } from "../src/components/prompt/codexModelMenu.ts";

function menu(names, currentId) {
  const models = names.map((name, index) => ({ name, modelId: "id-" + index }));
  return codexModelMenu(models, currentId, (model, label) => ({
    label,
    checked: model.modelId === currentId,
    action: () => model.modelId,
  }));
}

test("shows the newest version of four families before older versions", () => {
  const items = menu([
    "6.2 Astra (low)",
    "6.2 Sol (high)",
    "6.10 Astra (medium)",
    "6.1 Terra (low)",
    "6.3 Astra (low)",
    "6.1 Sol (medium)",
    "6 Nova",
  ]);
  assert.deepEqual(
    items.map((item) => item?.label),
    ["6.10 Astra", "6.2 Sol", "6.1 Terra", "6 Nova", undefined, "更多"],
  );
  const older = items.at(-1).children;
  assert.deepEqual(
    older.map((item) => item.label),
    ["6.3 Astra", "6.2 Astra", "6.1 Sol"],
  );
  assert.equal(older[1].children[0].action(), "id-0");
  assert.equal(items[3].action(), "id-6");
});

test("effort choices preserve all ACP IDs and the current selection", () => {
  const levels = [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
    "ultra",
    "persistent",
  ];
  const items = menu(
    levels.map((level) => `6.3 Astra (${level})`),
    "id-1",
  );
  assert.equal(items.length, 1);
  assert.deepEqual(
    items[0].children.map((choice) => choice.label),
    levels,
  );
  for (const [index, choice] of items[0].children.entries()) {
    assert.equal(choice.checked, index === 1);
    assert.equal(choice.action(), "id-" + index);
  }
});

test("fills remaining slots with recent versions and skips empty submenus", () => {
  const names = ["6 Astra", "6.3 Astra", "6.1 Astra", "6.2 Astra", "5 Astra"];
  const items = menu(names);
  assert.deepEqual(
    items.slice(0, 4).map((item) => item.label),
    ["6.3 Astra", "6.2 Astra", "6.1 Astra", "6 Astra"],
  );
  assert.equal(items.at(-1).children[0].action(), "id-4");
  assert.equal(menu(names.slice(0, 4)).length, 4);
  assert.deepEqual(menu([]), []);
});
