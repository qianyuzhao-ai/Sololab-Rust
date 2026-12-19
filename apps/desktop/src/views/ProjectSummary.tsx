import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronRight, FolderGit2, GitBranch, Globe, Square, X } from "lucide-react";
import { Button } from "@sololab/ui";
import type { ProjectProcess, WorkspaceProject } from "@sololab/shared-types";
import { listProjectProcesses, stopProjectProcess } from "../bridge/tauriBridge";

function processOutput(process: ProjectProcess) {
  const text = process.output?.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  const address = text?.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/\s]|$)(?::\d+)?(?:\/[^\s<>"'`\x1b]*)?/i)?.[0];
  return { text, url: process.url ?? address?.replace("://0.0.0.0", "://localhost") };
}

interface SummaryProps {
  workspace: WorkspaceProject;
  branch?: string | null;
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onPreview: (url: string) => void;
}

export function ProjectSummary({ workspace, branch, trigger, onClose, onPreview }: SummaryProps) {
  const panel = useRef<HTMLElement>(null);
  const [items, setItems] = useState<ProjectProcess[]>();
  const [expanded, setExpanded] = useState<string>();
  const [pending, setPending] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [stopError, setStopError] = useState("");
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      const version = revision.current;
      try {
        const rows = await listProjectProcesses(workspace.id);
        if (active && version === revision.current) {
          setItems(rows);
          setLoadError("");
        }
      } catch (error) {
        if (active) setLoadError(String(error));
      }
      if (active) timer = window.setTimeout(refresh, 2000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workspace.id]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (panel.current && getComputedStyle(panel.current).position === "absolute"
        && !panel.current.contains(target) && !trigger.current?.contains(target)) onClose();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [trigger, onClose]);

  async function stop(rows: ProjectProcess[]) {
    setStopError("");
    setPending((ids) => [...ids, ...rows.map((row) => row.id)]);
    await Promise.all(rows.map(async ({ id, command }) => {
      try {
        await stopProjectProcess(workspace.id, id);
        revision.current++;
        setItems((current) => current?.filter((row) => row.id !== id));
      } catch (error) {
        setStopError(`${command} · ${String(error)}`);
      } finally {
        setPending((ids) => ids.filter((value) => value !== id));
      }
    }));
  }

  function preview(url: string) {
    if (panel.current && getComputedStyle(panel.current).position === "absolute") onClose();
    onPreview(url);
  }

  return (
    <aside id="project-summary" aria-label="项目摘要" ref={panel} className="sl-project-summary overflow-auto p-4">
      <div className="mb-3 flex items-center justify-between">
        <strong>项目摘要</strong>
        <Button size="icon-sm" variant="ghost" aria-label="关闭摘要" onClick={() => {
          onClose();
          trigger.current?.focus();
        }}><X /></Button>
      </div>
      <div className="flex items-start gap-3">
        <FolderGit2 className="mt-0.5 size-icon-md shrink-0 text-content-secondary" />
        <div className="min-w-0">
          <div className="truncate font-semibold" title={workspace.name}>{workspace.name}</div>
          <div className="mt-0.5 break-all text-caption text-content-secondary">{workspace.rootPath}</div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <GitBranch className="size-icon-md shrink-0 text-content-secondary" />
        <span className="shrink-0">Git 分支</span>
        <code title={branch ?? undefined} className="truncate rounded-tiny bg-surface-muted px-1.5">{branch ?? "—"}</code>
      </div>
      <div className="mt-4 flex items-center gap-2 border-t pt-4">
        <strong className="shrink-0">后台进程</strong>
        <span className="mr-auto text-caption text-content-secondary" role="status">
          {items?.length ? `${items.length} 个运行中` : loadError ? "" : items ? "暂无运行中的进程" : "读取中…"}
        </span>
        {items && items.length > 1 && (
          <Button variant="ghost" size="xs" disabled={pending.length > 0} onClick={() => void stop(items)}>全部停止</Button>
        )}
      </div>
      {(loadError || stopError) && <p role="alert" className="mt-2 break-all text-caption text-status-error">{loadError || stopError}</p>}
      {items?.map((item) => {
        const { id, command, elapsedSeconds } = item;
        const { url, text } = processOutput(item);
        const open = expanded === id;
        const stopping = pending.includes(id);
        return (
          <section key={id} className="mt-1.5">
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <Button variant="ghost" size="sm" className="w-full" aria-expanded={open}
                  title={command} aria-label={command + (stopping ? "，停止中" : "，运行中，进程详情")}
                  onClick={() => setExpanded(open ? undefined : id)}>
                  <span className={stopping ? "size-2 shrink-0 rounded-pill bg-content-tertiary" : "size-2 shrink-0 rounded-pill bg-status-success"} />
                  <code className="min-w-0 flex-1 truncate text-left text-content-primary">{command}</code>
                  <ChevronRight className={open ? "rotate-90" : undefined} />
                </Button>
              </div>
              {url && <Button variant="ghost" size="icon-sm" aria-label="打开预览" title={url} onClick={() => preview(url)}><Globe /></Button>}
              <Button size="icon-sm" variant="ghost" aria-label={"停止 " + command} title={"停止 " + command}
                disabled={stopping} onClick={() => void stop([item])}><Square /></Button>
            </div>
            {open && <div className="space-y-2 px-2 py-2 text-caption text-content-secondary">
              <div className="tabular-nums">{stopping ? "停止中" : "运行中"} · {Math.floor(elapsedSeconds / 60)} 分 {elapsedSeconds % 60} 秒</div>
              {url && <div><a className="break-all underline underline-offset-2" href={url} onClick={(event) => {
                event.preventDefault();
                preview(url);
              }}>{url}</a></div>}
              <pre className="max-h-56 overflow-auto break-all whitespace-pre-wrap rounded-card bg-surface-terminal p-3 text-caption text-content-terminal">{'$ ' + command + (text ? '\n' + text : '')}</pre>
            </div>}
          </section>
        );
      })}
    </aside>
  );
}
