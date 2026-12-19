import assert from "node:assert/strict";
import test from "node:test";
import {
  anchorTargets, defaultStyle, drawFigure, drawingPath, figureAt, followTargets, offsetSelection, penStroke, resizeDrawing, snapArrow,
  validateDrawings, worldPoint,
} from "../src/views/canvas/drawing.ts";
import { appendPages, chatPrompt, defaultPage, fit, resizeFrame } from "../src/views/canvas/model.ts";
import { frameMove } from "../src/views/canvas/canvasSnap.ts";

const style = { ...defaultStyle, color: "purple", filled: true };
const a = { x: 130, y: 20 };
const b = { x: -10, y: -40 };

test("dragging an HTML corner keeps CSS pixels integral and the opposite corner anchored even at limits", () => {
  const page = { ...defaultPage, width: 200, height: 400, id: "page", x: 315, y: -70 };
  assert.equal(resizeFrame(page, "se", { x: 0.1, y: 0.3 }, false), page);
  assert.deepEqual(resizeFrame(page, "nw", { x: -0.6, y: -14.7 }, false),
    { ...page, width: 201, height: 415, x: 314, y: -85 });
  assert.deepEqual(resizeFrame(page, "sw", { x: 500, y: -400 }, true),
    { ...page, width: 100, height: 200, x: 415 });
  assert.deepEqual(resizeFrame(page, "ne", { x: 5000, y: 20 }, true),
    { ...page, width: 2048, height: 4096, y: -3766 });
});

test("reverse drags, Shift constraints and resizing keep the opposite point fixed", () => {
  const square = drawFigure("rectangle", a, b, true, style, "box");
  assert.deepEqual(square, { ...style, id: "box", kind: "rectangle", x: -10, y: -120, width: 140, height: 140 });
  const bigger = resizeDrawing(square, "sw", { x: -50, y: 20 }, true);
  assert.deepEqual(bigger, { ...square, x: -60, width: 190, height: 190 });
  const line = drawFigure("line", a, { x: 5, y: 17 }, true, style, "line");
  assert.deepEqual(line.points, [[125, 0], [0, 0]]);
  const arrow = drawFigure("arrow", a, b, false, style, "arrow");
  assert.deepEqual(arrow.points, [[140, 60], [0, 0]]);
  const reversed = resizeDrawing(arrow, "end", { x: 160, y: 60 }, false);
  assert.deepEqual(reversed.points, [[0, 0], [20, 0]]);
  assert.equal(reversed.x, a.x);
  assert.equal(reversed.y, a.y);
  for (const drawing of [square, bigger, arrow, line, reversed]) {
    validateDrawings([drawing], []);
    assert.doesNotMatch(drawingPath(drawing), /NaN|Infinity|undefined/);
  }
});

test("hit testing hollow figures uses shape boundaries and stacking order", () => {
  const ellipse = drawFigure("ellipse", b, a, false, defaultStyle, "ellipse");
  const diamond = drawFigure("diamond", b, a, false, defaultStyle, "diamond");
  const drawings = [ellipse, diamond];
  assert.equal(figureAt(drawings, { x: 60, y: -10 }), diamond);
  assert.equal(figureAt(drawings, { x: 18, y: -30 }), ellipse);
  assert.equal(figureAt(drawings, a), undefined);
});

test("a pen tap, a vertical mark and a freehand stroke remain finite through zoom and resizing", () => {
  const line = penStroke([a, { ...a, y: 45 }], style, "vertical");
  const tap = penStroke([a], style, "tap");
  const stroke = penStroke([a, b, { x: -55, y: 35 }], style, "stroke");
  const resized = resizeDrawing(stroke, "se", { x: 185, y: 75 }, false);
  assert.deepEqual(resized.points, [[370, 120], [90, 0], [0, 150]]);
  assert.match(drawingPath(resized), /Q/);
  for (const item of [tap, line, stroke, resized]) {
    const view = fit([item], { width: 300, height: 500 });
    const point = worldPoint({ x: item.x * view.zoom + view.x, y: item.y * view.zoom + view.y }, view);
    assert.ok(Math.hypot(item.x - point.x, item.y - point.y) < 1e-8);
    validateDrawings([resizeDrawing(item, "nw", a, false)], []);
  }
});

