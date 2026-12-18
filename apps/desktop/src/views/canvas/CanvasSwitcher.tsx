import { ChevronDownIcon, FolderIcon, FolderOpenIcon, FolderXIcon, PanelsTopLeftIcon, PlusIcon } from "lucide-react";
import type { WorkspaceProject } from "@sololab/shared-types";
import { ActionMenu } from "@sololab/ui";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import type { useLibrary } from "./CanvasLibrary";

export type ProjectPickerProps = {
  projects: WorkspaceProject[];
  workspaceId: string | null;
  onProject: (id?: string | null) => void;
};

export function CanvasSwitcher({ projects, workspaceId, onProject, library, blocked, onCreate }: ProjectPickerProps & {
  library: ReturnType<typeof useLibrary>;
  blocked: boolean;
  onCreate: () => void;
}) {
  const project = projects.find(({ id }) => id === workspaceId);
  const { current, boards, storage } = library;

  async function switchProject(id?: string | null) {
    if (id === workspaceId) return;
    try {
      await storage.flush();
    } catch {
      // CanvasSession displays the save error and keeps unsaved changes visible.
      return;
    }
    onProject(id);
  }

  return (
    <div className="canvas-switcher" role="group" aria-label="项目与画布">
      <ActionMenu label="切换项目" align="start" side="bottom" disabled={blocked}
        className="max-h-72 w-60 overflow-y-auto"
        items={[
          { label: "无项目", icon: FolderXIcon, checked: workspaceId === null, action: () => void switchProject(null) },
          ...projects.map((item) => ({
            label: item.name, title: item.rootPath, icon: FolderIcon, checked: item.id === workspaceId,
            action: () => void switchProject(item.id),
          })),
          ...(isTauriRuntime() ? [null, {
            label: "打开文件夹…", icon: FolderOpenIcon, action: () => void switchProject(),
          }] : []),
        ]}>
        <button type="button" title={project?.rootPath ?? "无项目"} aria-label={`切换项目，当前为${project?.name ?? "无项目"}`}>
          <FolderIcon /><span className="truncate">{project?.name ?? "无项目"}</span><ChevronDownIcon />
        </button>
      </ActionMenu>
      <span className="h-4 shrink-0 border-l border-oreo-border" />
      <ActionMenu label="切换画布" align="start" side="bottom" disabled={blocked}
        className="max-h-72 w-56 overflow-y-auto"
        items={[
          { label: "新建画布", icon: PlusIcon, action: onCreate },
          null,
          ...boards.map((board) => ({
            label: board.name, icon: PanelsTopLeftIcon, checked: board.id === current.id,
            action: () => {
              if (board.id !== current.id) library.persist({ boards, active: board.id });
            },
          })),
        ]}>
        <button type="button" title={current.name} aria-label={`切换画布，当前为${current.name}`}>
          <PanelsTopLeftIcon /><span className="truncate">{current.name}</span><ChevronDownIcon />
        </button>
      </ActionMenu>
    </div>
  );
}
