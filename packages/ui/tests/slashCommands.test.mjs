import assert from "node:assert/strict";
import test from "node:test";
import { slashGroups } from "../src/components/prompt/slashCommands.ts";

const commands = [
  ...Array.from({ length: 10 }, (_, i) => ({ name: "extra-" + i })),
  { name: "$design", description: "设计界面" },
  { name: "skill:design-system", inputHint: "component" },
  { name: "compact" }, { name: "/compact" }, { name: "skills" },
];

test("slash groups expose every unique command and put compaction first", () => {
  const groups = slashGroups(commands, "");
  assert.deepEqual(groups.map(g => g.items.length), [2, 2, 10]);
  assert.equal(groups[0].items[0].label, "/compact");
  assert.equal(slashGroups(commands, "压缩")[0].items[0].label, "/compact");
  assert.deepEqual(slashGroups([], "compact"), []);
});

test("skill lookup preserves provider syntax and ranks exact names over descriptions", () => {
  const first = q => slashGroups([{ name: "other", description: "design" }, ...commands], q)[0].items[0];
  assert.equal(first("DESIGN").label, "$design");
  assert.equal(first("界面").label, "$design");
  assert.equal(first("component").label, "/skill:design-system");
  assert.equal(first("skills").label, "/skills");
});
