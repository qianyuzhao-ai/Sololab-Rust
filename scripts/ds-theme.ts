import { writeFileSync } from "node:fs";
import { generateTheme, readDesign } from "./design/theme";

for (const [path, contents] of Object.entries(generateTheme(readDesign()))) {
  writeFileSync(path, contents);
  console.log(`Generated ${path}`);
}
