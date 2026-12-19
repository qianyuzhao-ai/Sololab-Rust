import { defineConfig } from "vite";
import { previewData } from "./preview-data";
import { previewNotes } from "./preview-notes";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig(({ isPreview }) => ({
  // Static preview must not rewrite a missing development route to index.html.
  appType: isPreview ? "mpa" : "spa",
  plugins: [react(), tailwindcss(), previewData(), previewNotes()],
  optimizeDeps: { include: ["@blocknote/core", "@blocknote/react", "@blocknote/ariakit"] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
