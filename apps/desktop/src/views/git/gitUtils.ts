import type { GitFileStatus } from "@sololab/shared-types";

export interface DiffLine {
  type: "hunk" | "add" | "del" | "ctx";
  oldLine: number | null;
  newLine: number | null;
  sign: string;
  text: string;
  hunkIndex: number;
}

export interface DiffHunk {
  index: number;
  header: string;
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

export interface SplitRow {
  kind: "hunk" | "pair";
  header?: string;
  hunkIndex: number;
  left?: DiffLine | null;
  right?: DiffLine | null;
}

export function parseDiffHunks(diff: string): DiffHunk[] {
  if (!diff.trim()) return [];
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let oldLine = 1;
  let newLine = 1;

  for (const rawLine of diff.split("\n")) {
    if (!current) {
      if (!rawLine) continue;
      if (
        rawLine.startsWith("diff --git ") ||
        rawLine.startsWith("index ") ||
        rawLine.startsWith("--- ") ||
        rawLine.startsWith("+++ ") ||
        rawLine.startsWith("new file mode") ||
        rawLine.startsWith("deleted file mode") ||
        rawLine.startsWith("old mode") ||
        rawLine.startsWith("new mode") ||
        rawLine.startsWith("similarity index") ||
        rawLine.startsWith("rename from ") ||
        rawLine.startsWith("rename to ")
      ) {
        continue;
      }
    }
    if (rawLine.startsWith("@@")) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
      if (m) {
        oldLine = parseInt(m[1], 10);
        newLine = parseInt(m[2], 10);
      }
      current = {
        index: hunks.length,
        header: rawLine,
        lines: [],
        additions: 0,
        deletions: 0,
      };
      hunks.push(current);
      continue;
    }
    if (rawLine.startsWith("\\ No newline at end of file")) {
      continue;
    }
    if (!current) {
      current = {
        index: 0,
        header: "@@ -1,1 +1,1 @@",
        lines: [],
        additions: 0,
        deletions: 0,
      };
      hunks.push(current);
    }
    if (rawLine.startsWith("+")) {
      current.additions++;
      current.lines.push({
        type: "add",
        oldLine: null,
        newLine: newLine++,
        sign: "+",
        text: rawLine.slice(1),
        hunkIndex: current.index,
      });
    } else if (rawLine.startsWith("-")) {
      current.deletions++;
      current.lines.push({
        type: "del",
        oldLine: oldLine++,
        newLine: null,
        sign: "-",
        text: rawLine.slice(1),
        hunkIndex: current.index,
      });
    } else {
      current.lines.push({
        type: "ctx",
        oldLine: oldLine++,
        newLine: newLine++,
        sign: " ",
        text: rawLine.startsWith(" ") ? rawLine.slice(1) : rawLine,
        hunkIndex: current.index,
      });
    }
  }
  return hunks;
}

export function buildSplitRows(hunks: DiffHunk[]): SplitRow[] {
  const rows: SplitRow[] = [];
  for (const hunk of hunks) {
    rows.push({ kind: "hunk", header: hunk.header, hunkIndex: hunk.index });
    let i = 0;
    while (i < hunk.lines.length) {
      const line = hunk.lines[i];
      if (line.type === "ctx") {
        rows.push({ kind: "pair", hunkIndex: hunk.index, left: line, right: line });
        i++;
      } else {
        const dels: DiffLine[] = [];
        const adds: DiffLine[] = [];
        while (i < hunk.lines.length && hunk.lines[i].type === "del") {
          dels.push(hunk.lines[i++]);
        }
        while (i < hunk.lines.length && hunk.lines[i].type === "add") {
          adds.push(hunk.lines[i++]);
        }
        const count = Math.max(dels.length, adds.length);
        for (let k = 0; k < count; k++) {
          rows.push({
            kind: "pair",
            hunkIndex: hunk.index,
            left: dels[k] ?? null,
            right: adds[k] ?? null,
          });
        }
      }
    }
  }
  return rows;
}

export interface TreeFolder<T> {
  kind: "folder";
  key: string;
  name: string;
  path: string;
  children: TreeNode<T>[];
  fileCount: number;
}

export interface TreeFile<T> {
  kind: "file";
  key: string;
  name: string;
  item: T;
}

export type TreeNode<T> = TreeFolder<T> | TreeFile<T>;

