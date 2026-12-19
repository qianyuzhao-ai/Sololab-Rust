import { useState } from "react";
import { ArchiveRestore, RefreshCw } from "lucide-react";
import {
  Button,
  CliBrandLogo,
  providerDisplayName,
  NativeSelect,
  ScrollShadow,
  SearchField,
} from "@sololab/ui";
import type { WorkspaceProject } from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

export interface ArchivedSessionsProps {
  sessions: SessionViewModel[];
  projects: WorkspaceProject[];
  busy: boolean;
  syncError: string;
  syncing: boolean;
  refresh: () => void;
  restore: (id: string) => Promise<void>;
}

export function ArchivedSessions({
  sessions,
  projects,
  busy,
  syncing,
  syncError,
  refresh,
  restore,
}: ArchivedSessionsProps) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("");
  const [project, setProject] = useState("");
  const [message, setMessage] = useState("");
  const filtered = sessions.filter(
    (s) =>
      (!provider || s.provider === provider) &&
      (!project || (s.workspaceId ?? "none") === project) &&
      s.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function recover(session: SessionViewModel) {
    setMessage("");
    try {
      await restore(session.id);
      setMessage(
        "已恢复至「" +
          (projects.find((p) => p.id === session.workspaceId)?.name ?? "最近") +
          "」",
      );
    } catch (err) {
      setMessage("恢复失败，" + String(err));
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        <SearchField
          className="min-w-36 flex-1"
          aria-label="搜索已归档会话"
          placeholder="搜索会话…"
          value={query}
          onValueChange={setQuery}
        />
        <NativeSelect
          className="max-w-28"
          aria-label="筛选项目"
          value={project}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">全部项目</option>
          <option value="none">无项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          className="max-w-28"
          aria-label="筛选 CLI"
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        >
          <option value="">全部 CLI</option>
          {(["agy", "codex", "grok", "pi"] as const).map((id) => (
            <option key={id} value={id}>
              {providerDisplayName(id)}
            </option>
          ))}
        </NativeSelect>
        <Button
          size="icon-sm"
          variant="ghost"
          title="刷新归档列表"
          aria-label="刷新归档列表"
          disabled={busy || syncing}
          onClick={() => {
            setMessage("");
            refresh();
          }}
        >
          <RefreshCw className={syncing ? "motion-safe:animate-spin" : ""} />
        </Button>
      </div>
      {syncError && (
        <p role="alert" className="mb-2 break-all text-caption text-status-warning">
          部分会话同步失败，列表可能不完整。{syncError}
        </p>
      )}
      {message && (
        <p role="status" className="mb-2 break-all text-caption text-content-secondary">
          {message}
        </p>
      )}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-panel border border-line-subtle bg-surface-raised shadow-control">
        <ScrollShadow>
          <div className="divide-y divide-line-subtle px-3">
            {!filtered.length && (
              <p className="py-10 text-center text-content-secondary">
                {syncing
                  ? "正在同步会话…"
                  : sessions.length
                    ? "没有匹配的会话"
                    : "暂无已归档会话"}
              </p>
            )}
            {filtered.map((s) => (
              <div key={s.id} className="flex items-center gap-3 py-3">
                <CliBrandLogo provider={s.provider} size={17} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium" title={s.title}>
                    {s.title}
                  </p>
                  <p
                    className="mt-1 truncate text-caption text-content-secondary"
                    title={s.cwd}
                  >
                    {providerDisplayName(s.provider)} ·{" "}
                    {projects.find((p) => p.id === s.workspaceId)?.name ?? "无项目"}{" "}
                    · {s.provider === "codex" ? "原生归档" : "仅 SoloLab"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={"恢复 " + s.title}
                  onClick={() => void recover(s)}
                >
                  <ArchiveRestore size={14} />
                  恢复
                </Button>
              </div>
            ))}
          </div>
        </ScrollShadow>
      </div>
    </div>
  );
}
