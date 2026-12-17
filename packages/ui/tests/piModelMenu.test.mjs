import assert from "node:assert/strict";
import test from "node:test";
import { piModelMenu } from "../src/components/prompt/piModelMenu.ts";

test("Pi nests CLI thinking levels under models and selects the original ID pair", () => {
  const selected = [];
  const items = piModelMenu(
    [
      { modelId: "p/one", name: "One" },
      { modelId: "p/two", name: "Two" },
    ],
    ["off", "high", "max"].map((id) => ({ id, name: "Thinking: " + id })),
    "p/one",
    "high",
    "p/two",
    (...ids) => selected.push(ids),
  );
  assert.deepEqual(items.map((item) => item.label), ["One · high", "Two · 默认"]);
  assert.deepEqual(items[0].children.map((item) => item.label), ["off", "high", "max"]);
  assert.deepEqual(items.flatMap((item) => item.children.map((level) => level.checked)),
    [false, true, false, false, false, false]);
  items[1].children[2].action();
  items[0].children[0].action();
  assert.deepEqual(selected, [["p/two", "max"], ["p/one", "off"]]);
});