export function buildCompactTree<T extends { path: string }>(items: T[]): TreeNode<T>[] {
  interface RawFolder {
    name: string;
    path: string;
    folders: Map<string, RawFolder>;
    files: T[];
  }
  const root: RawFolder = { name: "", path: "", folders: new Map(), files: [] };

  for (const item of items) {
    const parts = item.path.split("/");
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const nextPath = cur.path ? `${cur.path}/${seg}` : seg;
      let child = cur.folders.get(seg);
      if (!child) {
        child = { name: seg, path: nextPath, folders: new Map(), files: [] };
        cur.folders.set(seg, child);
      }
      cur = child;
    }
    cur.files.push(item);
  }

  function countFiles(nodes: TreeNode<T>[]): number {
    let sum = 0;
    for (const n of nodes) sum += n.kind === "file" ? 1 : n.fileCount;
    return sum;
  }

  function compress(folder: RawFolder): TreeNode<T>[] {
    const out: TreeNode<T>[] = [];
    const sortedFolders = [...folder.folders.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (let f of sortedFolders) {
      let displayName = f.name;
      while (f.folders.size === 1 && f.files.length === 0) {
        const only = [...f.folders.values()][0];
        displayName = `${displayName}/${only.name}`;
        f = only;
      }
      const children = compress(f);
      out.push({
        kind: "folder",
        key: `dir:${f.path}`,
        name: displayName,
        path: f.path,
        children,
        fileCount: countFiles(children),
      });
    }
    const sortedFiles = [...folder.files].sort((a, b) =>
      fileNameOf(a.path).localeCompare(fileNameOf(b.path)),
    );
    for (const item of sortedFiles) {
      out.push({
        kind: "file",
        key: item.path,
        name: fileNameOf(item.path),
        item,
      });
    }
    return out;
  }

  return compress(root);
}

export function fileNameOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(idx + 1) : path;
}

export function dirNameOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(0, idx) : "";
}

export function statusMeta(status: GitFileStatus): {
  label: string;
  short: string;
  textClass: string;
  badgeVariant: "blue" | "success" | "destructive" | "purple" | "orange";
} {
  switch (status) {
    case "M":
      return { label: "已修改", short: "M", textClass: "text-tag-blue", badgeVariant: "blue" };
    case "A":
      return { label: "已新增", short: "A", textClass: "text-status-success", badgeVariant: "success" };
    case "D":
      return { label: "已删除", short: "D", textClass: "text-status-error", badgeVariant: "destructive" };
    case "R":
      return { label: "重命名", short: "R", textClass: "text-tag-purple", badgeVariant: "purple" };
    case "U":
      return { label: "未跟踪", short: "U", textClass: "text-status-warning", badgeVariant: "orange" };
  }
}

export function formatRelativeDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const now = new Date();
  const diffMs = now.getTime() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin} 分钟之前`;

  const hh = String(parsed.getHours()).padStart(2, "0");
  const mm = String(parsed.getMinutes()).padStart(2, "0");

  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startTarget = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const dayDiff = Math.round((startToday.getTime() - startTarget.getTime()) / 86_400_000);

  if (dayDiff === 0) return `今天 ${hh}:${mm}`;
  if (dayDiff === 1) return `昨天 ${hh}:${mm}`;
  const yyyy = parsed.getFullYear();
  const mo = String(parsed.getMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getDate()).padStart(2, "0");
  if (yyyy === now.getFullYear()) return `${mo}/${dd} ${hh}:${mm}`;
  return `${yyyy}/${mo}/${dd}`;
}

export function formatFullDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const yyyy = parsed.getFullYear();
  const mo = String(parsed.getMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getDate()).padStart(2, "0");
  const hh = String(parsed.getHours()).padStart(2, "0");
  const mm = String(parsed.getMinutes()).padStart(2, "0");
  return `${yyyy}/${mo}/${dd} ${hh}:${mm}`;
}

export function matchWorkingFilePath(files: { path: string }[], reference: string): string | null {
  const normalized = reference
    .replace(/^file:\/\//, "")
    .split(/[?#]/)[0]
    .replace(/:\d+(?::\d+)?$/, "")
    .replace(/^\.\//, "");
  if (!normalized) return null;
  const exact = files.find((f) => f.path === normalized);
  if (exact) return exact.path;
  const suffix = files.find(
    (f) => f.path.endsWith("/" + normalized) || normalized.endsWith("/" + f.path),
  );
  return suffix?.path ?? null;
}
