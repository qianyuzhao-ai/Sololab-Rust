import { useState, type FormEvent } from "react";
import {
  FileDiffIcon,
  GlobeIcon,
  Maximize2Icon,
  Minimize2Icon,
  MoreHorizontalIcon,
  PanelRightCloseIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldAlertIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import {
  Badge,
  Button,
  Input,
  PermissionApprovalCard,
  UnifiedDiffViewer,
  cn,
  type TerminalLiveOutput,
} from "@sololab/ui";
import type {
  FileChangeRecord,
  PendingPermissionRequest,
} from "@sololab/shared-types";
import type { InspectorTab } from "../stores/workbenchStore";

export interface InspectorProps {
  open: boolean;
  tab: InspectorTab;
  focusedDiffChangeId: string | null;
  focusedTerminalId: string | null;
  onSelectTab: (tab: InspectorTab) => void;
  onClose: () => void;
  pendingPermissions: PendingPermissionRequest[];
  fileChanges: FileChangeRecord[];
  terminals: Record<string, TerminalLiveOutput>;
  rollingBackIds: Record<string, boolean>;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onRollbackChange: (sessionId: string, changeId: string) => void;
}

export function Inspector({
  open,
  tab,
  focusedDiffChangeId,
  focusedTerminalId,
  onSelectTab,
  onClose,
  pendingPermissions,
  fileChanges,
  terminals,
  rollingBackIds,
  onResolvePermission,
  onRollbackChange,
}: InspectorProps) {
  const [launcherQuery, setLauncherQuery] = useState("");
  const [browserUrl, setBrowserUrl] = useState("http://localhost:1420");
  const [browserInput, setBrowserInput] = useState("http://localhost:1420");
  const [browserKey, setBrowserKey] = useState(0);
  const [expanded, setExpanded] = useState(false);

  if (!open) return null;

  const terminalList = Object.values(terminals);
  const totalAdditions = fileChanges.reduce((acc, c) => acc + c.additions, 0);
  const totalDeletions = fileChanges.reduce((acc, c) => acc + c.deletions, 0);

  const handleOmniboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    const raw = launcherQuery.trim();
    if (!raw) return;

    if (
      raw.startsWith("http://") ||
      raw.startsWith("https://") ||
      raw.startsWith("localhost:") ||
      raw.startsWith("127.0.0.1:")
    ) {
      const normalized =
        raw.startsWith("http://") || raw.startsWith("https://")
          ? raw
          : `http://${raw}`;
      setBrowserUrl(normalized);
      setBrowserInput(normalized);
      onSelectTab("browser");
      return;
    }

    // Otherwise jump to diffs filtered/highlighted
    onSelectTab("diffs");
  };

  const handleBrowserNavigate = (e: FormEvent) => {
    e.preventDefault();
    const raw = browserInput.trim();
    if (!raw) return;
    const normalized =
      raw.startsWith("http://") || raw.startsWith("https://")
        ? raw
        : `http://${raw}`;
    setBrowserUrl(normalized);
    setBrowserInput(normalized);
    setBrowserKey((k) => k + 1);
  };

  const visibleTabs: Array<{
    id: InspectorTab;
    label: string;
    icon: typeof PlusIcon;
    badge?: number;
  }> = [
    {
      id: "diffs",
      label: "变更审查",
      icon: FileDiffIcon,
      badge: fileChanges.length > 0 ? fileChanges.length : undefined,
    },
    {
      id: "terminals",
      label: "终端",
      icon: TerminalSquareIcon,
      badge: terminalList.length > 0 ? terminalList.length : undefined,
    },
    { id: "browser", label: "浏览器", icon: GlobeIcon },
  ];

  if (pendingPermissions.length > 0 || tab === "permissions") {
    visibleTabs.push({
      id: "permissions",
      label: "审批",
      icon: ShieldAlertIcon,
      badge: pendingPermissions.length,
    });
  }

  const filteredFileChanges = launcherQuery.trim()
    ? fileChanges.filter((c) =>
        c.filePath.toLowerCase().includes(launcherQuery.trim().toLowerCase()),
      )
    : fileChanges;

  return (
    <aside
      className={cn(
        "flex h-full min-w-[320px] flex-col border-l border-oreo-border-subtle bg-oreo-base transition-[width] duration-150",
        expanded ? "w-[600px]" : "w-[468px]",
      )}
    >
      {/* Extension Tab Bar (Figma: 02 · 基础框架 三栏扩展工作台) */}
      <div
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-oreo-border-subtle px-3 pb-[3px]"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {tab === "launcher" ? (
            <div className="inline-flex h-7 w-[188px] shrink-0 items-center justify-between rounded-oreo-control border border-oreo-border-subtle bg-oreo-elevated px-2.5 text-xs font-medium text-foreground">
              <span className="inline-flex items-center gap-1.5">
                <PlusIcon className="size-[13px] text-oreo-secondary" strokeWidth={1.75} />
                <span>新标签页</span>
              </span>
              <button
                aria-label="关闭扩展栏"
                className="inline-flex size-4 cursor-pointer items-center justify-center rounded text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
                onClick={onClose}
                type="button"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ) : (
            <>
              {visibleTabs.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <div
                    className={cn(
                      "group inline-flex h-7 shrink-0 items-center gap-1 rounded-oreo-control border px-2 text-xs font-medium transition-colors",
                      active
                        ? "border-oreo-border-subtle bg-oreo-elevated text-foreground"
                        : "border-transparent bg-transparent text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                    )}
                    key={item.id}
                  >
                    <button
                      className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 text-inherit outline-none"
                      onClick={() => onSelectTab(item.id)}
                      type="button"
                    >
                      <Icon
                        className={cn(
                          "size-[13px] shrink-0",
                          item.id === "permissions" &&
                            pendingPermissions.length > 0 &&
                            !active
                            ? "text-status-warning"
                            : "text-oreo-secondary",
                        )}
                        strokeWidth={1.75}
                      />
                      <span className="whitespace-nowrap">{item.label}</span>
                      {typeof item.badge === "number" ? (
                        <span className="tabular-nums font-mono text-[10.5px] text-oreo-tertiary">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  </div>
                );
              })}

              <Button
                aria-label="打开新标签页"
                className="size-7 shrink-0 rounded-oreo-control text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
                onClick={() => onSelectTab("launcher")}
                size="icon-sm"
                title="新标签页"
                type="button"
                variant="ghost"
              >
                <PlusIcon className="size-3.5" strokeWidth={1.75} />
              </Button>
            </>
          )}
        </div>

        {/* Pane Controls (Expand Width + Toggle Pane Button) */}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label={expanded ? "还原右栏宽度" : "加宽右栏工作台"}
            className="size-6 rounded-[6px] text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
            onClick={() => setExpanded((v) => !v)}
            size="icon-xs"
            title={expanded ? "标准宽度" : "宽屏模式 (600px)"}
            type="button"
            variant="ghost"
          >
            {expanded ? (
              <Minimize2Icon className="size-[13px]" strokeWidth={1.75} />
            ) : (
              <Maximize2Icon className="size-[13px]" strokeWidth={1.75} />
            )}
          </Button>
          <Button
            aria-label="收起右侧扩展工作台"
            className="size-6 rounded-[7px] bg-oreo-elevated text-oreo-secondary hover:bg-oreo-subtle hover:text-foreground"
            onClick={onClose}
            size="icon-xs"
            title="收起右栏"
            type="button"
            variant="ghost"
          >
            <PanelRightCloseIcon className="size-3.5" strokeWidth={1.75} />
          </Button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="sl-code-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {tab === "launcher" ? (
          /* New Tab Body (Figma: Search or URL Omnibox + "打开" Launcher Cards) */
          <div className="flex flex-1 flex-col gap-7 px-9 pt-[112px] pb-12">
            <form onSubmit={handleOmniboxSubmit}>
              <div className="flex h-[42px] w-full items-center gap-2.5 rounded-[22px] border border-oreo-border bg-oreo-elevated px-4 transition-colors focus-within:border-oreo-border-focus/50">
                <SearchIcon
                  className="size-[15px] shrink-0 text-oreo-tertiary"
                  strokeWidth={1.75}
                />
                <input
                  aria-label="搜索文件或输入 URL"
                  className="w-full min-w-0 border-none bg-transparent text-[13px] text-foreground placeholder:text-oreo-tertiary outline-none"
                  onChange={(e) => setLauncherQuery(e.target.value)}
                  placeholder="搜索文件或输入 URL"
                  type="text"
                  value={launcherQuery}
                />
              </div>
            </form>

            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[12.5px] font-medium text-oreo-secondary">
                  打开
                </span>
                <MoreHorizontalIcon className="size-3.5 text-oreo-tertiary" />
              </div>

              <div className="flex flex-wrap items-start gap-3">
                {[
                  {
                    id: "terminals" as const,
                    icon: TerminalSquareIcon,
                    title: "终端",
                    count: terminalList.length,
                  },
                  {
                    id: "browser" as const,
                    icon: GlobeIcon,
                    title: "浏览器",
                    count: 0,
                  },
                  {
                    id: "diffs" as const,
                    icon: FileDiffIcon,
                    title: "变更审查",
                    count: fileChanges.length,
                  },
                  ...(pendingPermissions.length > 0
                    ? [
                        {
                          id: "permissions" as const,
                          icon: ShieldAlertIcon,
                          title: "权限队列",
                          count: pendingPermissions.length,
                        },
                      ]
                    : []),
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      className="group flex h-[86px] w-[116px] cursor-pointer flex-col items-start justify-between rounded-[14px] border border-oreo-border-subtle bg-oreo-elevated p-3.5 text-left transition-colors hover:border-oreo-border hover:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                      key={card.id}
                      onClick={() => onSelectTab(card.id)}
                      type="button"
                    >
                      <div className="flex w-full items-center justify-between">
                        <Icon
                          className="size-4 text-oreo-secondary transition-colors group-hover:text-foreground"
                          strokeWidth={1.75}
                        />
                        {card.count > 0 ? (
                          <span className="tabular-nums font-mono text-[10.5px] text-oreo-tertiary">
                            {card.count}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[13px] font-medium text-foreground">
                        {card.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : tab === "diffs" ? (
          <div className="flex flex-col gap-3 p-4">
            {fileChanges.length === 0 ? (
              <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
                当前会话尚无文件变更快照。点击主对话区中的文件变更条「在右栏查看变更」，将在此处定位并展开完整 Unified Diff。
              </div>
            ) : (
              <>
                <div className="tabular-nums flex items-center justify-between px-0.5 text-xs text-oreo-secondary">
                  <span>
                    本轮涉及 {filteredFileChanges.length} 个文件变更
                  </span>
                  <span className="font-mono">
                    <span className="text-status-success">
                      +{totalAdditions}
                    </span>{" "}
                    /{" "}
                    <span className="text-status-error">-{totalDeletions}</span>
                  </span>
                </div>

                {filteredFileChanges.map((change, idx) => (
                  <UnifiedDiffViewer
                    change={change}
                    defaultExpanded={
                      change.id === focusedDiffChangeId || idx === 0
                    }
                    focused={change.id === focusedDiffChangeId}
                    key={change.id}
                    onRollback={onRollbackChange}
                    rollingBack={Boolean(rollingBackIds[change.id])}
                  />
                ))}
              </>
            )}
          </div>
        ) : tab === "terminals" ? (
          <div className="flex flex-col gap-3 p-4">
            {terminalList.length === 0 ? (
              <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
                当前会话尚无运行或已完成的命令终端流。
              </div>
            ) : (
              terminalList.map((term) => {
                const isFocused = term.terminalId === focusedTerminalId;
                const exitCode = term.exitStatus?.exitCode;
                return (
                  <div
                    className={cn(
                      "overflow-hidden rounded-oreo-card-md border border-oreo-border-subtle bg-oreo-elevated p-1",
                      isFocused && "sl-diff-focused",
                    )}
                    key={term.terminalId}
                  >
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <code className="truncate font-mono text-xs font-medium text-foreground">
                        $ {term.command}
                      </code>
                      <Badge
                        className="h-[18px] px-1.5 font-mono text-[10px]"
                        variant={
                          exitCode === 0
                            ? "mint"
                            : exitCode === undefined || exitCode === null
                              ? "progress"
                              : "destructive"
                        }
                      >
                        {exitCode !== undefined && exitCode !== null
                          ? `exit ${exitCode}`
                          : "running"}
                      </Badge>
                    </div>
                    <pre className="sl-code-scroll m-0 max-h-[420px] overflow-auto rounded-oreo-card-sm border border-oreo-border-subtle bg-[#141416] p-3 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap text-zinc-200">
                      {term.output}
                    </pre>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === "browser" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <form
              className="flex items-center gap-1.5 border-b border-oreo-border-subtle bg-oreo-elevated px-3 py-2"
              onSubmit={handleBrowserNavigate}
            >
              <Button
                aria-label="刷新预览"
                className="size-7 rounded-oreo-control text-oreo-secondary"
                onClick={() => setBrowserKey((k) => k + 1)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <RefreshCwIcon className="size-3.5" />
              </Button>
              <Input
                aria-label="本地预览 URL"
                className="h-7 flex-1 font-mono text-xs"
                onChange={(e) => setBrowserInput(e.target.value)}
                placeholder="http://localhost:1420"
                value={browserInput}
              />
              <Button size="sm" type="submit" variant="outline">
                访问
              </Button>
            </form>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-oreo-elevated p-4">
              <div className="flex size-full flex-col overflow-hidden rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-surface">
                <iframe
                  className="size-full border-0"
                  key={browserKey}
                  sandbox="allow-scripts allow-same-origin allow-forms"
                  src={browserUrl}
                  title="Sololab 本地预览浏览器"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            {pendingPermissions.length === 0 ? (
              <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-4 text-xs leading-relaxed text-oreo-secondary">
                当前没有待处理的权限审批请求。
              </div>
            ) : (
              pendingPermissions.map((req) => (
                <PermissionApprovalCard
                  compact
                  key={req.approvalId}
                  onSelectOption={onResolvePermission}
                  request={req}
                />
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
