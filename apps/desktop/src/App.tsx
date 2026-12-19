import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import { X } from "lucide-react";
import { Button, matchesKey, NativeMenuContext, type PromptReferenceAction } from "@sololab/ui";
import {
  SettingsContent,
  SettingsSidebar,
  type SettingsTab,
} from "./views/SettingsView";
import { isTauriRuntime, tauriBridge } from "./bridge/tauriBridge";
import { RenameSessionDialog } from "./views/RenameSessionDialog";
import { ProjectActionDialog } from "./views/ProjectActionDialog";
import { useWorkbenchController, type SessionViewModel } from "./stores/workbenchStore";
import { readMenuStyle, saveMenuStyle, showNativeMenu } from "./bridge/menu";
import {
  readRunningSubmitMode,
  saveRunningSubmitMode,
} from "./stores/chatPreferences";
import {
  startScreenshot,
  supportsScreenshot,
  type ScreenshotEvent,
} from "./bridge/screenshot";
import { Startup } from "./views/Startup";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { usePaneTransition } from "./views/usePaneTransition";
import { useCanvasBridge } from "./bridge/canvas";
import { Inspector } from "./views/Inspector";
import { useNotesHost } from "./views/notes/NotesHost";
import type { GitFocusRequest } from "./views/git/GitPane";
import { DoctorModal } from "./views/DoctorModal";

