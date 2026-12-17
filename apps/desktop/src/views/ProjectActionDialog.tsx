import { useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@sololab/ui";
import type { WorkspaceProject } from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";
import { checkWorkspaceRemoval } from "../stores/workspaceRemoval";

export interface ProjectActionDialogProps {
  mode: "remove" | "archive";
  project: WorkspaceProject;
  sessions: SessionViewModel[];
  archivedSessions: SessionViewModel[];
  archiveBusy: boolean;
  onArchiveInPlace: (
    ids: string[],
  ) => Promise<{ done: string[]; failures: string[] }>;
  onConfirmArchiveAll: (ids: string[]) => void;
  onConfirmRemove: (workspaceId: string) => Promise<void>;
  onClose: () => void;
}

export function ProjectActionDialog({
  mode,
  project,
  sessions,
  archivedSessions,
  archiveBusy,
  onArchiveInPlace,
  onConfirmArchiveAll,
  onConfirmRemove,
  onClose,
}: ProjectActionDialogProps) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const check = checkWorkspaceRemoval(sessions, project.id);
  const archivedCount = archivedSessions.filter(
    (s) => s.workspaceId === project.id,
  ).length;
  const busy = removing || archiveBusy;

  async function handleArchiveRemaining() {
    if (!check.archivableIds.length || busy) return;
    setError("");
    try {
      const { failures } = await onArchiveInPlace(check.archivableIds);
      if (failures.length) {
        setError(`${failures.length} 个对话归档失败：${failures[0]}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRemove() {
    if (!check.removable || busy) return;
    setError("");
    setRemoving(true);
    try {
      await onConfirmRemove(project.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoving(false);
    }
  }

  function handleArchiveAll() {
    if (!check.archivableIds.length || busy) return;
    const ids = check.archivableIds;
    onClose();
    onConfirmArchiveAll(ids);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="w-[420px] gap-0 rounded-[18px] bg-oreo-base p-6"
      >
        {mode === "remove" ? (
          check.removable ? (
            <>
              <DialogTitle>移除项目</DialogTitle>
              <DialogDescription className="mt-2 text-[13px] leading-5">
                {archivedCount > 0
                  ? `从侧边栏移除「${project.name}」？该项目下的 ${archivedCount} 个已归档对话和本地文件都会保留。`
                  : `从侧边栏移除「${project.name}」？本地文件夹不会被删除。`}
              </DialogDescription>
              <p
                className="mt-2 truncate text-xs text-oreo-tertiary"
                title={project.rootPath}
              >
                {project.rootPath}
              </p>
              {error && (
                <p role="alert" className="mt-3 text-xs text-status-error">
                  {error}
                </p>
              )}
              <div className="mt-5 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={onClose}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleRemove()}
                >
                  {removing ? "正在移除…" : "移除项目"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogTitle>请先归档项目下的对话</DialogTitle>
              <DialogDescription className="mt-2 text-[13px] leading-5">
                「{project.name}」下还有 {check.activeCount} 个未归档对话，需将该项目下的对话全部归档后才能移除。
              </DialogDescription>
              <p className="mt-2 text-xs leading-4 text-oreo-tertiary">
                {check.blockedCount > 0
                  ? `其中 ${check.blockedCount} 个对话正在执行、等待审批或尚未就绪，暂无法归档。`
                  : "Codex 会同步原生归档，其他 CLI 仅在 SoloLab 中隐藏。"}
              </p>
              {error && (
                <p role="alert" className="mt-3 text-xs text-status-error">
                  {error}
                </p>
              )}
              <div className="mt-5 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={onClose}
                >
                  {check.archivableIds.length ? "取消" : "知道了"}
                </Button>
                {check.archivableIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleArchiveRemaining()}
                  >
                    {archiveBusy
                      ? "正在归档…"
                      : check.blockedCount > 0
                        ? `归档其余 ${check.archivableIds.length} 个对话`
                        : "归档全部对话"}
                  </Button>
                )}
              </div>
            </>
          )
        ) : (
          <>
            <DialogTitle>归档项目下的所有聊天</DialogTitle>
            <DialogDescription className="mt-2 text-[13px] leading-5">
              {check.archivableIds.length > 0
                ? `归档「${project.name}」下的 ${check.archivableIds.length} 个会话？${
                    check.blockedCount > 0
                      ? `另有 ${check.blockedCount} 个忙碌或不支持的会话将跳过。`
                      : ""
                  }`
                : `「${project.name}」下目前没有可归档的会话。`}
            </DialogDescription>
            {check.archivableIds.length > 0 && (
              <p className="mt-2 text-xs leading-4 text-oreo-tertiary">
                Codex 会同步原生归档，其他 CLI 仅在 SoloLab 中隐藏。
              </p>
            )}
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={onClose}
              >
                取消
              </Button>
              {check.archivableIds.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={handleArchiveAll}
                >
                  归档 {check.archivableIds.length} 个会话
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
