import test from "node:test";
import assert from "node:assert/strict";
import { edgeSpeed, recenter, wheelScale } from "../src/views/canvas/cameraMath.ts";
import { zoomAt } from "../src/views/canvas/model.ts";

test("wheel steps are bounded, reversible and anchored under the pointer", () => {
  const start = { x: 12, y: -80, zoom: 0.8 };
  const point = { x: 230, y: 74 };
  for (const pixels of [0.5, 5, 40, 100, 1200]) {
    const scale = wheelScale(-pixels);
    assert.ok(scale > 1 && scale <= 1.2);
    const next = zoomAt(start, point, start.zoom * scale);
    const back = zoomAt(next, point, next.zoom * wheelScale(pixels));
    for (const axis of ["x", "y"]) {
      assert.ok(Math.abs((point[axis] - next[axis]) / next.zoom - (point[axis] - start[axis]) / start.zoom) < 1e-8);
      assert.ok(Math.abs(back[axis] - start[axis]) < 1e-8);
    }
  }
  assert.ok(wheelScale(-1) < wheelScale(-2));
});

test("edge pan accelerates near either edge and stays bounded outside the viewport", () => {
  assert.equal(edgeSpeed(48, 600), 0);
  assert.equal(edgeSpeed(300, 600), 0);
  assert.ok(edgeSpeed(5, 600) > edgeSpeed(30, 600));
  assert.equal(edgeSpeed(5, 600), -edgeSpeed(595, 600));
  assert.equal(edgeSpeed(-100, 600), edgeSpeed(0, 600));
  assert.equal(edgeSpeed(10, 20), 0);
});

test("restoring a view after resizing preserves its world center and zoom", () => {
  const camera = { x: -180, y: 90, zoom: 0.37 };
  const before = { width: 840, height: 640 };
  const after = { width: 420, height: 720 };
  const restored = recenter(camera, before, after);
  assert.deepEqual(restored, { x: -390, y: 130, zoom: 0.37 });
  assert.deepEqual(recenter(restored, after, before), camera);
});
