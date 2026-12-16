import { Folder, GitBranch, ChevronDown, FolderOpen } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "../../ui/dropdown-menu";
import type { ProjectContext, WorkspaceProject } from "@sololab/shared-types";

export interface WorkspaceControls {
  project?: WorkspaceProject | null;
  projects: WorkspaceProject[];
  selectProject: (id?: string) => void;
  context?: ProjectContext;
  selectBranch?: (branch: string) => void;
}

export function PromptWorkspace({
  project,
  projects,
  selectProject,
  context,
  selectBranch,
}: WorkspaceControls) {
  return (
    <div className="-mb-4 flex min-w-0 items-center gap-2 rounded-t-oreo-card-md border border-oreo-border-subtle bg-oreo-elevated px-3 pt-1.5 pb-[22px] text-[13px] font-medium">
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1 hover:bg-oreo-hover"
          title={project?.rootPath}
        >
          <Folder size={16} className="shrink-0 text-oreo-secondary" />
          <span className="truncate">{project?.name ?? "选择项目"}</span>
          <ChevronDown size={13} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="max-h-72 w-72 overflow-auto"
        >
          <DropdownMenuLabel>项目文件夹</DropdownMenuLabel>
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
        <>
          <span className="h-3.5 w-px bg-oreo-border" />
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={!selectBranch || !context.branches.length}
              className="flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-1 enabled:cursor-pointer hover:bg-oreo-hover"
            >
              <GitBranch className="shrink-0 text-oreo-secondary" size={16} />
              <span className="truncate">{context.branch}</span>
              <ChevronDown size={13} />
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
        </>
      )}
    </div>
  );
}
