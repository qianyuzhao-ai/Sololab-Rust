import { Folder, GitBranch, FolderOpen } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "../../ui/dropdown-menu";
import folder from "./icons/folder.svg";
import branch from "./icons/branch.svg";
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
  return (
    <div className="flex h-[18px] min-w-0 items-center gap-4 px-3 text-[13px] leading-[18px] font-medium">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={locked}
          className="-mx-1 flex h-6 min-w-0 enabled:cursor-pointer items-center gap-1.5 rounded-lg px-1 hover:bg-oreo-hover"
          title={project?.rootPath}
        >
          <img src={folder} alt="" className="shrink-0 dark:invert" />
          <span className="truncate">{project?.name ?? "无项目"}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="max-h-72 w-72 overflow-auto"
        >
          <DropdownMenuLabel>项目文件夹</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => selectProject(null)}>
            <FolderOpen />
            无项目
          </DropdownMenuItem>
          {projects.map((p) => (
            <DropdownMenuItem
              key={p.id}
              title={p.rootPath}
              onSelect={() => selectProject(p.id)}
            >
              <Folder />
              <span className="truncate">{p.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => selectProject()}>
            <FolderOpen />
            打开文件夹…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {context?.branch && (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={locked || !selectBranch || !context.branches.length}
            className="-mx-1 flex h-6 min-w-0 items-center gap-[5px] rounded-lg px-1 text-xs font-normal text-oreo-secondary enabled:cursor-pointer hover:bg-oreo-hover"
          >
            <img src={branch} alt="" className="shrink-0 dark:invert" />
            <span className="truncate">{context.branch}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="top"
            className="max-h-72 w-64 overflow-auto"
          >
            <DropdownMenuLabel>本地分支</DropdownMenuLabel>
            {context.branches.map((b) => (
              <DropdownMenuItem
                key={b}
                disabled={b === context.branch}
                onSelect={() => selectBranch?.(b)}
              >
                <GitBranch />
                <span className="truncate">{b}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
