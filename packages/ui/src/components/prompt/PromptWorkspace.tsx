import { Button } from "../../ui/button";
import { ChevronDown, Folder, FolderOpen, FolderX, GitBranch } from "lucide-react";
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
  const ProjectIcon = project ? FolderOpen : Folder;
  return (
    <div className="flex min-w-0 max-w-full items-center gap-0.5">
      <ActionMenu
        label="项目文件夹"
        align="start"
        side="top"
        className="w-72"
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
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 shrink"
          title={project?.rootPath}
        >
          <ProjectIcon aria-hidden="true" />
          <span className="truncate">{project?.name ?? "无项目"}</span>
          <ChevronDown className="size-3 text-content-tertiary" aria-hidden="true" />
        </Button>
      </ActionMenu>
      {context?.branch && (
        <ActionMenu
          label="本地分支"
          align="start"
          side="top"
          className="w-64"
          disabled={locked || !selectBranch || !context.branches.length}
          items={context.branches.map((branch) => ({
            label: branch,
            icon: GitBranch,
            disabled: branch === context.branch,
            action: () => selectBranch?.(branch),
          }))}
        >
          <Button variant="ghost" size="sm" className="min-w-0 shrink">
            <GitBranch className="size-3.25 shrink-0" />
            <span className="truncate">{context.branch}</span>
          </Button>
        </ActionMenu>
      )}
    </div>
  );
}
