import assert from "node:assert/strict";
import test from "node:test";
import { browserAddress } from "../src/bridge/browserAddress.ts";
import { mergeTitles, newPopup, verificationPage } from "../src/views/browserSync.ts";

const page = { id: "a", title: "Rust", url: "https://example.org/rust", active: true };

test("late placeholders cannot replace a document title or transfer it across pages", () => {
  const placeholder = { ...page, title: "example.org/rust" };
  assert.equal(mergeTitles([page], [placeholder])[0].title, "Rust");
  const next = { ...placeholder, title: "example.org", url: "https://example.org/docs" };
  assert.deepEqual(mergeTitles([page], [next]), [next]);
  assert.equal(mergeTitles([page], [{ ...placeholder, id: "b" }])[0].title, placeholder.title);
});

test("only recent foreground clicks can focus a new tab from the same source", () => {
  const intent = { source: "a", known: new Set(["a"]), expires: 100, focus: true };
  const popup = { ...page, id: "b", active: false };
  assert.equal(newPopup(intent, [page, popup], 50), popup);
  const last = { ...popup, id: "c" };
  assert.equal(newPopup(intent, [page, popup, last], 50), last);
  assert.equal(newPopup(intent, [page], 50), undefined);
  assert.equal(newPopup(intent, [page, popup], 101), undefined);
  assert.equal(newPopup({ ...intent, focus: false }, [page, popup], 50), undefined);
  assert.equal(newPopup(intent, [{ ...page, active: false }, popup], 50), undefined);
});

test("search engines encode queries while preserving direct navigation", () => {
  for (const [engine, host, key] of [
    ["Google", "www.google.com", "q"], ["百度", "www.baidu.com", "wd"],
    ["Bing", "www.bing.com", "q"], ["DuckDuckGo", "duckduckgo.com", "q"],
  ]) {
    const query = "Rust & 中文+";
    const url = new URL(browserAddress(query, engine));
    assert.equal(url.hostname, host);
    assert.equal(url.searchParams.get(key), query);
    assert.equal(browserAddress("localhost:1420", engine), "http://localhost:1420/");
  }
  assert.throws(() => browserAddress("javascript: alert(1)", "Google"));
  assert.throws(() => browserAddress("https://user:pass@example.org/a b", "Google"));
});

test("verification notices are limited to known challenge URLs", () => {
  assert.ok(verificationPage("https://www.google.com/sorry/index"));
  assert.ok(verificationPage("https://wappass.baidu.com/static/captcha"));
  assert.ok(!verificationPage("https://notgoogle.com/sorry/index"));
  assert.ok(!verificationPage("https://www.google.com/search?q=rust"));
});
