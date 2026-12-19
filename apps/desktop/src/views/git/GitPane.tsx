import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircleIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ChevronsDownUpIcon,
  Columns2Icon,
  CopyIcon,
  EyeIcon,
  FileCodeIcon,
  FileJsonIcon,
  FileTextIcon,
  FolderIcon,
  GitBranchIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareCheckIcon,
  SquareIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import type {
  GitCommitDetail,
  GitCommitFileEntry,
  GitCommitSummary,
  GitFileDiff,
  GitSnapshot,
  GitWorkingFile,
  PromptAttachment,
} from "@sololab/shared-types";
import {
  Badge,
  Button,
  SearchField,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
} from "@sololab/ui";
import {
  checkoutGitBranch,
  commitGitChanges,
  discardGitFile,
  getGitCommitDetail,
  getGitDiff,
  getGitSnapshot,
  pullGitChanges,
  pushGitChanges,
} from "../../bridge/git";
import {
  buildCompactTree,
  fileNameOf,
  formatFullDate,
  formatRelativeDate,
  matchWorkingFilePath,
  statusMeta,
  type TreeNode,
} from "./gitUtils";
import { GitDiffView, type GitDiffTarget } from "./GitDiffView";

export interface GitFocusRequest {
  path?: string;
  tab?: "log" | "commit";
  seq: number;
}

export interface GitPaneProps {
  active: boolean;
  workspaceId: string | null;
  refreshSignal?: number;
  focusRequest?: GitFocusRequest | null;
  onInsertIntoChat?: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
}

type BranchFilterValue = "ALL" | "HEAD" | `branch:${string}` | `tag:${string}`;

function FileTypeIcon({ path }: { path: string }) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".json")) {
    return <FileJsonIcon className="size-3.5 shrink-0 text-status-warning" aria-hidden="true" />;
  }
  if (lower.endsWith(".rs") || lower.endsWith(".toml") || lower.endsWith(".lock")) {
    return <FileCodeIcon className="size-3.5 shrink-0 text-tag-orange" aria-hidden="true" />;
  }
  if (lower.endsWith(".tsx") || lower.endsWith(".ts")) {
    return <FileCodeIcon className="size-3.5 shrink-0 text-tag-blue" aria-hidden="true" />;
  }
  return <FileTextIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />;
}

