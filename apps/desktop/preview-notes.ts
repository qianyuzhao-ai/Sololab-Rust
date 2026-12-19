import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Plugin } from "vite";

// Browser development uses an isolated, temporary SQLite library through the real Rust store.
// Start on first use only. Tauri invokes the host directly and never calls this endpoint.
function start(library: "notes" | "memory") {
  const child = spawn("cargo", ["run", "--quiet", "-p", "sololab-storage", "--example", "notes_preview", "--", library], {
    stdio: ["pipe", "pipe", "inherit"],
    cwd: import.meta.dirname,
  });
  const replies: Array<(result: string) => void> = [];
  const failure = JSON.stringify({ error: "临时数据库已断开，请重启开发服务器。" });
  let stopped = false;
  function stop() {
    stopped = true;
    for (const reply of replies.splice(0)) reply(failure);
  }
  child.on("error", stop);
  child.stdin.on("error", stop);
  child.on("close", stop);
  createInterface({ input: child.stdout }).on("line", line => replies.shift()?.(line));
  return {
    close: () => child.stdin.end(),
    request: (data: string, reply: (result: string) => void) => {
      if (stopped) return reply(failure);
      replies.push(reply);
      child.stdin.write(data + "\n");
    },
  };
}

export function previewNotes(): Plugin {
  return {
    name: "sololab-notes-preview",
    apply: "serve",
    configureServer(server) {
      for (const library of ["notes", "memory"] as const) {
        let bridge: ReturnType<typeof start> | undefined;
        server.httpServer?.once("close", () => bridge?.close());
        server.middlewares.use(`/__${library}`, async (req, res) => {
          const host = req.headers.host ?? "";
          if (req.method !== "POST" || !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host)
            || req.headers.origin !== "http://" + host || req.headers["x-sololab-preview"] !== library) {
            res.writeHead(403).end();
            return;
          }
          try {
            let body = "";
            req.setEncoding("utf8");
            for await (const chunk of req) {
              body += chunk;
              if (body.length > 12 * 1024 * 1024) return void res.writeHead(413).end();
            }
            const line = JSON.stringify(JSON.parse(body));
            bridge ??= start(library);
            bridge.request(line, result => {
              res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
              res.end(result);
            });
          } catch {
            res.writeHead(400).end();
          }
        });
      }
    },
  };
}
