import assert from "node:assert/strict";
import test from "node:test";
import {
  guardWindowDragDrop,
  hasDraggedFiles,
  installDragDropGuard,
  isTextDropTarget,
} from "../src/dragDropGuard.ts";

function dragEvent(type, { target = { tagName: "DIV" }, dataTransfer = null, defaultPrevented = false } = {}) {
  let prevented = defaultPrevented;
  return {
    type,
    target,
    dataTransfer,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault() {
      prevented = true;
    },
  };
}

test("blocks unhandled file dragover and drop anywhere in the window", () => {
  const dragover = dragEvent("dragover", {
    target: { tagName: "DIV" },
    dataTransfer: { types: ["Files"], files: [], dropEffect: "copy" },
  });
  assert.equal(guardWindowDragDrop(dragover), true);
  assert.equal(dragover.defaultPrevented, true);
  assert.equal(dragover.dataTransfer.dropEffect, "none");

  const dropOnTextInput = dragEvent("drop", {
    target: { tagName: "INPUT", type: "text", disabled: false, readOnly: false },
    dataTransfer: { types: ["Files"], files: [{ name: "clip.mp4" }] },
  });
  assert.equal(guardWindowDragDrop(dropOnTextInput), true);
  assert.equal(dropOnTextInput.defaultPrevented, true);

  const dropByItems = dragEvent("drop", {
    target: { tagName: "DIV", isContentEditable: true },
    dataTransfer: { types: [], files: [], items: [{ kind: "file" }] },
  });
  assert.equal(guardWindowDragDrop(dropByItems), true);
  assert.equal(dropByItems.defaultPrevented, true);
});

test("leaves events already handled by drop targets untouched", () => {
  const handled = dragEvent("dragover", {
    target: { tagName: "DIV" },
    dataTransfer: { types: ["Files"], files: [], dropEffect: "copy" },
    defaultPrevented: true,
  });
  assert.equal(guardWindowDragDrop(handled), false);
  assert.equal(handled.dataTransfer.dropEffect, "copy");
});

test("preserves native text drag-and-drop into editable controls while blocking non-editable drops", () => {
  const textTransfer = { types: ["text/plain"], files: [], items: [{ kind: "string" }], dropEffect: "copy" };
  assert.equal(hasDraggedFiles(textTransfer), false);

  const input = { tagName: "INPUT", type: "text", disabled: false, readOnly: false };
  const textarea = { tagName: "TEXTAREA", disabled: false, readOnly: false };
  const editableTextNode = { parentElement: { tagName: "DIV", isContentEditable: true } };
  const disabledInput = { tagName: "INPUT", type: "text", disabled: true, readOnly: false };
  const button = { tagName: "INPUT", type: "button" };

  assert.equal(isTextDropTarget(input), true);
  assert.equal(isTextDropTarget(textarea), true);
  assert.equal(isTextDropTarget(editableTextNode), true);
  assert.equal(isTextDropTarget(disabledInput), false);
  assert.equal(isTextDropTarget(button), false);

  const textOnInput = dragEvent("drop", { target: input, dataTransfer: textTransfer });
  assert.equal(guardWindowDragDrop(textOnInput), false);
  assert.equal(textOnInput.defaultPrevented, false);

  const linkOnSidebar = dragEvent("drop", {
    target: { tagName: "ASIDE" },
    dataTransfer: { types: ["text/uri-list"], files: [] },
  });
  assert.equal(guardWindowDragDrop(linkOnSidebar), true);
  assert.equal(linkOnSidebar.defaultPrevented, true);
});

test("installDragDropGuard wires and cleans up window dragover and drop listeners", () => {
  const listeners = new Map();
  const fakeWindow = {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
  };

  const dispose = installDragDropGuard(fakeWindow);
  assert.deepEqual([...listeners.keys()].sort(), ["dragover", "drop"]);

  const event = dragEvent("drop", {
    target: { tagName: "MAIN" },
    dataTransfer: { types: ["Files"], files: [{ name: "photo.png" }] },
  });
  listeners.get("drop")(event);
  assert.equal(event.defaultPrevented, true);

  dispose();
  assert.equal(listeners.size, 0);
});
