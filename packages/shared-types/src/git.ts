export type GitFileStatus = "M" | "A" | "D" | "R" | "U";

export interface GitRefBadge {
  label: string;
  kind: "head" | "branch" | "remote" | "tag";
}

export interface GitBranchInfo {
  name: string;
  kind: "local" | "remote";
  current: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface GitTagInfo {
  name: string;
  commitHash: string;
}

export interface GitWorkingFile {
  path: string;
  oldPath: string | null;
  status: GitFileStatus;
  staged: boolean;
  untracked: boolean;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface GitCommitSummary {
  hash: string;
  shortHash: string;
  message: string;
  author: string;
  email: string;
  date: string;
  refs: GitRefBadge[];
  parents: string[];
  lane: number;
}

export interface GitCommitFileEntry {
  path: string;
  oldPath: string | null;
  status: GitFileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface GitCommitDetail {
  hash: string;
  shortHash: string;
  message: string;
  body: string;
  author: string;
  email: string;
  date: string;
  refs: GitRefBadge[];
  branches: string[];
  files: GitCommitFileEntry[];
}

export interface GitFileDiff {
  path: string;
  diff: string;
  binary: boolean;
  truncated: boolean;
}

export interface GitSnapshot {
  isRepo: boolean;
  rootPath: string;
  currentBranch: string | null;
  ahead: number;
  behind: number;
  branches: GitBranchInfo[];
  tags: GitTagInfo[];
  changes: GitWorkingFile[];
  commits: GitCommitSummary[];
}

export interface GitActionResult {
  summary: string;
  snapshot: GitSnapshot;
}
