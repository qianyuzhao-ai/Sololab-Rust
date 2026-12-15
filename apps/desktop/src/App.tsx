import { useState } from "react";
import type { ThemePreference } from "@sololab/shared-types";
import { tauriBridge } from "./bridge/tauriBridge";
import { useWorkbenchController } from "./stores/workbenchStore";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

const THEME_CYCLE: ThemePreference[] = ["system", "light", "dark"];

export function App() {
  const wb = useWorkbenchController(tauriBridge);
  const [doctorOpen, setDoctorOpen] = useState(false);

  const handleCycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(wb.theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    void wb.setTheme(next);
  };

  return (
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        overflow: "hidden",
      }}
    >
      <Sidebar
        workspaces={wb.workspaces}
        activeWorkspaceId={wb.activeWorkspaceId}
        sessions={wb.orderedSessions}
        activeSessionId={wb.activeSessionId}
        agents={wb.agents}
        theme={wb.theme}
        onCycleTheme={handleCycleTheme}
        onPickWorkspace={() => void wb.pickAndAddWorkspace()}
        onAddWorkspacePath={(path) => wb.addWorkspaceByPath(path)}
        onSelectWorkspace={wb.selectWorkspace}
        onRemoveWorkspace={(id) => void wb.removeWorkspace(id)}
        onCreateSession={(wsId) => {
          wb.selectWorkspace(wsId);
          void wb.createNewSession(undefined, false, wsId);
        }}
        onSelectSession={wb.selectSession}
        onDeleteSession={(id) => void wb.deleteSession(id)}
        onOpenDoctor={() => setDoctorOpen(true)}
      />

      <SessionStage
        agents={wb.agents}
        activeWorkspace={wb.activeWorkspace}
        activeSession={wb.activeSession}
        selectedProvider={wb.selectedProvider}
        inspectorOpen={wb.inspectorOpen}
        totalPendingPermissions={wb.allPendingPermissions.length}
        bannerError={wb.bannerError}
        onDismissError={wb.clearBannerError}
        onOpenDoctor={() => setDoctorOpen(true)}
        onPickWorkspace={() => void wb.pickAndAddWorkspace()}
        onSelectProvider={wb.setSelectedProvider}
        onNewSession={(prov) => void wb.createNewSession(prov)}
        onSendPrompt={(text) => void wb.sendPrompt(text)}
        onCancelTurn={() => void wb.cancelTurn()}
        onChangeMode={(modeId) => void wb.changeMode(modeId)}
        onChangeModel={(modelId) => void wb.changeModel(modelId)}
        onToggleAutoApprove={(enabled) => void wb.toggleAutoApprove(enabled)}
        onResolvePermission={(approvalId, optId) =>
          void wb.resolvePermission(approvalId, optId)
        }
        onToggleInspector={() => wb.setInspectorOpen(!wb.inspectorOpen)}
      />

      <Inspector
        open={wb.inspectorOpen}
        tab={wb.inspectorTab}
        onSelectTab={wb.setInspectorTab}
        pendingPermissions={wb.allPendingPermissions}
        fileChanges={wb.activeSession?.fileChanges ?? []}
        rollingBackIds={wb.rollingBackIds}
        onResolvePermission={(approvalId, optId) =>
          void wb.resolvePermission(approvalId, optId)
        }
        onRollbackChange={(sessionId, changeId) =>
          void wb.rollbackChange(sessionId, changeId)
        }
      />

      <DoctorModal
        open={doctorOpen}
        agents={wb.agents}
        bridge={tauriBridge}
        onRefreshAgents={wb.refreshAgents}
        onAgentUpdated={wb.updateOneAgent}
        onClose={() => setDoctorOpen(false)}
      />
    </div>
  );
}
