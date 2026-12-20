// Dedicated frontend for the disposable workbench test bundle. The normal
// production build never imports this adapter or exposes the React controller.
import { fileURLToPath } from "node:url";
import { build } from "vite";

process.chdir(fileURLToPath(new URL("../../../", import.meta.url)));
await build({
  build: { outDir: process.argv[2], emptyOutDir: true },
  plugins: [{
    name: "workbench-smoke",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/stores/workbenchStore.ts")) return;
      const marker = "const [state, dispatch] = useReducer(reducer, initialState);";
      const installed = "const installed = agents.filter((agent) => agent.acpReady);";
      if (!source.includes(marker) || !source.includes(installed)) throw Error("Workbench controller changed");
      return 'import { verify } from "../../experiments/chromium/workbench/scenario.mjs";\n' +
        source.replace(installed,
          "const installed = agents.filter((agent) => agent.provider.custom === 'fixture');").replace(marker, marker + "\n  useEffect(() => { verify({state, dispatch, bridge, sendPrompt, newChat, options}); });");
    },
  }],
});
