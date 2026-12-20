import assert from "node:assert/strict";
import test from "node:test";
import { browserAddress } from "../src/bridge/browserAddress.ts";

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
