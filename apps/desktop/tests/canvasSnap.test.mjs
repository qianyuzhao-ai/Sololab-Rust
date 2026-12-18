import test from "node:test";
import assert from "node:assert/strict";
import { frameMove } from "../src/views/canvas/canvasSnap.ts";

const a = { id: "a", x: 0, y: 0, width: 100, height: 100 };
const b = { ...a, id: "b", x: 200, y: 200 };

test("edge snapping uses screen pixels at every zoom", () => {
  for (const zoom of [0.25, 1, 4]) {
    const move = gap => frameMove([a, b], ["a"], { x: 100 * zoom - gap, y: 200 * zoom + gap }, zoom, false, false);
    assert.deepEqual(move(5).frames[0], { ...a, x: 100, y: 200 });
    assert.equal(move(5).guides.length, 2);
    assert.equal(move(6).guides.length, 0);
  }
});

test("center snap moves a selection as one unit, excluding its members", () => {
  const c = { ...a, id: "c", x: 150 };
  const result = frameMove([a, b, c], ["a", "c"], { x: 122, y: 32 }, 1, false, false);
  assert.deepEqual(result.frames.map(f => f.x), [125, 200, 275]);
  assert.deepEqual(result.guides, [{ x1: 250, x2: 250, y1: 32, y2: 300 }]);
  assert.equal(frameMove([a, c], ["a", "c"], { x: 4, y: 3 }, 1, false, false).guides.length, 0);
});

test("axis locking, bypass and a snap back to origin avoid unintended edits", () => {
  const target = { ...b, y: 3 };
  const drag = (dx, lock, bypass) => frameMove([a, target], ["a"], { x: dx, y: 2 }, 1, lock, bypass);
  assert.deepEqual(drag(97, true, false).frames[0], { ...a, x: 100 });
  assert.deepEqual(drag(97, false, true).frames[0], { ...a, x: 97, y: 2 });
  assert.equal(drag(97, false, true).guides.length, 0);
  assert.equal(frameMove([a, { ...b, x: 0 }], ["a"], { x: 4, y: 0 }, 1, false, false).changed, false);
});
