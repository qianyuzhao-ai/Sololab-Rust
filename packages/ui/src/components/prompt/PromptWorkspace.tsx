import { Folder, FolderOpen, FolderX, GitBranch } from "lucide-react";
import { ActionMenu } from "../../ui/action-menu";
import type { ProjectContext, WorkspaceProject } from "@sololab/shared-types";

export interface WorkspaceControls {
  project?: WorkspaceProject | null;
  projects: WorkspaceProject[];
  locked?: boolean;
  selectProject: (id?: string | null) => void;
  context?: ProjectContext;
  selectBranch?: (branch: string) => void;
}

export function PromptWorkspace({
  project,
  projects,
  selectProject,
  locked,
  context,
  selectBranch,
}: WorkspaceControls) {
  const ProjectIcon = project ? Folder : FolderX;
  return (
    <div className="flex h-[18px] min-w-0 items-center gap-4 pr-3 pl-[9px] text-[13px] leading-[18px] font-medium">
      <ActionMenu
        label="项目文件夹"
        align="start"
        side="top"
        className="max-h-72 w-72 overflow-auto"
        disabled={locked}
        items={[
          { label: "无项目", icon: FolderX, action: () => selectProject(null) },
          ...projects.map((p) => ({
            label: p.name,
            icon: Folder,
            title: p.rootPath,
            action: () => selectProject(p.id),
          })),
          {
            label: "打开文件夹…",
            icon: FolderOpen,
            action: () => selectProject(),
          },
        ]}
      >
        <button
          type="button"
          className="-mr-1 flex h-6 min-w-0 items-center gap-3 rounded-lg pr-1 pl-2 enabled:cursor-pointer hover:bg-oreo-hover"
          title={project?.rootPath}
        >
          <ProjectIcon className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{project?.name ?? "无项目"}</span>
        </button>
      </ActionMenu>
      {context?.branch && (
        <ActionMenu
          label="本地分支"
          align="start"
          side="top"
          className="max-h-72 w-64 overflow-auto"
          disabled={locked || !selectBranch || !context.branches.length}
          items={context.branches.map((branch) => ({
            label: branch,
            icon: GitBranch,
            disabled: branch === context.branch,
            action: () => selectBranch?.(branch),
          }))}
        >
          <button
            type="button"
            className="-mx-1 flex h-6 min-w-0 items-center gap-[5px] rounded-lg px-1 text-xs font-normal text-oreo-secondary enabled:cursor-pointer hover:bg-oreo-hover"
          >
            <GitBranch className="size-[13px] shrink-0" />
            <span className="truncate">{context.branch}</span>
          </button>
        </ActionMenu>
      )}
    </div>
  );
}
