import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    target: "safari16",
    // The lab only needs a few UI controls, not the editor and Markdown engines.
    rollupOptions: {
      treeshake: { moduleSideEffects: id => !id.includes("/packages/ui/src/components/") },
    },
  },
});
