import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isPageTree, migratePages, seed } from "./library.mjs";
import { agentContext } from "./mentions.mjs";

// Single-user experiment. The production host and the user's project files are never opened.
export function openLibrary(memory = false) {
  const dir = join(homedir(), ".sololab-notes-prototype");
  if (!memory) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(memory ? ":memory:" : join(dir, "library.sqlite"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS library (
      id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL, pages TEXT
    );
    INSERT OR IGNORE INTO library VALUES (1, 0, NULL);
  `);
  const read = db.prepare("SELECT revision, pages FROM library WHERE id=1");
  const save = db.prepare("UPDATE library SET pages=?, revision=revision+1 WHERE id=1 AND revision=?");
  let snapshot;
  let lastContext;
  function library() {
    const { revision, pages } = read.get();
    if (snapshot?.revision !== revision)
      snapshot = { revision, pages: pages ? migratePages(JSON.parse(pages)) : seed() };
    return snapshot;
  }

  async function handle(req, res) {
    const reply = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(value));
    };
    const origin = "http://" + req.headers.host;
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host) || req.headers["x-notes-prototype"] !== "1"
      || (req.headers.origin && req.headers.origin !== origin)) return reply(403, {});
    try {
      const context = req.url === "/agent/context";
      if (!context && req.url !== "/library") return reply(404, {});
      if (req.method === "GET") return reply(200, context ? lastContext ?? null : library());
      if (req.method !== (context ? "POST" : "PUT")) return reply(405, {});
      let body = "";
      req.setEncoding("utf8");
      for await (const piece of req) {
        body += piece;
        if (body.length > 8 * 1024 * 1024) return reply(413, {});
      }
      const { revision, pages, parts } = JSON.parse(body) ?? {};
      if (context) {
        if (!Array.isArray(parts) || !parts.length || !parts.every(part =>
          typeof part === "string" || typeof part?.pageId === "string")) return reply(400, {});
        const current = library();
        if (revision !== current.revision) return reply(409, {});
        const message = agentContext(parts, current.pages, revision);
        if (!message) return reply(404, {});
        // Only the latest explicit submission is available to the local Agent.
        lastContext = message;
        return reply(200, { parts: message.parts });
      }
      if (!Number.isSafeInteger(revision) || !Array.isArray(pages) || !pages.length ||
        !pages.every(p => p && typeof p.id === "string" && typeof p.title === "string" &&
          Array.isArray(p.tags) && Array.isArray(p.blocks))) return reply(400, {});
      const next = migratePages(pages);
      if (!isPageTree(next)) return reply(400, {});
      if (!save.run(JSON.stringify(next), revision).changes) return reply(409, {});
      return reply(200, { revision: revision + 1 });
    } catch (error) {
      reply(error instanceof SyntaxError ? 400 : 500, {});
    }
  }

  return { handle, close: () => db.close() };
}
