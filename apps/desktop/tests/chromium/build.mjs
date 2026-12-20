// Dedicated frontend for the disposable workbench test bundle. The normal
// production build never imports this adapter or exposes the React controller.
import { fileURLToPath } from "node:url";
import { build, createServer } from "vite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const driver = {
  name: "workbench-smoke",
  enforce: "pre",
  transform(source, id) {
    if (!id.endsWith("/src/stores/workbenchStore.ts")) return;
    const marker = "const [state, dispatch] = useReducer(reducer, initialState);";
    const installed = "const installed = agents.filter((agent) => agent.acpReady);";
    if (!source.includes(marker) || !source.includes(installed)) throw Error("Workbench controller changed");
    return 'import { verify } from "../../tests/chromium/scenario.mjs";\n' +
      source.replace(installed,
        "const installed = agents.filter((agent) => agent.provider.custom === 'fixture');").replace(marker, marker + "\n  useEffect(() => { verify({state, dispatch, bridge, sendPrompt, newChat, options}); });");
  },
};

async function run(cmd, args, extra = {}) {
  const child = spawn(cmd, args, { stdio: "inherit", env: { ...process.env, ...extra } });
  const [exit, signal] = await once(child, "exit");
  if (exit !== 0) throw Error(cmd + " did not exit cleanly: " + (signal ?? exit));
}

if (process.argv.includes("--dev")) {
  // Test the actual Vite + unbundled Cargo launch path, including React
  // StrictMode. Leave the user's development server and dependency cache alone.
  if (process.argv.includes("--release")) throw Error("Choose --dev or --release");
  const server = await createServer({
    plugins: [driver],
    cacheDir: join(process.env.CARGO_TARGET_DIR, "../smoke/vite"),
    server: { host: "127.0.0.1", port: 0, strictPort: false, watch: null },
  });
  try {
    await server.listen();
    const devUrl = "http://127.0.0.1:" + server.httpServer.address().port;
    const target = process.argv.includes("--intel") ? ["--target", "x86_64-apple-darwin"] : [];
    await run("cargo", ["build", "-p", "sololab-desktop", "--features", "chromium-smoke", ...target], {
      TAURI_CONFIG: JSON.stringify({ identifier: "com.sololab.chromium-smoke", build: { devUrl } }),
    });
    await run(process.execPath, ["tests/chromium/verify.mjs", ...process.argv.slice(2)]);
  } finally {
    await server.close();
  }
} else {
  await build({ build: { outDir: process.argv[2], emptyOutDir: true }, plugins: [driver] });
}
