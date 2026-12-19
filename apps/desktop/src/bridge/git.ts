import { invoke } from "@tauri-apps/api/core";
import type {
  GitActionResult,
  GitCommitDetail,
  GitFileDiff,
  GitSnapshot,
} from "@sololab/shared-types";
import { isTauriRuntime } from "./tauriBridge";

function requireTauri() {
  if (!isTauriRuntime()) {
    throw new Error("请在 macOS Tauri 桌面端中使用 Git 管理功能");
  }
}

export async function getGitSnapshot(
  workspaceId: string,
  limit?: number,
): Promise<GitSnapshot> {
  requireTauri();
  return invoke<GitSnapshot>("git_snapshot", { workspaceId, limit });
}

export async function getGitCommitDetail(
  workspaceId: string,
  hash: string,
): Promise<GitCommitDetail> {
  requireTauri();
  return invoke<GitCommitDetail>("git_commit_detail", { workspaceId, hash });
}

export async function getGitDiff(
  workspaceId: string,
  path: string,
  options?: { commitHash?: string; untracked?: boolean },
): Promise<GitFileDiff> {
  requireTauri();
  return invoke<GitFileDiff>("git_diff", {
    workspaceId,
    path,
    commitHash: options?.commitHash ?? null,
    untracked: options?.untracked ?? false,
  });
}

export async function commitGitChanges(
  workspaceId: string,
  paths: string[],
  message: string,
  options?: { amend?: boolean; push?: boolean },
): Promise<GitActionResult> {
  requireTauri();
  return invoke<GitActionResult>("git_commit", {
    workspaceId,
    paths,
    message,
    amend: options?.amend ?? false,
    push: options?.push ?? false,
  });
}

export async function discardGitFile(
  workspaceId: string,
  path: string,
  untracked: boolean,
): Promise<GitActionResult> {
  requireTauri();
  return invoke<GitActionResult>("git_discard_file", {
    workspaceId,
    path,
    untracked,
  });
}

export async function checkoutGitBranch(
  workspaceId: string,
  branch: string,
): Promise<GitActionResult> {
  requireTauri();
  const result = await invoke<GitActionResult>("git_checkout_branch", {
    workspaceId,
    branch,
  });
  window.dispatchEvent(new CustomEvent("sololab:branch-changed", { detail: workspaceId }));
  return result;
}

export async function pullGitChanges(
  workspaceId: string,
): Promise<GitActionResult> {
  requireTauri();
  return invoke<GitActionResult>("git_pull", { workspaceId });
}

export async function pushGitChanges(
  workspaceId: string,
): Promise<GitActionResult> {
  requireTauri();
  return invoke<GitActionResult>("git_push", { workspaceId });
}
