import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Plugin } from "vite";

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    mdash: "—", ndash: "–", hellip: "…", middot: "·",
  };
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    const lower = code.toLowerCase();
    if (lower in named) return named[lower];
    if (lower.startsWith("#x")) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (lower.startsWith("#")) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return match;
  });
}

async function fetchPreviewLinkMeta(rawUrl: string) {
  const fallback = { url: rawUrl.trim(), title: null as string | null, siteName: null as string | null };
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return fallback;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback;
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
    host === "::1" || host === "[::1]"
  ) {
    return fallback;
  }
  try {
    const res = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(4000),
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok) return fallback;
    const html = (await res.text()).slice(0, 128 * 1024);
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const ogTitle = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["'][^>]*>/i)
      ?? html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["'][^>]*>/i);
    const siteMatch = html.match(/<meta\b[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["'][^>]*>/i)
      ?? html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:site_name["'][^>]*>/i);
    const clean = (s?: string) => {
      if (!s) return null;
      const text = decodeEntities(s).replace(/\s+/g, " ").trim().slice(0, 200);
      return text || null;
    };
    return {
      url: parsed.toString(),
      title: clean(titleMatch?.[1]) ?? clean(ogTitle?.[1]),
      siteName: clean(siteMatch?.[1]),
    };
  } catch {
    return fallback;
  }
}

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
            const parsed = JSON.parse(body);
            if (library === "notes" && parsed?.kind === "fetchLinkMeta" && typeof parsed?.url === "string") {
              const data = await fetchPreviewLinkMeta(parsed.url);
              res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
              res.end(JSON.stringify({ data }));
              return;
            }
            const line = JSON.stringify(parsed);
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
