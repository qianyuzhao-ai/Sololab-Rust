import { useState } from "react";
import { TooltipProvider } from "@sololab/ui";
import { SettingsDialog } from "./views/SettingsDialog";
import { tauriBridge } from "./bridge/tauriBridge";
import { useWorkbenchController } from "./stores/workbenchStore";
import { readMenuStyle, saveMenuStyle } from "./views/SidebarMenu";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

export function App() {
  const wb = useWorkbenchController(tauriBridge);
  const [menuStyle, setMenuStyle] = useState(readMenuStyle);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [doctorOpen, setDoctorOpen] = useState(false);

  const [settings, setSettings] = useState<"appearance" | "health" | null>(
    null,
  );
  async function openProject(path?: string) {
    const ws = path
      ? await wb.addWorkspaceByPath(path)
      : await wb.pickAndAddWorkspace();
    if (ws) wb.newChat(ws.id);
    return ws;
  }

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className="sl-workbench flex h-full w-full overflow-hidden text-foreground"
        data-sidebar-open={sidebarOpen}
      >
        <Sidebar
          menuStyle={menuStyle}
          inspectorOpen={wb.inspectorOpen}
          activeSessionId={wb.activeSessionId}
          onAddWorkspacePath={openProject}
          onCreateSession={(id) => wb.newChat(id)}
          onRefresh={wb.refreshSessions}
          syncing={wb.syncing}
          syncError={wb.syncError}
          onSettings={() => setSettings("appearance")}
          onPickWorkspace={() => void openProject()}
          onRemoveWorkspace={(id) => void wb.removeWorkspace(id)}
          onSelectSession={wb.selectSession}
          onStartNewChat={() => wb.newChat(null)}
          onToggleOpen={() => setSidebarOpen((v) => !v)}
          open={sidebarOpen}
          sessions={wb.orderedSessions}
          workspaces={wb.workspaces}
        />

        <SessionStage
          loading={wb.loading}
          projects={wb.workspaces}
          onProject={(id) =>
            id === undefined ? void openProject() : wb.newChat(id)
          }
          activeSession={wb.activeSession}
          activeWorkspace={wb.activeWorkspace}
          agents={wb.agents}
          bannerError={wb.bannerError}
          defaultThinkingEffort={wb.defaultThinkingEffort}
          inspectorOpen={wb.inspectorOpen}
          onAnswerQuestion={wb.answerQuestion}
          onCancelTurn={wb.cancelTurn}
          onChangeMode={(modeId) => void wb.changeMode(modeId)}
          onChangeModel={(modelId) => void wb.changeModel(modelId)}
          onRetrySession={wb.selectSession}
          onDismissError={wb.clearBannerError}
          onDismissNotice={wb.dismissNotice}
          onJumpToDiff={wb.jumpToDiff}
          onOpenDoctor={() => setSettings("health")}
          onOpenTerminalInInspector={wb.openTerminalInInspector}
          onResolvePermission={wb.resolvePermission}
          onSelectProvider={(provider) =>
            wb.newChat(wb.activeWorkspaceId, provider)
          }
          onSelectThinkingEffort={wb.setThinkingEffort}
          onSendPrompt={wb.sendPrompt}
          onToggleInspector={() => wb.setInspectorOpen(!wb.inspectorOpen)}
          options={wb.options}
          totalPendingPermissions={wb.allPendingPermissions.length}
        />

        <Inspector
          fileChanges={wb.activeSession?.fileChanges ?? []}
          focusedDiffChangeId={wb.focusedDiffChangeId}
          focusedTerminalId={wb.focusedTerminalId}
          onClose={() => wb.setInspectorOpen(false)}
          onResolvePermission={wb.resolvePermission}
          onRollbackChange={(sessionId, changeId) =>
            void wb.rollbackChange(sessionId, changeId)
          }
          onSelectTab={wb.setInspectorTab}
          open={wb.inspectorOpen}
          pendingPermissions={wb.allPendingPermissions}
          rollingBackIds={wb.rollingBackIds}
          tab={wb.inspectorTab}
          terminals={wb.activeSession?.terminals ?? {}}
        />

        {settings && (
          <SettingsDialog
            initial={settings}
            menuStyle={menuStyle}
            onMenuStyle={(value) => {
              setMenuStyle(value);
              saveMenuStyle(value);
            }}
            onClose={() => setSettings(null)}
            agents={wb.agents}
            options={wb.options}
            theme={wb.theme}
            setTheme={wb.setTheme}
            refresh={wb.refreshAgents}
            onDoctor={() => setDoctorOpen(true)}
          />
        )}
        <DoctorModal
          agents={wb.agents}
          bridge={tauriBridge}
          onAgentUpdated={wb.updateOneAgent}
          onClose={() => setDoctorOpen(false)}
          onRefreshAgents={wb.refreshAgents}
          open={doctorOpen}
        />
      </div>
    </TooltipProvider>
  );
}