export default function GitPane({
  active,
  workspaceId,
  refreshSignal = 0,
  focusRequest,
  onInsertIntoChat,
}: GitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [paneWidth, setPaneWidth] = useState(540);
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!active || !el) return;
    const measure = () => setPaneWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);

  const isThreeCol = paneWidth >= 820;
  const isWide = paneWidth >= 600;

  const [tab, setTab] = useState<"log" | "commit">("log");
  const [snapshot, setSnapshot] = useState<GitSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [branchFilter, setBranchFilter] = useState<BranchFilterValue>("ALL");
  const [branchSearch, setBranchSearch] = useState("");
  const [branchesVisible, setBranchesVisible] = useState(true);
  const [branchPopoverOpen, setBranchPopoverOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(true);

  const [query, setQuery] = useState("");
  const [useRegex, setUseRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [authorFilter, setAuthorFilter] = useState<string | null>(null);

  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitDetail, setCommitDetail] = useState<GitCommitDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedCommitFilePath, setSelectedCommitFilePath] = useState<string | null>(null);
  const [groupCommitFiles, setGroupCommitFiles] = useState(true);
  const [collapsedCommitDirs, setCollapsedCommitDirs] = useState<Record<string, boolean>>({});
  const [copiedHash, setCopiedHash] = useState(false);

  const [overlayFile, setOverlayFile] = useState<GitCommitFileEntry | null>(null);
  const [overlayDiff, setOverlayDiff] = useState<GitFileDiff | null>(null);
  const [overlayDiffLoading, setOverlayDiffLoading] = useState(false);
  const [overlayDiffError, setOverlayDiffError] = useState<string | null>(null);

  const [selectedLocalPath, setSelectedLocalPath] = useState<string | null>(null);
  const [uncheckedPaths, setUncheckedPaths] = useState<Set<string>>(() => new Set());
  const [collapsedLocalDirs, setCollapsedLocalDirs] = useState<Record<string, boolean>>({});
  const [localDiff, setLocalDiff] = useState<GitFileDiff | null>(null);
  const [localDiffLoading, setLocalDiffLoading] = useState(false);
  const [localDiffError, setLocalDiffError] = useState<string | null>(null);
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadSnapshot = useCallback(async () => {
    if (!workspaceId) {
      setSnapshot(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await getGitSnapshot(workspaceId);
      setSnapshot(next);
      setSelectedCommitHash((prev) =>
        prev && next.commits.some((c) => c.hash === prev)
          ? prev
          : next.commits[0]?.hash ?? null,
      );
      setSelectedLocalPath((prev) =>
        prev && next.changes.some((c) => c.path === prev)
          ? prev
          : next.changes[0]?.path ?? null,
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!active) return;
    void loadSnapshot();
  }, [active, workspaceId, refreshSignal, loadSnapshot]);

  const lastFocusSeq = useRef(0);
  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastFocusSeq.current) return;
    lastFocusSeq.current = focusRequest.seq;
    if (focusRequest.tab) setTab(focusRequest.tab);
    else if (focusRequest.path) setTab("commit");
    setOverlayFile(null);

    if (focusRequest.path && snapshot?.changes.length) {
      const matched = matchWorkingFilePath(snapshot.changes, focusRequest.path);
      if (matched) setSelectedLocalPath(matched);
    }
  }, [focusRequest, snapshot]);

  useEffect(() => {
    if (!active || !workspaceId || !selectedCommitHash || !snapshot?.isRepo) {
      setCommitDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void getGitCommitDetail(workspaceId, selectedCommitHash)
      .then((detail) => {
        if (cancelled) return;
        setCommitDetail(detail);
        setSelectedCommitFilePath((prev) =>
          prev && detail.files.some((f) => f.path === prev)
            ? prev
            : detail.files[0]?.path ?? null,
        );
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, workspaceId, selectedCommitHash, snapshot?.isRepo]);

  const selectedLocalFile: GitWorkingFile | null = useMemo(() => {
    if (!snapshot?.changes.length) return null;
    return snapshot.changes.find((c) => c.path === selectedLocalPath) ?? snapshot.changes[0] ?? null;
  }, [snapshot, selectedLocalPath]);

  useEffect(() => {
    if (!active || tab !== "commit" || !workspaceId || !selectedLocalFile) {
      setLocalDiff(null);
      return;
    }
    let cancelled = false;
    setLocalDiffLoading(true);
    setLocalDiffError(null);
    void getGitDiff(workspaceId, selectedLocalFile.path, {
      untracked: selectedLocalFile.untracked,
    })
      .then((res) => {
        if (!cancelled) setLocalDiff(res);
      })
      .catch((err) => {
        if (!cancelled) setLocalDiffError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLocalDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, tab, workspaceId, selectedLocalFile, snapshot]);

  const openCommitOverlayDiff = useCallback(
    async (file: GitCommitFileEntry) => {
      if (!workspaceId || !selectedCommitHash) return;
      setSelectedCommitFilePath(file.path);
      setOverlayFile(file);
      setOverlayDiffLoading(true);
      setOverlayDiffError(null);
      try {
        const res = await getGitDiff(workspaceId, file.path, { commitHash: selectedCommitHash });
        setOverlayDiff(res);
      } catch (err) {
        setOverlayDiffError(String(err));
      } finally {
        setOverlayDiffLoading(false);
      }
    },
    [workspaceId, selectedCommitHash],
  );

  const authors = useMemo(() => {
    const set = new Set((snapshot?.commits ?? []).map((c) => c.author).filter(Boolean));
    return [...set];
  }, [snapshot?.commits]);

  const filteredCommits = useMemo(() => {
    const list = snapshot?.commits ?? [];
    return list.filter((c) => {
      if (branchFilter === "HEAD") {
        const cur = snapshot?.currentBranch;
        if (
          cur &&
          !c.refs.some((r) => r.kind === "head" || r.label === cur) &&
          c.lane !== 0
        ) {
          return false;
        }
      } else if (branchFilter.startsWith("branch:")) {
        const b = branchFilter.slice("branch:".length);
        if (!c.refs.some((r) => r.label === b) && c.lane !== 0) {
          return false;
        }
      } else if (branchFilter.startsWith("tag:")) {
        const t = branchFilter.slice("tag:".length);
        if (!c.refs.some((r) => r.kind === "tag" && r.label === t)) return false;
      }

      if (authorFilter && c.author !== authorFilter) return false;

      if (query.trim()) {
        const hay = `${c.message} ${c.shortHash} ${c.hash}`;
        if (useRegex) {
          try {
            if (!new RegExp(query, matchCase ? "" : "i").test(hay)) return false;
          } catch {
            return false;
          }
        } else {
          const a = matchCase ? hay : hay.toLowerCase();
          const b = matchCase ? query : query.toLowerCase();
          if (!a.includes(b)) return false;
        }
      }
      return true;
    });
  }, [authorFilter, branchFilter, matchCase, query, snapshot?.commits, snapshot?.currentBranch, useRegex]);

  const trackedChanges = useMemo(
    () => (snapshot?.changes ?? []).filter((f) => !f.untracked),
    [snapshot?.changes],
  );
  const untrackedChanges = useMemo(
    () => (snapshot?.changes ?? []).filter((f) => f.untracked),
    [snapshot?.changes],
  );
  const trackedTree = useMemo(() => buildCompactTree(trackedChanges), [trackedChanges]);
  const untrackedTree = useMemo(() => buildCompactTree(untrackedChanges), [untrackedChanges]);
  const commitFilesTree = useMemo(
    () => buildCompactTree(commitDetail?.files ?? []),
    [commitDetail?.files],
  );

  const checkedPaths = useMemo(
    () =>
      (snapshot?.changes ?? [])
        .filter((f) => !uncheckedPaths.has(f.path))
        .map((f) => f.path),
    [snapshot?.changes, uncheckedPaths],
  );

  function togglePathChecked(path: string) {
    setUncheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function setGroupChecked(paths: string[], checked: boolean) {
    setUncheckedPaths((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (checked) next.delete(p);
        else next.add(p);
      }
      return next;
    });
  }

  async function runAction(
    label: string,
    fn: () => Promise<{ summary: string; snapshot: GitSnapshot }>,
  ) {
    setBusyAction(label);
    setError(null);
    try {
      const res = await fn();
      setSnapshot(res.snapshot);
      setNotice(res.summary);
      setSelectedCommitHash(res.snapshot.commits[0]?.hash ?? null);
      setSelectedLocalPath((prev) =>
        prev && res.snapshot.changes.some((c) => c.path === prev)
          ? prev
          : res.snapshot.changes[0]?.path ?? null,
      );
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCommit(e: FormEvent, push = false) {
    e.preventDefault();
    if (!workspaceId || !commitMessage.trim() || (!checkedPaths.length && !amend)) return;
    const ok = await runAction(push ? "正在提交并推送…" : "正在提交…", () =>
      commitGitChanges(workspaceId, checkedPaths, commitMessage, { amend, push }),
    );
    if (ok) {
      setCommitMessage("");
      setAmend(false);
      setUncheckedPaths(new Set());
    }
  }

  async function handleDiscard(file: GitWorkingFile) {
    if (!workspaceId) return;
    await runAction("正在还原文件…", () =>
      discardGitFile(workspaceId, file.path, file.untracked),
    );
  }

  async function handleCheckout(branchName: string) {
    if (!workspaceId) return;
    setBranchPopoverOpen(false);
    await runAction(`正在切换到 ${branchName}…`, () =>
      checkoutGitBranch(workspaceId, branchName),
    );
  }

  async function handlePull() {
    if (!workspaceId) return;
    await runAction("正在拉取远程更新…", () => pullGitChanges(workspaceId));
  }

  async function handlePush() {
    if (!workspaceId) return;
    await runAction("正在推送到远程…", () => pushGitChanges(workspaceId));
  }

  function stepOverlayFile(delta: number) {
    if (!commitDetail || !overlayFile) return;
    const idx = commitDetail.files.findIndex((f) => f.path === overlayFile.path);
    if (idx < 0) return;
    const next =
      commitDetail.files[(idx + delta + commitDetail.files.length) % commitDetail.files.length];
    void openCommitOverlayDiff(next);
  }

  function copyCommitHash() {
    if (!commitDetail) return;
    void navigator.clipboard?.writeText(commitDetail.shortHash).catch(() => {});
    setCopiedHash(true);
    window.setTimeout(() => setCopiedHash(false), 1500);
  }

  function renderBranchTreeContent(compactPopover = false) {
    const q = branchSearch.trim().toLowerCase();
    const localBranches = (snapshot?.branches ?? []).filter(
      (b) => b.kind === "local" && (!q || b.name.toLowerCase().includes(q)),
    );
    const remoteBranches = (snapshot?.branches ?? []).filter(
      (b) => b.kind === "remote" && (!q || b.name.toLowerCase().includes(q)),
    );
    const filteredTags = (snapshot?.tags ?? []).filter(
      (t) => !q || t.name.toLowerCase().includes(q),
    );

    return (
      <div className={cn("flex min-h-0 flex-col bg-surface-panel", !compactPopover && "h-full")}>
        <div className="shrink-0 border-b border-line-subtle p-1.5">
          <SearchField
            aria-label="搜索分支或标签"
            fieldSize="sm"
            placeholder="分支或标签"
            value={branchSearch}
            onValueChange={setBranchSearch}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={branchFilter === "ALL"}
            className="w-full"
            onClick={() => {
              setBranchFilter("ALL");
              if (compactPopover) setBranchPopoverOpen(false);
            }}
          >
            <span className="min-w-0 flex-1 truncate text-left">全部分支</span>
          </Button>

          <Button
            variant="ghost"
            size="xs"
            aria-pressed={branchFilter === "HEAD"}
            className="w-full"
            onClick={() => {
              setBranchFilter("HEAD");
              if (compactPopover) setBranchPopoverOpen(false);
            }}
          >
            <span className="min-w-0 flex-1 truncate text-left">HEAD(当前分支)</span>
          </Button>

          <Button
            variant="ghost"
            size="xs"
            className="mt-1 w-full"
            onClick={() => setLocalOpen((v) => !v)}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1 text-left text-content-tertiary">
              {localOpen ? (
                <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>本地</span>
            </span>
          </Button>
          {localOpen &&
            localBranches.map((b) => {
              const key: BranchFilterValue = `branch:${b.name}`;
              return (
                <div key={b.name} className="flex items-center gap-0.5 pl-3">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={branchFilter === key}
                    className="min-w-0 flex-1"
                    title={b.name}
                    onClick={() => {
                      setBranchFilter(key);
                      if (compactPopover) setBranchPopoverOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                      <TagIcon
                        className={cn(
                          "size-3 shrink-0",
                          b.current ? "text-status-warning" : "text-status-success",
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate font-mono text-caption text-content-primary">
                        {b.name}
                      </span>
                    </span>
                  </Button>
                  {!b.current && (
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleCheckout(b.name)}
                    >
                      检出
                    </Button>
                  )}
                </div>
              );
            })}

          <Button
            variant="ghost"
            size="xs"
            className="mt-1 w-full"
            onClick={() => setRemoteOpen((v) => !v)}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1 text-left text-content-tertiary">
              {remoteOpen ? (
                <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>远程</span>
            </span>
          </Button>
          {remoteOpen &&
            remoteBranches.map((b) => {
              const key: BranchFilterValue = `branch:${b.name}`;
              return (
                <div key={b.name} className="flex items-center gap-0.5 pl-3">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={branchFilter === key}
                    className="min-w-0 flex-1"
                    title={b.name}
                    onClick={() => {
                      setBranchFilter(key);
                      if (compactPopover) setBranchPopoverOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                      <GitBranchIcon className="size-3 shrink-0 text-tag-purple" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-mono text-caption">
                        {b.name}
                      </span>
                    </span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleCheckout(b.name)}
                  >
                    检出
                  </Button>
                </div>
              );
            })}

          <Button
            variant="ghost"
            size="xs"
            className="mt-1 w-full"
            onClick={() => setTagsOpen((v) => !v)}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1 text-left text-content-tertiary">
              {tagsOpen ? (
                <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>标签</span>
            </span>
          </Button>
          {tagsOpen &&
            filteredTags.map((t) => {
              const key: BranchFilterValue = `tag:${t.name}`;
              return (
                <div key={t.name} className="pl-3">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={branchFilter === key}
                    className="w-full"
                    onClick={() => {
                      setBranchFilter(key);
                      if (compactPopover) setBranchPopoverOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                      <TagIcon className="size-3 shrink-0 text-content-tertiary" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-mono text-caption">
                        {t.name}
                      </span>
                    </span>
                  </Button>
                </div>
              );
            })}
        </div>
      </div>
    );
  }

  function renderCommitGraphRow(commit: GitCommitSummary, idx: number, total: number) {
    const activeRow = selectedCommitHash === commit.hash;
    const isFirst = idx === 0;
    const isLast = idx === total - 1;
    const isHead = commit.refs.some((r) => r.kind === "head");

    const hasCur = commit.refs.some(
      (r) => r.kind === "branch" && r.label === snapshot?.currentBranch,
    );
    const hasOriginCur = commit.refs.some(
      (r) => r.kind === "remote" && r.label === `origin/${snapshot?.currentBranch ?? ""}`,
    );
    const refLabels: string[] = [];
    if (hasCur && hasOriginCur && snapshot?.currentBranch) {
      refLabels.push(`origin & ${snapshot.currentBranch}`);
    } else {
      for (const r of commit.refs) {
        if (r.kind !== "head") refLabels.push(r.label);
      }
    }

    const x = 12 + Math.min(commit.lane, 2) * 10;
    const laneStroke =
      commit.lane === 0
        ? "var(--color-tag-purple)"
        : commit.lane === 1
          ? "var(--color-tag-blue)"
          : "var(--color-tag-mint)";

    return (
      <div key={commit.hash} className="px-1">
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={activeRow}
          className="w-full"
          onClick={() => setSelectedCommitHash(commit.hash)}
          title={commit.message}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <svg
              width="34"
              height="28"
              viewBox="0 0 34 28"
              className="shrink-0 overflow-visible"
              aria-hidden="true"
            >
              {!isFirst && (
                <line
                  x1="12"
                  y1="0"
                  x2="12"
                  y2="14"
                  stroke="var(--color-tag-purple)"
                  strokeWidth="1.75"
                  strokeOpacity="0.85"
                />
              )}
              {!isLast && (
                <line
                  x1="12"
                  y1="14"
                  x2="12"
                  y2="28"
                  stroke="var(--color-tag-purple)"
                  strokeWidth="1.75"
                  strokeOpacity="0.85"
                />
              )}
              {commit.lane > 0 && (
                <path
                  d={`M 12 0 C 12 7, ${x} 7, ${x} 14 C ${x} 21, 12 21, 12 28`}
                  fill="none"
                  stroke={laneStroke}
                  strokeWidth="1.5"
                  strokeOpacity="0.9"
                />
              )}
              {isHead && <circle cx={x} cy="14" r="6" fill={laneStroke} fillOpacity="0.22" />}
              <circle cx={x} cy="14" r="3.25" fill={laneStroke} />
            </svg>

            <span
              className={cn(
                "min-w-0 flex-1 truncate font-normal",
                activeRow ? "text-selected-content" : "text-content-primary",
              )}
            >
              {commit.message}
            </span>

            {refLabels.length > 0 && (
              <span className="hidden shrink-0 items-center gap-1 sm:inline-flex">
                {isHead && <TagIcon className="size-3 text-status-warning" aria-hidden="true" />}
                {commit.refs.some((r) => r.kind === "tag") && (
                  <TagIcon className="size-3 text-content-tertiary" aria-hidden="true" />
                )}
                {refLabels.slice(0, 2).map((label) => (
                  <span
                    key={label}
                    className="max-w-28 truncate rounded-tiny bg-surface-muted px-1.5 py-px font-mono text-micro text-content-secondary"
                  >
                    {label}
                  </span>
                ))}
              </span>
            )}

            <span className="hidden w-14 shrink-0 truncate text-right text-meta font-normal text-content-secondary md:inline">
              {commit.author}
            </span>

            <span className="tabular-nums w-20 shrink-0 text-right text-meta font-normal text-content-tertiary">
              {formatRelativeDate(commit.date)}
            </span>
          </span>
        </Button>
      </div>
    );
  }

  function renderCommitTreeNodes(nodes: TreeNode<GitCommitFileEntry>[], depth = 1) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const closed = Boolean(collapsedCommitDirs[node.key]);
        return (
          <div key={node.key}>
            <div style={{ paddingLeft: `${depth * 12}px` }} className="pr-1">
              <Button
                variant="ghost"
                size="xs"
                className="w-full"
                onClick={() =>
                  setCollapsedCommitDirs((p) => ({ ...p, [node.key]: !p[node.key] }))
                }
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  {closed ? (
                    <ChevronRightIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                  ) : (
                    <ChevronDownIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                  )}
                  <FolderIcon className="size-3.5 shrink-0 text-content-secondary" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-caption text-content-primary">
                    {node.name}
                  </span>
                  <span className="tabular-nums shrink-0 whitespace-nowrap text-meta text-content-tertiary">
                    {node.fileCount} 个文件
                  </span>
                </span>
              </Button>
            </div>
            {!closed && renderCommitTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const raw = node.item;
      const activeFile = selectedCommitFilePath === raw.path;
      const meta = statusMeta(raw.status);
      return (
        <div key={node.key} style={{ paddingLeft: `${depth * 12 + 12}px` }} className="pr-1">
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={activeFile}
            className="w-full"
            onClick={() => setSelectedCommitFilePath(raw.path)}
            onDoubleClick={() => void openCommitOverlayDiff(raw)}
            title={raw.path}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
              <FileTypeIcon path={raw.path} />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-mono text-caption",
                  activeFile ? "text-selected-content" : meta.textClass,
                )}
              >
                {node.name}
              </span>
              <span className="tabular-nums shrink-0 font-mono text-micro">
                {raw.binary ? (
                  <span className="text-content-tertiary">BIN</span>
                ) : (
                  <>
                    <span className="text-status-success">+{raw.additions}</span>{" "}
                    <span className="text-status-error">−{raw.deletions}</span>
                  </>
                )}
              </span>
            </span>
          </Button>
        </div>
      );
    });
  }

  function renderLocalTreeNodes(nodes: TreeNode<GitWorkingFile>[], depth = 1) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const closed = Boolean(collapsedLocalDirs[node.key]);
        return (
          <div key={node.key}>
            <div style={{ paddingLeft: `${depth * 12}px` }} className="pr-1">
              <Button
                variant="ghost"
                size="xs"
                className="w-full"
                onClick={() =>
                  setCollapsedLocalDirs((p) => ({ ...p, [node.key]: !p[node.key] }))
                }
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  {closed ? (
                    <ChevronRightIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                  ) : (
                    <ChevronDownIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                  )}
                  <FolderIcon className="size-3.5 shrink-0 text-content-tertiary" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-caption text-content-secondary">
                    {node.name}
                  </span>
                  <span className="tabular-nums shrink-0 whitespace-nowrap text-meta text-content-tertiary">
                    {node.fileCount}
                  </span>
                </span>
              </Button>
            </div>
            {!closed && renderLocalTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const f = node.item;
      const activeFile = selectedLocalFile?.path === f.path;
      const checked = !uncheckedPaths.has(f.path);
      const meta = statusMeta(f.status);
      return (
        <div
          key={f.path}
          style={{ paddingLeft: `${depth * 12 + 4}px` }}
          className="flex items-center gap-0.5 pr-1"
        >
          <Button
            variant="ghost"
            size="icon-xs"
            role="checkbox"
            aria-checked={checked}
            aria-label={`选择提交 ${f.path}`}
            onClick={() => togglePathChecked(f.path)}
          >
            {checked ? (
              <SquareCheckIcon className="size-3.5 text-content-primary" aria-hidden="true" />
            ) : (
              <SquareIcon className="size-3.5 text-content-tertiary" aria-hidden="true" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={activeFile}
            className="min-w-0 flex-1"
            onClick={() => setSelectedLocalPath(f.path)}
            title={f.path}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
              <FileTypeIcon path={f.path} />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-mono text-caption",
                  activeFile ? "text-selected-content" : meta.textClass,
                )}
              >
                {node.name}
              </span>
              <span className="tabular-nums shrink-0 font-mono text-micro">
                {f.binary ? (
                  <span className="text-content-tertiary">BIN</span>
                ) : (
                  <>
                    {f.additions > 0 && <span className="text-status-success">+{f.additions}</span>}
                    {f.additions > 0 && f.deletions > 0 && " "}
                    {f.deletions > 0 && <span className="text-status-error">−{f.deletions}</span>}
                  </>
                )}
              </span>
            </span>
          </Button>
        </div>
      );
    });
  }

  if (!workspaceId) {
    return (
      <div
        ref={containerRef}
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center"
      >
        <GitBranchIcon className="size-7 text-content-disabled" aria-hidden="true" strokeWidth={1.5} />
        <p className="m-0 text-ui font-medium text-content-primary">未选择项目工作区</p>
        <p className="m-0 text-caption text-content-secondary">
          在左侧选择一个本地项目目录后，即可在此管理 Git 提交历史与代码变更。
        </p>
      </div>
    );
  }

  if (snapshot && !snapshot.isRepo) {
    return (
      <div
        ref={containerRef}
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center"
      >
        <GitBranchIcon className="size-7 text-content-disabled" aria-hidden="true" strokeWidth={1.5} />
        <p className="m-0 text-ui font-medium text-content-primary">当前目录不是 Git 仓库</p>
        <p className="m-0 text-caption text-content-secondary">
          {snapshot.rootPath} 中未检测到 .git 目录。
        </p>
        <Button variant="outline" size="sm" onClick={() => void loadSnapshot()}>
          重新检测
        </Button>
      </div>
    );
  }

  const activeCommitFile =
    commitDetail?.files.find((f) => f.path === selectedCommitFilePath) ??
    commitDetail?.files[0] ??
    null;

  const overlayTarget: GitDiffTarget | null = overlayFile
    ? {
        path: overlayFile.path,
        oldPath: overlayFile.oldPath,
        status: overlayFile.status,
        additions: overlayFile.additions,
        deletions: overlayFile.deletions,
        binary: overlayFile.binary,
      }
    : null;

  const localTarget: GitDiffTarget | null = selectedLocalFile
    ? {
        path: selectedLocalFile.path,
        oldPath: selectedLocalFile.oldPath,
        status: selectedLocalFile.status,
        additions: selectedLocalFile.additions,
        deletions: selectedLocalFile.deletions,
        binary: selectedLocalFile.binary,
        untracked: selectedLocalFile.untracked,
      }
    : null;

  const allTrackedChecked =
    trackedChanges.length > 0 && trackedChanges.every((f) => !uncheckedPaths.has(f.path));
  const allUntrackedChecked =
    untrackedChanges.length > 0 && untrackedChanges.every((f) => !uncheckedPaths.has(f.path));

  return (
    <div ref={containerRef} className="relative flex min-h-0 flex-1 flex-col bg-surface-base">
      {/* Sub-header: Log / Local Changes tabs + Current Branch + Pull/Push/Refresh */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-surface-panel px-2.5">
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value as "log" | "commit");
            setOverlayFile(null);
          }}
        >
          <TabsList size="sm" aria-label="Git 视图">
            <TabsTrigger value="log">日志 (Log)</TabsTrigger>
            <TabsTrigger value="commit">
              <span>本地变更</span>
              {(snapshot?.changes.length ?? 0) > 0 && (
                <Badge size="sm" variant="secondary">
                  {snapshot?.changes.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex shrink-0 items-center gap-1">
          {snapshot?.currentBranch && (
            <span
              className="inline-flex max-w-36 items-center gap-1 rounded-compact bg-surface-muted px-2 py-0.5 font-mono text-micro text-content-secondary"
              title={`当前分支 ${snapshot.currentBranch}`}
            >
              <GitBranchIcon className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{snapshot.currentBranch}</span>
              {snapshot.ahead > 0 && (
                <span className="tabular-nums text-status-success">↑{snapshot.ahead}</span>
              )}
              {snapshot.behind > 0 && (
                <span className="tabular-nums text-status-warning">↓{snapshot.behind}</span>
              )}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={Boolean(busyAction)}
            aria-label="拉取远程更新"
            title="拉取 (git pull --ff-only)"
            onClick={() => void handlePull()}
          >
            <ArrowDownIcon className="size-3.25" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={Boolean(busyAction)}
            aria-label="推送本地提交"
            title="推送 (git push)"
            onClick={() => void handlePush()}
          >
            <ArrowUpIcon className="size-3.25" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={loading || Boolean(busyAction)}
            aria-label="刷新 Git 状态"
            title="刷新 Git 状态"
            onClick={() => void loadSnapshot()}
          >
            <RefreshCwIcon
              className={cn("size-3.25", loading && "animate-spin")}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-status-error-subtle px-3 py-1.5 text-caption text-status-error"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircleIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="关闭错误提示"
            onClick={() => setError(null)}
          >
            <XIcon className="size-3" aria-hidden="true" />
          </Button>
        </div>
      )}

      {/* TAB 1: IDE 3-COLUMN GIT LOG */}
      {tab === "log" ? (
        <div
          className={cn(
            "relative flex min-h-0 flex-1 overflow-hidden",
            isWide ? "flex-row" : "flex-col",
          )}
        >
          {isThreeCol && branchesVisible && (
            <div className="w-44 shrink-0 border-r border-line-subtle">
              {renderBranchTreeContent(false)}
            </div>
          )}

          {!isThreeCol && branchPopoverOpen && (
            <div className="absolute top-10 left-2 z-20 flex max-h-80 w-64 flex-col overflow-hidden rounded-panel border border-line bg-surface-panel shadow-floating">
              {renderBranchTreeContent(true)}
            </div>
          )}

          <div
            style={!isWide ? { height: "52%" } : undefined}
            className={cn(
              "flex min-h-0 min-w-0 flex-col bg-surface-base",
              isWide ? "flex-1" : "shrink-0 border-b border-line-subtle",
            )}
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-1.5 border-b border-line-subtle bg-surface-panel px-2">
              <div className="flex min-w-0 flex-1 items-center gap-1">
                <Button
                  variant={
                    (isThreeCol && branchesVisible) || (!isThreeCol && branchPopoverOpen)
                      ? "secondary"
                      : "ghost"
                  }
                  size="icon-xs"
                  aria-label="切换分支与标签树"
                  aria-pressed={isThreeCol ? branchesVisible : branchPopoverOpen}
                  title="显示/隐藏分支树"
                  onClick={() => {
                    if (isThreeCol) setBranchesVisible((v) => !v);
                    else setBranchPopoverOpen((v) => !v);
                  }}
                >
                  <GitBranchIcon className="size-3.5" aria-hidden="true" />
                </Button>

                <SearchField
                  aria-label="按提交文本或哈希搜索"
                  fieldSize="sm"
                  placeholder="文本或哈希"
                  value={query}
                  onValueChange={setQuery}
                  className="min-w-28 max-w-52 flex-1"
                />

                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="正则表达式匹配"
                  aria-pressed={useRegex}
                  title="正则表达式 (.*)"
                  onClick={() => setUseRegex((v) => !v)}
                >
                  <span className="font-mono text-micro">.*</span>
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="区分大小写"
                  aria-pressed={matchCase}
                  title="区分大小写 (Cc)"
                  onClick={() => setMatchCase((v) => !v)}
                >
                  <span className="font-mono text-micro">Cc</span>
                </Button>

                {paneWidth >= 700 && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-pressed={branchFilter !== "ALL"}
                      onClick={() =>
                        setBranchFilter((prev) => (prev === "ALL" ? "HEAD" : "ALL"))
                      }
                    >
                      <span>
                        {branchFilter === "ALL"
                          ? "分支"
                          : branchFilter === "HEAD"
                            ? "HEAD"
                            : branchFilter.replace(/^(branch|tag):/, "")}
                      </span>
                      <ChevronDownIcon className="size-3 shrink-0" aria-hidden="true" />
                    </Button>
                    {authors.length > 0 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-pressed={Boolean(authorFilter)}
                        onClick={() => {
                          if (!authorFilter) setAuthorFilter(authors[0]);
                          else {
                            const idx = authors.indexOf(authorFilter);
                            setAuthorFilter(authors[idx + 1] ?? null);
                          }
                        }}
                      >
                        <span>{authorFilter ? `用户: ${authorFilter}` : "用户"}</span>
                        <ChevronDownIcon className="size-3 shrink-0" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {loading && !snapshot ? (
                <div className="flex h-full items-center justify-center text-caption text-content-tertiary">
                  正在读取 Git 日志…
                </div>
              ) : filteredCommits.length === 0 ? (
                <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 p-6 text-center text-caption text-content-tertiary">
                  <span>
                    {snapshot?.commits.length ? "没有匹配的提交记录" : "当前仓库尚无提交记录"}
                  </span>
                  {(query || branchFilter !== "ALL" || authorFilter) && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setQuery("");
                        setBranchFilter("ALL");
                        setAuthorFilter(null);
                      }}
                    >
                      清除筛选条件
                    </Button>
                  )}
                </div>
              ) : (
                filteredCommits.map((c, idx) =>
                  renderCommitGraphRow(c, idx, filteredCommits.length),
                )
              )}
            </div>
          </div>

          <div
            className={cn(
              "flex min-h-0 flex-col bg-surface-panel",
              isWide ? "w-76 shrink-0 border-l border-line-subtle" : "flex-1",
            )}
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-line-subtle px-2">
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={!activeCommitFile}
                  aria-label="查看选中文件差异"
                  title="查看文件差异（或双击文件）"
                  onClick={() => {
                    if (activeCommitFile) void openCommitOverlayDiff(activeCommitFile);
                  }}
                >
                  <Columns2Icon className="size-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant={groupCommitFiles ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-label="按目录树分组"
                  aria-pressed={groupCommitFiles}
                  title={groupCommitFiles ? "切换为平铺列表" : "按目录树分组"}
                  onClick={() => setGroupCommitFiles((v) => !v)}
                >
                  <EyeIcon className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="展开全部目录"
                title="展开全部目录"
                onClick={() => setCollapsedCommitDirs({})}
              >
                <ChevronsDownUpIcon className="size-3.5" aria-hidden="true" />
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {detailLoading ? (
                <div className="flex h-full items-center justify-center text-caption text-content-tertiary">
                  正在加载改动文件…
                </div>
              ) : !commitDetail ? (
                <div className="flex h-full items-center justify-center p-4 text-caption text-content-tertiary">
                  选择一个提交以查看文件与详情
                </div>
              ) : (
                <>
                  <div className="flex h-7 items-center gap-1.5 px-2 text-caption text-content-primary">
                    <ChevronDownIcon className="size-3.5 text-content-tertiary" aria-hidden="true" />
                    <FolderIcon className="size-3.5 text-content-secondary" aria-hidden="true" />
                    <span className="tabular-nums font-medium">
                      {commitDetail.files.length} 个文件
                    </span>
                  </div>
                  {groupCommitFiles
                    ? renderCommitTreeNodes(commitFilesTree, 1)
                    : commitDetail.files.map((raw) => {
                        const activeFile = selectedCommitFilePath === raw.path;
                        const meta = statusMeta(raw.status);
                        return (
                          <div key={raw.path} className="px-1">
                            <Button
                              variant="ghost"
                              size="xs"
                              aria-pressed={activeFile}
                              className="w-full"
                              onClick={() => setSelectedCommitFilePath(raw.path)}
                              onDoubleClick={() => void openCommitOverlayDiff(raw)}
                              title={raw.path}
                            >
                              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                                <FileTypeIcon path={raw.path} />
                                <span
                                  className={cn(
                                    "min-w-0 flex-1 truncate font-mono text-caption",
                                    activeFile ? "text-selected-content" : meta.textClass,
                                  )}
                                >
                                  {fileNameOf(raw.path)}
                                </span>
                                <span className="tabular-nums shrink-0 font-mono text-micro">
                                  {raw.binary ? (
                                    <span className="text-content-tertiary">BIN</span>
                                  ) : (
                                    <>
                                      <span className="text-status-success">+{raw.additions}</span>{" "}
                                      <span className="text-status-error">−{raw.deletions}</span>
                                    </>
                                  )}
                                </span>
                              </span>
                            </Button>
                          </div>
                        );
                      })}
                </>
              )}
            </div>

            {commitDetail && (
              <div className="shrink-0 border-t border-line-subtle bg-surface-base p-3">
                <div className="font-mono text-caption font-semibold text-content-primary">
                  {commitDetail.message}
                </div>
                {commitDetail.body && (
                  <p className="mt-1 mb-0 max-h-16 overflow-y-auto text-meta whitespace-pre-wrap text-content-secondary">
                    {commitDetail.body}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1 text-meta text-content-secondary">
                  <Button
                    variant="secondary"
                    size="xs"
                    title="复制提交哈希"
                    onClick={copyCommitHash}
                  >
                    <span className="font-mono">{commitDetail.shortHash}</span>
                    {copiedHash ? (
                      <CheckIcon className="size-3 text-status-success" aria-hidden="true" />
                    ) : (
                      <CopyIcon className="size-3 text-content-tertiary" aria-hidden="true" />
                    )}
                  </Button>
                  <span>
                    作者 {commitDetail.author}
                    {commitDetail.email ? ` <${commitDetail.email}>` : ""},{" "}
                    {formatFullDate(commitDetail.date)}
                  </span>
                </div>

                {commitDetail.refs.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {commitDetail.refs.map((r) => (
                      <span
                        key={`${r.kind}:${r.label}`}
                        className="inline-flex items-center gap-1 rounded-tiny border border-line-subtle bg-surface-panel px-1.5 py-0.5 font-mono text-micro text-content-primary"
                      >
                        <TagIcon
                          className={cn(
                            "size-2.75",
                            r.kind === "head"
                              ? "text-status-warning"
                              : r.kind === "branch"
                                ? "text-status-success"
                                : r.kind === "remote"
                                  ? "text-tag-purple"
                                  : "text-content-tertiary",
                          )}
                          aria-hidden="true"
                        />
                        {r.label}
                      </span>
                    ))}
                  </div>
                )}

                {commitDetail.branches.length > 0 && (
                  <p className="mt-2 mb-0 text-meta text-content-tertiary">
                    在 {commitDetail.branches.length} 个分支中:{" "}
                    {commitDetail.branches.slice(0, 6).join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: LOCAL CHANGES */
        <div className={cn("flex min-h-0 flex-1 overflow-hidden", isWide ? "flex-row" : "flex-col")}>
          <div
            style={!isWide ? { height: "46%" } : undefined}
            className={cn(
              "flex min-h-0 flex-col bg-surface-panel",
              isWide
                ? "w-72 shrink-0 border-r border-line-subtle"
                : "shrink-0 border-b border-line-subtle",
            )}
          >
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {!snapshot?.changes.length ? (
                <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 p-5 text-center">
                  <CheckIcon className="size-6 text-status-success" aria-hidden="true" />
                  <p className="m-0 text-ui font-medium text-content-primary">工作区干净</p>
                  <p className="m-0 text-caption text-content-secondary">
                    当前分支暂无未提交的文件改动。
                  </p>
                </div>
              ) : (
                <>
                  {trackedChanges.length > 0 && (
                    <div>
                      <div className="flex h-7 items-center gap-1 px-1.5 text-caption font-medium text-content-primary">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          role="checkbox"
                          aria-checked={allTrackedChecked}
                          aria-label="全选已跟踪变更"
                          onClick={() =>
                            setGroupChecked(
                              trackedChanges.map((f) => f.path),
                              !allTrackedChecked,
                            )
                          }
                        >
                          {allTrackedChecked ? (
                            <SquareCheckIcon className="size-3.5 text-content-primary" aria-hidden="true" />
                          ) : (
                            <SquareIcon className="size-3.5 text-content-tertiary" aria-hidden="true" />
                          )}
                        </Button>
                        <span>Changes</span>
                        <span className="tabular-nums text-meta text-content-tertiary">
                          {trackedChanges.length} 个文件
                        </span>
                      </div>
                      {renderLocalTreeNodes(trackedTree, 1)}
                    </div>
                  )}

                  {untrackedChanges.length > 0 && (
                    <div className="mt-1">
                      <div className="flex h-7 items-center gap-1 px-1.5 text-caption font-medium text-content-secondary">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          role="checkbox"
                          aria-checked={allUntrackedChecked}
                          aria-label="全选未跟踪文件"
                          onClick={() =>
                            setGroupChecked(
                              untrackedChanges.map((f) => f.path),
                              !allUntrackedChecked,
                            )
                          }
                        >
                          {allUntrackedChecked ? (
                            <SquareCheckIcon className="size-3.5 text-content-primary" aria-hidden="true" />
                          ) : (
                            <SquareIcon className="size-3.5 text-content-tertiary" aria-hidden="true" />
                          )}
                        </Button>
                        <span>Unversioned Files</span>
                        <span className="tabular-nums text-meta text-content-tertiary">
                          {untrackedChanges.length} 个文件
                        </span>
                      </div>
                      {renderLocalTreeNodes(untrackedTree, 1)}
                    </div>
                  )}
                </>
              )}
            </div>

            <form
              onSubmit={(e) => void handleCommit(e, false)}
              className="shrink-0 border-t border-line-subtle p-2.5"
            >
              <label htmlFor="sololab-git-commit-msg" className="sr-only">
                提交说明
              </label>
              <Textarea
                id="sololab-git-commit-msg"
                size="sm"
                placeholder="输入提交说明（⌘+Enter 提交）…"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="sololab-git-amend"
                  className="inline-flex cursor-pointer items-center gap-2 text-caption text-content-secondary"
                >
                  <Switch
                    id="sololab-git-amend"
                    checked={amend}
                    onChange={(e) => setAmend(e.target.checked)}
                  />
                  <span>Amend</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={
                      Boolean(busyAction) ||
                      !commitMessage.trim() ||
                      (!checkedPaths.length && !amend)
                    }
                  >
                    提交 ({checkedPaths.length})
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      Boolean(busyAction) ||
                      !commitMessage.trim() ||
                      (!checkedPaths.length && !amend)
                    }
                    onClick={(e) => void handleCommit(e, true)}
                  >
                    提交并推送
                  </Button>
                </div>
              </div>
            </form>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <GitDiffView
              target={localTarget}
              diffData={localDiff}
              loading={localDiffLoading}
              error={localDiffError}
              wide={isThreeCol}
              discardBusy={Boolean(busyAction)}
              onDiscardFile={
                selectedLocalFile ? () => void handleDiscard(selectedLocalFile) : undefined
              }
              onQuoteToChat={
                onInsertIntoChat ? (text) => onInsertIntoChat({ text }) : undefined
              }
            />
          </div>
        </div>
      )}

      {/* Commit Log Diff Overlay */}
      {overlayFile && commitDetail && (
        <div className="absolute inset-0 z-20 flex flex-col bg-surface-base">
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-surface-panel px-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Button variant="ghost" size="xs" onClick={() => setOverlayFile(null)}>
                <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
                返回日志
              </Button>
              <span className="h-3.5 border-l border-line" />
              <code className="font-mono text-meta text-content-tertiary">
                {commitDetail.shortHash}
              </code>
              <span className="truncate text-caption text-content-secondary">
                {commitDetail.message}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="上一个文件"
                onClick={() => stepOverlayFile(-1)}
              >
                <ChevronUpIcon className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="下一个文件"
                onClick={() => stepOverlayFile(1)}
              >
                <ChevronDownIcon className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="关闭差异预览"
                onClick={() => setOverlayFile(null)}
              >
                <XIcon className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <GitDiffView
            target={overlayTarget}
            diffData={overlayDiff}
            loading={overlayDiffLoading}
            error={overlayDiffError}
            wide={isWide}
            onQuoteToChat={onInsertIntoChat ? (text) => onInsertIntoChat({ text }) : undefined}
          />
        </div>
      )}

      {/* Action feedback toast */}
      {(notice || busyAction) && (
        <div
          role="status"
          className="absolute right-3 bottom-3 z-30 flex max-w-sm items-center gap-2 rounded-panel border border-line bg-surface-raised px-3 py-1.5 text-caption text-content-primary shadow-floating"
        >
          {busyAction ? (
            <RotateCcwIcon className="size-3.5 shrink-0 animate-spin text-content-secondary" aria-hidden="true" />
          ) : (
            <CheckIcon className="size-3.5 shrink-0 text-status-success" aria-hidden="true" />
          )}
          <span className="truncate">{busyAction ?? notice}</span>
          {!busyAction && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="关闭通知"
              onClick={() => setNotice(null)}
            >
              <XIcon className="size-3" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
