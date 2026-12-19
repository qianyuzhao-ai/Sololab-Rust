import { isSource, projectPath } from "./catalog";

type Payload = {
  cwd?: string;
  tool_input?: { file_path?: string; command?: string };
};

// Claude edits one path. A Codex patch may add, move or delete multiple files.
export function editedPaths({ cwd, tool_input: input }: Payload) {
  const paths = input?.file_path ? [input.file_path] : [];
  const entries = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;
  if (typeof input?.command === "string") {
    for (const [, path] of input.command.matchAll(entries)) paths.push(path.trim());
  }
  return new Set(paths
    .map((path) => projectPath(path, cwd))
    .filter((file) => !file.startsWith("../") && (isSource(file) || file.endsWith(".meta.ts"))));
}
