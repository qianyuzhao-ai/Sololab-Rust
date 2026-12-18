import assert from "node:assert/strict";
import test from "node:test";
import {
  appendPages, chatPrompt, defaultPage, fit, previewDocument, readFrames, replyPages, zoomAt,
} from "../src/views/canvas/model.ts";

test("zoom keeps the pointer over the same world point, even at scale limits", () => {
  const camera = { x: -140, y: 32, zoom: 0.5 };
  const point = { x: 110, y: 182 };
  for (const scale of [0, 1.25, 80]) {
    const next = zoomAt(camera, point, scale);
    assert.ok(next.zoom > 0 && next.zoom <= 4);
    assert.equal(next.x + 500 * next.zoom, point.x);
    assert.equal(next.y + 300 * next.zoom, point.y);
  }
});

test("new pages and copies have unique identities and fit with negative coordinates", () => {
  const first = appendPages([], [defaultPage])[0];
  first.x = -400;
  first.y = -100;
  const frames = appendPages([first], [first, { ...defaultPage, width: 1280 }]);
  assert.equal(new Set(frames.map((item) => item.id)).size, 3);
  assert.ok(frames[1].x > first.x + first.width);
  const size = { width: 320, height: 600 };
  const view = fit(frames, size);
  for (const item of frames) {
    assert.ok(view.x + view.zoom * item.x >= 0);
    assert.ok(view.y + view.zoom * item.y >= 0);
    assert.ok(view.x + view.zoom * (item.x + item.width) <= size.width);
    assert.ok(view.y + view.zoom * (item.y + item.height) <= size.height);
  }
});

test("only the current completed assistant reply contributes HTML", () => {
  const block = "```html\n<title>A</title>\n```";
  const response = { kind: "assistant", text: block };
  const turn = [response, { kind: "user", text: block }, { kind: "thought", text: block }];
  assert.deepEqual(replyPages(turn), []);
  assert.deepEqual(replyPages([...turn, { ...response, streaming: true }]), []);
  assert.deepEqual(replyPages([...turn, { ...response, stopped: true }]), []);
  const pages = replyPages([...turn, response, {
    kind: "assistant", text: "~~~HTML\r\n<title>B</title>\r\n~~~\n```html\nunfinished",
  }]);
  assert.deepEqual(pages.map((item) => item.name), ["A", "B"]);
  assert.equal(pages[1].html, "<title>B</title>");
});

test("the chat draft preserves inline backticks and source, without preview policies", () => {
  const html = "<p>```</p>";
  const prompt = chatPrompt({ ...defaultPage, html });
  assert.ok(prompt.includes("````html\n" + html + "\n````"));
  assert.ok(!prompt.includes("Content-Security-Policy"));
  assert.match(previewDocument(html, false), /script-src 'none'/);
  assert.match(previewDocument(html, true), /script-src 'unsafe-inline'/);
});

test("storage round trips valid pages and rejects malformed data or duplicate IDs", () => {
  const frames = appendPages([], [defaultPage]);
  const stored = (items) => JSON.stringify({ version: 1, frames: items });
  assert.deepEqual(readFrames(null), []);
  assert.deepEqual(readFrames(stored(frames)), frames);
  assert.throws(() => readFrames(stored([...frames, ...frames])));
  assert.throws(() => readFrames(stored([{ ...frames[0], width: -10 }])));
  assert.throws(() => readFrames('{"version":2,"frames":[]}'));
  assert.throws(() => readFrames("bad data"));
});
