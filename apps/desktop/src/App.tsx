import { useCallback, useState } from "react";
import { TooltipProvider } from "@sololab/ui";
import type { ThemePreference } from "@sololab/shared-types";
import { tauriBridge } from "./bridge/tauriBridge";
import { useWorkbenchController } from "./stores/workbenchStore";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

const THEME_CYCLE: ThemePreference[] = ["light", "dark", "system"];

export function App() {
  const wb = useWorkbenchController(tauriBridge);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [doctorOpen, setDoctorOpen] = useState(false);

  // Simple session navigation history for Sidebar < > buttons
  const [navHistory, setNavHistory] = useState<Array<string | null>>([null]);
  const [navIndex, setNavIndex] = useState(0);

  const navigateToSession = useCallback(
    (sessionId: string | null) => {
      wb.selectSession(sessionId);
      setNavHistory((prev) => {
        const sliced = prev.slice(0, navIndex + 1);
        if (sliced[sliced.length - 1] === sessionId) return sliced;
        const next = [...sliced, sessionId];
        setNavIndex(next.length - 1);
        return next;
      });
    },
    [navIndex, wb],
  );

  const handleGoBack = useCallback(() => {
    if (navIndex <= 0) return;
    const nextIdx = navIndex - 1;
    setNavIndex(nextIdx);
    wb.selectSession(navHistory[nextIdx] ?? null);
  }, [navHistory, navIndex, wb]);

  const handleGoForward = useCallback(() => {
    if (navIndex >= navHistory.length - 1) return;
    const nextIdx = navIndex + 1;
    setNavIndex(nextIdx);
    wb.selectSession(navHistory[nextIdx] ?? null);
  }, [navHistory, navIndex, wb]);

  const handleCycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(wb.theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    void wb.setTheme(next);
  };

  const handleStartNewChat = () => {
    if (wb.activeWorkspaceId) {
      void wb.createNewSession(undefined, false, wb.activeWorkspaceId);
    } else {
      navigateToSession(null);
    }
  };

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full w-full overflow-hidden bg-oreo-base text-foreground">
        <Sidebar
          activeSessionId={wb.activeSessionId}
          activeWorkspaceId={wb.activeWorkspaceId}
          agents={wb.agents}
          canGoBack={navIndex > 0}
          canGoForward={navIndex < navHistory.length - 1}
          onAddWorkspacePath={(path) => wb.addWorkspaceByPath(path)}
          onCreateSession={(wsId) => {
            wb.selectWorkspace(wsId);
            void wb.createNewSession(undefined, false, wsId);
          }}
          onCycleTheme={handleCycleTheme}
          onDeleteSession={(id) => void wb.deleteSession(id)}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onOpenDoctor={() => setDoctorOpen(true)}
          onPickWorkspace={() => void wb.pickAndAddWorkspace()}
          onRemoveWorkspace={(id) => void wb.removeWorkspace(id)}
          onSelectSession={navigateToSession}
          onSelectWorkspace={wb.selectWorkspace}
          onStartNewChat={handleStartNewChat}
          onToggleOpen={() => setSidebarOpen((v) => !v)}
          open={sidebarOpen}
          sessions={wb.orderedSessions}
          theme={wb.theme}
          workspaces={wb.workspaces}
        />

        <SessionStage
          projects={wb.workspaces}
          onProject={async (id) => {
            const target = id ?? (await wb.pickAndAddWorkspace())?.id;
            if (target) {
              wb.selectWorkspace(target);
              wb.selectSession(null);
            }
          }}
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
          onDismissError={wb.clearBannerError}
          onDismissNotice={wb.dismissNotice}
          onJumpToDiff={wb.jumpToDiff}
          onNewSession={(prov) => void wb.createNewSession(prov)}
          onOpenDoctor={() => setDoctorOpen(true)}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenTerminalInInspector={wb.openTerminalInInspector}
          onPickWorkspace={() => void wb.pickAndAddWorkspace()}
          onResolvePermission={wb.resolvePermission}
          onSelectProvider={wb.setSelectedProvider}
          onSelectThinkingEffort={wb.setThinkingEffort}
          onSendPrompt={wb.sendPrompt}
          onToggleInspector={() => wb.setInspectorOpen(!wb.inspectorOpen)}
          selectedProvider={wb.selectedProvider}
          sidebarOpen={sidebarOpen}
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
