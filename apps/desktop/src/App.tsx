import { useState } from "react";
import type { ThemePreference } from "@sololab/shared-types";
import { tauriBridge } from "./bridge/tauriBridge";
import { useWorkbenchController } from "./stores/workbenchStore";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

const THEME_CYCLE: ThemePreference[] = ["dark", "light", "system"];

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
        defaultThinkingEffort={wb.defaultThinkingEffort}
        inspectorOpen={wb.inspectorOpen}
        totalPendingPermissions={wb.allPendingPermissions.length}
        bannerError={wb.bannerError}
        onDismissError={wb.clearBannerError}
        onOpenDoctor={() => setDoctorOpen(true)}
        onPickWorkspace={() => void wb.pickAndAddWorkspace()}
        onReplayMockShowcase={wb.replayMockShowcase}
        onToggleMockErrorNotice={wb.toggleMockErrorNotice}
        onSelectProvider={wb.setSelectedProvider}
        onSelectThinkingEffort={wb.setThinkingEffort}
        onNewSession={(prov) => void wb.createNewSession(prov)}
        onSendPrompt={(text, attachments) =>
          void wb.sendPrompt(text, attachments)
        }
        onCancelTurn={() => void wb.cancelTurn()}
        onChangeMode={(modeId) => void wb.changeMode(modeId)}
        onChangeModel={(modelId) => void wb.changeModel(modelId)}
        onResolvePermission={(approvalId, optId) =>
          void wb.resolvePermission(approvalId, optId)
        }
        onAnswerQuestion={wb.answerQuestion}
        onDismissNotice={wb.dismissNotice}
        onJumpToDiff={wb.jumpToDiff}
        onOpenTerminalInInspector={wb.openTerminalInInspector}
        onToggleInspector={() => wb.setInspectorOpen(!wb.inspectorOpen)}
      />

      <Inspector
        open={wb.inspectorOpen}
        tab={wb.inspectorTab}
        focusedDiffChangeId={wb.focusedDiffChangeId}
        focusedTerminalId={wb.focusedTerminalId}
        onSelectTab={wb.setInspectorTab}
        onClose={() => wb.setInspectorOpen(false)}
        pendingPermissions={wb.allPendingPermissions}
        fileChanges={wb.activeSession?.fileChanges ?? []}
        terminals={wb.activeSession?.terminals ?? {}}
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