test("moving and duplicating mixed selections preserves geometry and redirects only copied prototype links", () => {
  const mark = drawFigure("arrow", a, b, false, style, "arrow");
  const frames = appendPages([], [{ ...defaultPage, shareId: "group" }, defaultPage, defaultPage], [mark]);
  assert.ok(frames[0].x > mark.x + mark.width);
  frames[0].links = frames.slice(1).map((target) => ({ selector: "a", trigger: "click", transition: "fade", target: target.id }));
  const ids = [frames[0].id, frames[1].id, mark.id];
  const moved = frameMove([...frames, mark], ids, { x: 20, y: -40 }, 2, false, true);
  assert.equal(moved.frames[0].x, frames[0].x + 10);
  assert.equal(moved.frames[3].y, mark.y - 20);
  assert.equal(moved.frames[2], frames[2]);
  const { scene, selection } = offsetSelection({ frames, drawings: [mark] }, ids, { x: 10, y: -20 }, true);
  assert.equal(scene.frames[3].shareId, undefined);
  assert.equal(scene.frames[3].links[0].target, scene.frames[4].id);
  assert.equal(scene.frames[3].links[1].target, frames[2].id);
  assert.deepEqual(scene.drawings[1].points, mark.points);
  assert.deepEqual(new Set(selection), new Set([scene.frames[3].id, scene.frames[4].id, scene.drawings[1].id]));
  assert.ok(selection.every((id) => !ids.includes(id)));
});

test("a sketch draft includes labels and sampled paths without embedding internal item IDs", () => {
  const mark = penStroke(Array.from({ length: 500 }, (_, x) => ({ x, y: x * 2 })), style, "private-id");
  const shape = { ...drawFigure("rectangle", a, b, false, style, "shape-id"), text: "登录", extra: "not-visible" };
  const prompt = chatPrompt(undefined, [mark, shape]);
  assert.doesNotMatch(prompt, /private-id|shape-id|not-visible/);
  const data = JSON.parse(prompt.split("\n")[2]);
  assert.equal(data[1].text, shape.text);
  assert.equal(data[0].points.length, 64);
  assert.deepEqual(data[0].points.at(-1), [499, 998]);
  assert.equal(mark.points.length, 500);
});

test("arrows follow shapes and HTML, snap at screen distance and detach without moving on target deletion", () => {
  const box = drawFigure("rectangle", { x: -100, y: 0 }, { x: 0, y: 100 }, false, style, "box");
  const frame = { ...defaultPage, id: "page", x: 200, y: 0, height: 100 };
  const targets = anchorTargets([box, frame]);
  const make = (gap) => drawFigure("arrow", { x: gap, y: 50 }, { x: 200 - gap, y: 50 }, false, style, "link");
  for (const zoom of [0.25, 1, 4]) {
    const raw = make(10 / zoom);
    const arrow = snapArrow(raw, targets, zoom, false);
    assert.deepEqual(arrow.from, { target: box.id, side: "right" });
    assert.deepEqual(arrow.to, { target: frame.id, side: "left" });
    assert.equal(arrow.width, 200);
    assert.equal(snapArrow(raw, targets, zoom, true).from, undefined);
    assert.equal(snapArrow(make(11 / zoom), targets, zoom, false).to, undefined);
    assert.ok(!chatPrompt(undefined, [arrow]).includes("target"));
    const moved = followTargets({ frames: [{ ...frame, x: 250 }], drawings: [{ ...box, y: 30 }, arrow] });
    const next = moved.drawings[1];
    assert.deepEqual(next.points, [[0, 30], [250, 0]]);
    const deleted = followTargets({ ...moved, frames: [] }).drawings[1];
    assert.equal(deleted.to, undefined);
    assert.deepEqual(deleted.points, next.points);
    assert.deepEqual(deleted.from, arrow.from);
    const copy = offsetSelection(moved, [box.id, frame.id, arrow.id], { x: 20, y: 0 }, true);
    const copiedArrow = copy.scene.drawings.at(-1);
    assert.equal(copiedArrow.from.target, copy.scene.drawings[2].id);
    assert.equal(copiedArrow.to.target, copy.scene.frames[1].id);
    const loose = followTargets(moved, [next.id]).drawings[1];
    assert.equal(loose.from, undefined);
    assert.equal(loose.to, undefined);
  }
});
