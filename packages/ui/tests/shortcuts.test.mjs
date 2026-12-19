import test from "node:test";
import assert from "node:assert/strict";
import { binding, bindingProblem, keyCombo, matchesKey, shortcutIds } from "../src/shortcuts.ts";

test("defaults respect context and candidate selection takes priority over send", () => {
  for (const id of shortcutIds) assert.equal(bindingProblem(id, binding(id)), undefined, id);
  assert.equal(binding("send"), binding("choose"));
  assert.equal(binding("visit"), binding("next"));
  assert.match(bindingProblem("send", "Shift+Enter"), /插入换行/);
});

test("physical keys match Option characters and both primary modifier defaults", () => {
  assert.equal(keyCombo({ code: "KeyD", key: "∂", ctrlKey: true, altKey: true }), "Control+Alt+KeyD");
  assert.ok(matchesKey("find", { code: "KeyF", metaKey: true }));
  assert.ok(matchesKey("find", { code: "KeyF", ctrlKey: true }));
  assert.ok(!matchesKey("find", { code: "KeyF", ctrlKey: true, shiftKey: true }));
  assert.ok(matchesKey("toggleSidebar", { code: "BracketLeft", metaKey: true }));
  assert.ok(matchesKey("toggleSidebar", { code: "BracketLeft", ctrlKey: true }));
  assert.ok(!matchesKey("toggleSidebar", { code: "BracketLeft", metaKey: true, shiftKey: true }));
  assert.ok(matchesKey("toggleInspector", { code: "BracketRight", metaKey: true }));
  assert.ok(matchesKey("toggleInspector", { code: "BracketRight", ctrlKey: true }));
  assert.ok(!matchesKey("toggleInspector", { code: "BracketRight", metaKey: true, shiftKey: true }));
  assert.ok(matchesKey("sendAlternate", { code: "Enter", metaKey: true }));
  assert.ok(matchesKey("sendAlternate", { code: "Enter", ctrlKey: true }));
  assert.ok(!matchesKey("sendAlternate", { code: "Enter" }));
  assert.ok(!matchesKey("sendAlternate", { code: "Enter", shiftKey: true }));
  assert.ok(matchesKey("captureNote", { code: "KeyJ", shiftKey: true, metaKey: true }));
  assert.ok(matchesKey("captureNote", { code: "KeyJ", shiftKey: true, ctrlKey: true }));
  assert.ok(!matchesKey("captureNote", { code: "KeyJ", metaKey: true }));
  assert.match(bindingProblem("send", "Shift+Meta+KeyJ"), /快速捕获/);
});

test("global conflicts include aliases and previously customized actions", () => {
  assert.match(bindingProblem("dictate", "Control+KeyF"), /查找消息/);
  assert.match(bindingProblem("dictate", "Meta+KeyF"), /查找消息/);
  assert.match(bindingProblem("dictate", "Meta+BracketLeft"), /切换左侧栏/);
  assert.match(bindingProblem("toggleSidebar", "Meta+BracketRight"), /切换右侧栏/);
  assert.match(bindingProblem("toggleSidebar", "Enter"), /搭配/);
  assert.match(bindingProblem("screenshot", "Control+Alt+KeyD"), /全局听写/);
  assert.match(bindingProblem("dictate", "Control+Alt+KeyA"), /开始截屏/);
  assert.match(bindingProblem("send", "Control+KeyJ", { dictate: "Control+KeyJ" }), /全局听写/);
  assert.match(bindingProblem("send", "Meta+Enter"), /切换发送方式/);
  assert.match(bindingProblem("sendAlternate", "Enter"), /发送消息/);
  assert.match(bindingProblem("newline", "KeyA"), /搭配/);
  assert.match(bindingProblem("send", "Meta+KeyV"), /系统/);
});