export function App() {
  useCanvasBridge();
  const wb = useWorkbenchController(tauriBridge);
  const notes = useNotesHost(wb.openNotesInInspector);
  const [menuStyle, setMenuStyle] = useState(readMenuStyle);
  const [runningSubmitMode, setRunningSubmitMode] = useState(
    readRunningSubmitMode,
  );
  const workbenchRef = useRef<HTMLDivElement>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [renaming, setRenaming] = useState<SessionViewModel>();
  const [projectDialog, setProjectDialog] = useState<{
    mode: "remove" | "archive";
    workspaceId: string;
  }>();
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [browserReferences, setBrowserReferences] = useState<PromptReferenceAction[]>([]);
  const [composerInsert, setComposerInsert] = useState<{
    seq: number;
    text?: string;
    attachments?: PromptAttachment[];
  } | null>(null);
  const [gitFocusRequest, setGitFocusRequest] = useState<GitFocusRequest | null>(null);
  const openGitInInspector = wb.openGitInInspector;
  const handleOpenGit = useCallback(
    (path?: string) => {
      openGitInInspector();
      setGitFocusRequest((prev) => ({
        seq: (prev?.seq ?? 0) + 1,
        path,
        tab: path ? "commit" : undefined,
      }));
    },
    [openGitInInspector],
  );
  const gitRefreshSignal =
    (wb.activeSession?.fileChanges.length ?? 0) * 2 +
    (wb.activeSession?.runningTurn ? 1 : 0);
  const handleInsertIntoChat = useCallback(
    (payload: { text?: string; attachments?: PromptAttachment[] }) => {
      setComposerInsert((prev) => ({ seq: (prev?.seq ?? 0) + 1, ...payload }));
    },
    [],
  );
  const dialogProject = projectDialog
    ? wb.workspaces.find((ws) => ws.id === projectDialog.workspaceId)
    : undefined;

  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const toggleInspectorRef = useRef<() => void>(() => {});
  toggleInspectorRef.current = () => wb.setInspectorOpen(!wb.inspectorOpen);
  useEffect(() => {
    if (wb.startup || settings || notes.space) return;
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.repeat ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      if (matchesKey("toggleSidebar", event)) {
        event.preventDefault();
        event.stopPropagation();
        setSidebarOpen((v) => !v);
      } else if (matchesKey("toggleInspector", event)) {
        event.preventDefault();
        event.stopPropagation();
        toggleInspectorRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [wb.startup, settings, notes.space]);
  const [settingsNavTick, setSettingsNavTick] = useState(0);
  const setNotesSpace = notes.setSpace;
  const openSettings = useCallback((tab: SettingsTab) => {
    setNotesSpace(false);
    setSettings(tab);
    setSettingsNavTick((n) => n + 1);
  }, [setNotesSpace]);
  const handleOpenDoctor = useCallback(() => openSettings("health"), [openSettings]);
  usePaneTransition(workbenchRef, {
    sidebarOpen: sidebarOpen || !!settings,
    inspectorOpen: wb.inspectorOpen,
    suspended: !!settings || notes.space,
  });
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const off = listen("usage-settings", () => openSettings("usage"));
    return () => { void off.then((dispose) => dispose()); };
  }, []);
  useEffect(() => {
    if (!supportsScreenshot) return;
    const off = listen<ScreenshotEvent>("sololab://screenshot", ({ payload }) => {
      if (payload.phase === "openSettings") {
        openSettings("screenshot");
        return;
      }
      if ((payload.phase === "error" || payload.phase === "permission") && payload.message) {
        setNotice({ text: payload.message, undo: [], error: true });
      }
    });
    return () => { void off.then((dispose) => dispose()); };
  }, []);
  function handleScreenshot() {
    void startScreenshot().catch((error) => {
      setNotice({ text: String(error), undo: [], error: true });
    });
  }
  const [notice, setNotice] = useState<{
    text: string;
    undo: string[];
    error: boolean;
  }>();
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = window.setTimeout(() => setNotice(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function archive(ids: string[], archived = true) {
    setNotice(undefined);
    try {
      const { done, failures } = await wb.changeArchive(ids, archived);
      const result = done.length
        ? (archived ? "已归档" : "已恢复") + " " + done.length + " 个会话"
        : "";
      const error = failures.length
        ? failures.length + " 个失败，" + failures[0]
        : "";
      if (result || error)
        setNotice({
          text: [result, error].filter(Boolean).join("。"),
          undo: archived ? done : [],
          error: !!error,
        });
    } catch (error) {
      setNotice({ text: String(error), undo: [], error: true });
    }
  }

  async function openProject(path?: string) {
    const ws = path
      ? await wb.addWorkspaceByPath(path)
      : await wb.pickAndAddWorkspace();
    if (ws) wb.newChat(ws.id);
    return ws;
  }

  function selectProject(id?: string | null) {
    if (id === undefined) void openProject();
    else if (id !== wb.activeWorkspaceId) wb.selectDraftWorkspace(id);
  }

  if (wb.startup) return <Startup status={wb.startup} />;

  return (
    <NativeMenuContext.Provider
      value={menuStyle === "system" && isTauriRuntime() ? showNativeMenu : undefined}
    >
      <div
        ref={workbenchRef}
        className="sl-workbench flex h-full w-full overflow-hidden text-content-primary"
        data-sidebar-open={sidebarOpen || !!settings}
      >
        <div className={notes.space ? "hidden" : "contents"} inert={notes.space}>
          <Sidebar
            inspectorOpen={wb.inspectorOpen}
            activeSessionId={wb.activeSessionId}
            onAddWorkspacePath={openProject}
            onCreateSession={(id) => wb.newChat(id)}
            onRefresh={wb.refreshSessions}
            syncing={wb.syncing}
            syncError={wb.syncError}
            onSettings={() => openSettings("appearance")}
            onScreenshot={supportsScreenshot ? handleScreenshot : undefined}
            settingsNav={
              settings ? (
                <SettingsSidebar
                  tab={settings}
                  onSelectTab={openSettings}
                  onBack={() => setSettings(null)}
                  agents={wb.agents}
                />
              ) : undefined
            }
            onPickWorkspace={() => void openProject()}
            onRequestArchiveWorkspace={(ws) =>
              setProjectDialog({ mode: "archive", workspaceId: ws.id })
            }
            onRequestRemoveWorkspace={(ws) =>
              setProjectDialog({ mode: "remove", workspaceId: ws.id })
            }
            onSelectSession={wb.selectSession}
            onRenameSession={setRenaming}
            onStartNewChat={() => wb.newChat(null)}
            onOpenBrowser={wb.openBrowserInInspector}
            onOpenNotes={() => notes.setSpace(true)}
            onToggleOpen={() => setSidebarOpen((v) => !v)}
            open={sidebarOpen || !!settings}
            sessions={wb.orderedSessions}
            archivedSessions={wb.archivedSessions}
            archiveBusy={wb.archiveBusy}
            onArchive={archive}
            workspaces={wb.workspaces}
          />
        </div>

        <div
          hidden={!!settings || notes.space}
          inert={!!settings || notes.space}
          data-inspector-open={wb.inspectorOpen}
          className={
            settings || notes.space
              ? "sl-workarea hidden min-w-0 flex-1"
              : "sl-workarea flex min-w-0 flex-1"
          }
        >
          <SessionStage
            notes={notes.store}
            onOpenNote={notes.showPane}
            loading={wb.loading}
            projects={wb.workspaces}
            onProject={selectProject}
            activeSession={wb.activeSession}
            sessions={wb.sessions}
            runningSubmitMode={runningSubmitMode}
            sessionOpenCount={wb.sessionOpenCount}
            onRenameSession={setRenaming}
            activeWorkspace={wb.activeWorkspace}
            agents={wb.agents}
            bannerError={wb.bannerError}
            defaultThinkingEffort={wb.defaultThinkingEffort}
            inspectorOpen={wb.inspectorOpen}
            onAnswerQuestion={wb.answerQuestion}
            onCancelTurn={wb.cancelTurn}
            onChangeMode={(modeId) => void wb.changeMode(modeId)}
            onChangeModel={wb.changeModel}
            onChangeSpeed={(speed) => void wb.changeSpeed(speed)}
            onRetrySession={wb.selectSession}
            onDismissError={wb.clearBannerError}
            onDismissNotice={wb.dismissNotice}
            onOpenDoctor={handleOpenDoctor}
            onResolvePermission={wb.resolvePermission}
            onRollbackChange={wb.rollbackChange}
            onOpenUrl={wb.openBrowserTab}
            onOpenGit={handleOpenGit}
            onSelectProvider={(provider) =>
              wb.newChat(wb.activeWorkspaceId, provider)
            }
            onSelectThinkingEffort={wb.setThinkingEffort}
            onSendPrompt={wb.sendPrompt}
            onToggleInspector={() => wb.setInspectorOpen(!wb.inspectorOpen)}
            options={wb.options}
            browserReferences={browserReferences}
            composerInsert={composerInsert}
          />

          <Inspector
            notesHost={notes.setSideHost}
            canvasSessionId={!settings && !notes.space && wb.activeSession?.live && !wb.activeSession.readOnly &&
              wb.activeSession.runningTurn ? wb.activeSession.id : undefined}
            activeWorkspaceId={wb.activeWorkspaceId}
            activeWorkspaceName={wb.activeWorkspace?.name ?? null}
            gitFocusRequest={gitFocusRequest}
            gitRefreshSignal={gitRefreshSignal}
            browserChat={{
              sessionId: wb.activeSession?.id ?? null,
              readOnly: !!wb.activeSession?.readOnly,
              sessions: wb.sessions,
              onCancel: wb.cancelTurn,
              onReferences: setBrowserReferences,
            }}
            onSyncBrowserTabs={wb.syncBrowserTabs}
            onNewBrowserTab={() => wb.openBrowserTab("")}
            onInsertIntoChat={handleInsertIntoChat}
            activeTabId={wb.activeInspectorTabId}
            tabs={wb.inspectorTabs}
            onNewTab={wb.newInspectorTab}
            onCloseTab={wb.closeInspectorTab}
            onSelectView={wb.setInspectorView}
            onSelectTab={wb.selectInspectorTab}
            open={wb.inspectorOpen}
          />
        </div>

        {notes.content}

        {settings && (
          <SettingsContent
            tab={settings}
            onSelectTab={openSettings}
            notes={notes.store}
            onOpenNotebook={() => {
              setSettings(null);
              notes.setSpace(true);
            }}
            navTick={settingsNavTick}
            archive={{
              sessions: wb.archivedSessions,
              projects: wb.workspaces,
              busy: wb.archiveBusy,
              refresh: wb.refreshSessions,
              syncing: wb.syncing,
              syncError: wb.syncError,
              restore: async (id) => {
                const { failures } = await wb.changeArchive([id], false);
                if (failures.length) throw new Error(failures[0]);
              },
            }}
            menuStyle={menuStyle}
            onMenuStyle={(value) => {
              setMenuStyle(value);
              saveMenuStyle(value);
            }}
            runningSubmitMode={runningSubmitMode}
            onRunningSubmitMode={(value) => {
              setRunningSubmitMode(value);
              saveRunningSubmitMode(value);
            }}
            agents={wb.agents}
            options={wb.options}
            theme={wb.theme}
            setTheme={wb.setTheme}
            refresh={wb.refreshAgents}
            onDoctor={() => setDoctorOpen(true)}
          />
        )}

        {!settings && !dialogProject && (notice || wb.archiveBusy) && (
          <div
            role="status"
            className="fixed bottom-5 left-1/2 z-(--z-toast) flex max-w-2/3 -translate-x-1/2 items-center gap-3 rounded-panel border border-line bg-surface-raised px-4 py-2.5 text-ui shadow-floating"
          >
            <span className="line-clamp-3 break-all" title={notice?.text}>
              {notice?.text ?? "正在处理归档…"}
            </span>
            {!!notice?.undo.length && (
              <Button
                variant="link"
                size="xs"
                onClick={() => void archive(notice.undo, false)}
              >
                撤销
              </Button>
            )}
            {notice && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="关闭提示"
                onClick={() => setNotice(undefined)}
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
        {renaming && (
          <RenameSessionDialog
            title={renaming.title}
            custom={wb.hasCustomTitle(renaming)}
            onSave={(value) => wb.renameSession(renaming, value)}
            onClose={() => setRenaming(undefined)}
          />
        )}
        {projectDialog && dialogProject && (
          <ProjectActionDialog
            mode={projectDialog.mode}
            project={dialogProject}
            sessions={wb.orderedSessions}
            archivedSessions={wb.archivedSessions}
            archiveBusy={wb.archiveBusy}
            onArchiveInPlace={(ids) => wb.changeArchive(ids, true)}
            onConfirmArchiveAll={(ids) => void archive(ids, true)}
            onConfirmRemove={async (id) => {
              await wb.removeWorkspace(id);
              setNotice({
                text: `已移除项目「${dialogProject.name}」`,
                undo: [],
                error: false,
              });
            }}
            onClose={() => setProjectDialog(undefined)}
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
    </NativeMenuContext.Provider>
  );
}
