import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { openLibrary } from "./server.mjs";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "notes-prototype",
      configureServer(server) {
        const library = openLibrary(process.env.NOTES_PROBE_MEMORY === "1");
        server.httpServer?.once("close", () => library.close());
        server.middlewares.use("/api", library.handle);
        // An ordinary index.html here would also be crawled by the desktop Vite server.
        const html = readFileSync(new URL("./index.html.template", import.meta.url), "utf8");
        server.middlewares.use(async (req, res, next) => {
          if (req.url?.split("?")[0] !== "/") return next();
          try {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(await server.transformIndexHtml("/index.html", html));
          } catch (error) { next(error); }
        });
      },
    },
  ],
  optimizeDeps: {
    entries: ["main.jsx"],
    // Prebundle these together so the message input and BlockNote share one ProseMirror model.
    include: ["model", "state", "view", "commands", "history", "keymap"].map(name => "@tiptap/pm/" + name),
  },
  resolve: { dedupe: ["react", "react-dom"] },
  server: {
    host: "127.0.0.1",
    port: 1437,
    strictPort: true,
    fs: { allow: [resolve(import.meta.dirname, "../../../..")] },
  },
});
