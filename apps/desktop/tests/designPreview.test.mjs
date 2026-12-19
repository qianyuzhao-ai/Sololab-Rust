import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the development gallery loads the real theme, icons, and a demo for each registered control", async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());

  const { default: data, glyphs } = await server.ssrLoadModule("virtual:sololab-design");
  const { design, jobs, icons } = data;
  for (const key of Object.keys(design.colors.light)) assert.ok(jobs[key], key);
  for (const name of Object.keys(design.motion)) assert.ok(jobs[name], name);
  assert.ok(Object.keys(icons).length);
  for (const name of Object.keys(icons)) assert.ok(glyphs[name], name);

  const { metadata } = await server.ssrLoadModule("/src/kitchen-sink/Cell.tsx");
  const { Components } = await server.ssrLoadModule("/src/kitchen-sink/Components.tsx");
  const markup = renderToStaticMarkup(createElement(Components));
  const examples = Array.from(markup.matchAll(/data-example="([^"]+)"/g), ([, name]) => name);
  assert.ok(metadata.size);
  assert.deepEqual(examples.sort(), [...metadata.keys()].sort());
});
