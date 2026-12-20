import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import { X } from "lucide-react";
import { Button, matchesKey, NativeMenuContext, type PromptReferenceAction } from "@sololab/ui";
import {
  SettingsContent,
  SettingsSidebar,
  type SettingsTab,
} from "./views/SettingsView";
import { nativeReopen } from "./bridge/nativeBrowser";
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
import { MemoryNotices } from "./views/memory/MemoryNotices";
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
  const chatShown = !settings && !notes.space;
  const setChatVisible = wb.setChatVisible;
  useEffect(() => {
    const sync = () => setChatVisible(chatShown && !document.hidden && document.hasFocus());
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [chatShown, setChatVisible]);

  // A closed last browser tab unmounts the pane and its shortcut listener.
  // Restore only into the project/chat that requested the link.
  const browserShown = wb.inspectorOpen && wb.inspectorTabs.some(tab =>
    tab.id === wb.activeInspectorTabId && tab.view === "browser");
  const { activeWorkspaceId, activeSessionId, openBrowserTab } = wb;
  useEffect(() => {
    if (browserShown || !chatShown || wb.startup || !isTauriRuntime()) return;
    let cancelled = false;
    const restore = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey ||
          !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "t" ||
          document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      event.preventDefault();
      void nativeReopen(activeWorkspaceId).then(url => {
        if (url && !cancelled) openBrowserTab(url, false, "workbench");
      }).catch(error => console.warn("恢复浏览器标签页失败", error));
    };
    window.addEventListener("keydown", restore, true);
    return () => { cancelled = true; window.removeEventListener("keydown", restore, true); };
  }, [browserShown, chatShown, wb.startup, activeWorkspaceId, activeSessionId, openBrowserTab]);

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
  const handleScreenshot = useCallback(() => {
    void startScreenshot().catch((error) => {
      setNotice({ text: String(error), undo: [], error: true });
    });
  }, []);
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

  const changeArchive = wb.changeArchive;
  const archive = useCallback(async (ids: string[], archived = true) => {
    setNotice(undefined);
    try {
      const { done, failures } = await changeArchive(ids, archived);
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
  }, [changeArchive]);

  const addWorkspaceByPath = wb.addWorkspaceByPath;
  const pickAndAddWorkspace = wb.pickAndAddWorkspace;
  const newChat = wb.newChat;
  const openProject = useCallback(async (path?: string) => {
    const ws = path
      ? await addWorkspaceByPath(path)
      : await pickAndAddWorkspace();
    if (ws) newChat(ws.id);
    return ws;
  }, [addWorkspaceByPath, pickAndAddWorkspace, newChat]);

  const activeWorkspaceIdRef = useRef(wb.activeWorkspaceId);
  activeWorkspaceIdRef.current = wb.activeWorkspaceId;
  const selectDraftWorkspace = wb.selectDraftWorkspace;
  const selectProject = useCallback((id?: string | null) => {
    if (id === undefined) void openProject();
    else if (id !== activeWorkspaceIdRef.current) selectDraftWorkspace(id);
  }, [openProject, selectDraftWorkspace]);

  const handleOpenSettings = useCallback(() => openSettings("appearance"), [openSettings]);
  const handlePickWorkspace = useCallback(() => { void openProject(); }, [openProject]);
  const handleRequestArchiveWorkspace = useCallback(
    (ws: { id: string }) => setProjectDialog({ mode: "archive", workspaceId: ws.id }),
    [],
  );
  const handleRequestRemoveWorkspace = useCallback(
    (ws: { id: string }) => setProjectDialog({ mode: "remove", workspaceId: ws.id }),
    [],
  );
  const handleStartNewChat = useCallback(() => newChat(null), [newChat]);
  const handleOpenNotes = useCallback(() => setNotesSpace(true), [setNotesSpace]);
  const handleToggleSidebar = useCallback(() => setSidebarOpen((v) => !v), []);
  const handleSelectProvider = useCallback(
    (provider: Parameters<typeof newChat>[1]) => newChat(activeWorkspaceIdRef.current, provider),
    [newChat],
  );
  const handleChangeMode = useCallback((modeId: string) => { void wb.changeMode(modeId); }, [wb.changeMode]);
  const handleChangeSpeed = useCallback((speed: string) => { void wb.changeSpeed(speed); }, [wb.changeSpeed]);
  const handleToggleInspector = useCallback(() => toggleInspectorRef.current(), []);
  const activeSessionIdForBrowser = wb.activeSession?.id ?? null;
  const activeSessionReadOnly = !!wb.activeSession?.readOnly;
  const browserChat = useMemo(
    () => ({
      sessionId: activeSessionIdForBrowser,
      readOnly: activeSessionReadOnly,
      sessions: wb.sessionMetas,
      onCancel: wb.cancelTurn,
      onReferences: setBrowserReferences,
    }),
    [activeSessionIdForBrowser, activeSessionReadOnly, wb.sessionMetas, wb.cancelTurn],
  );
  const settingsNav = useMemo(
    () =>
      settings ? (
        <SettingsSidebar
          tab={settings}
          onSelectTab={openSettings}
          onBack={() => setSettings(null)}
          agents={wb.agents}
        />
      ) : undefined,
    [settings, openSettings, wb.agents],
  );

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
        <div className={notes.space ? "hidden" : "flex shrink-0"} inert={notes.space}>
          <Sidebar
            inspectorOpen={wb.inspectorOpen}
            activeSessionId={wb.activeSessionId}
            onAddWorkspacePath={openProject}
            onCreateSession={newChat}
            onRefresh={wb.refreshSessions}
            syncing={wb.syncing}
            syncError={wb.syncError}
            onSettings={handleOpenSettings}
            onScreenshot={supportsScreenshot ? handleScreenshot : undefined}
            settingsNav={settingsNav}
            onPickWorkspace={handlePickWorkspace}
            onRequestArchiveWorkspace={handleRequestArchiveWorkspace}
            onRequestRemoveWorkspace={handleRequestRemoveWorkspace}
            onSelectSession={wb.selectSession}
            onExportSession={wb.exportSession}
            onRenameSession={setRenaming}
            onStartNewChat={handleStartNewChat}
            onOpenBrowser={wb.openBrowserInInspector}
            onOpenNotes={handleOpenNotes}
            onToggleOpen={handleToggleSidebar}
            open={sidebarOpen || !!settings}
            sessions={wb.orderedSessions}
            archivedSessions={wb.archivedSessions}
            archiveBusy={wb.archiveBusy}
            onArchive={archive}
            workspaces={wb.workspaces}
          />
        </div>

        <div
          hidden={notes.space}
          inert={notes.space}
          data-settings={!!settings}
          data-inspector-open={wb.inspectorOpen}
          className={
            notes.space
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
            sessions={wb.sessionMetas}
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
            onChangeMode={handleChangeMode}
            onChangeModel={wb.changeModel}
            onChangeSpeed={handleChangeSpeed}
            onRetrySession={wb.selectSession}
            onDismissError={wb.clearBannerError}
            onDismissNotice={wb.dismissNotice}
            onOpenDoctor={handleOpenDoctor}
            onResolvePermission={wb.resolvePermission}
            onRollbackChange={wb.rollbackChange}
            onOpenUrl={wb.openBrowserTab}
            onOpenGit={handleOpenGit}
            onSelectProvider={handleSelectProvider}
            onSelectThinkingEffort={wb.setThinkingEffort}
            onSendPrompt={wb.sendPrompt}
            onToggleInspector={handleToggleInspector}
            options={wb.options}
            browserReferences={browserReferences}
            composerInsert={composerInsert}
          />

          <Inspector
            notesHost={notes.setSideHost}
            canvasSessionId={!settings && !notes.space && wb.activeSession?.live && !wb.activeSession.readOnly &&
              wb.activeSession.runningTurn ? wb.activeSession.id : undefined}
            activeWorkspaceId={wb.activeWorkspaceId}
            workspaces={wb.workspaces}
            gitFocusRequest={gitFocusRequest}
            gitRefreshSignal={gitRefreshSignal}
            browserChat={browserChat}
            onNewBrowserTab={wb.openBrowserTab}
            onInsertIntoChat={handleInsertIntoChat}
            activeTabId={wb.activeInspectorTabId}
            tabs={wb.inspectorTabs}
            onNewTab={wb.newInspectorTab}
            onCloseTab={wb.closeInspectorTab}
            onSelectView={wb.setInspectorView}
            onSelectTab={wb.selectInspectorTab}
            open={wb.inspectorOpen}
          />

          {settings && (
            <SettingsContent
              tab={settings}
              onSelectTab={openSettings}
              memorySessions={wb.orderedSessions}
              onMemorySource={id => {
                setSettings(null);
                notes.setSpace(false);
                wb.selectSession(id);
              }}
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
        </div>

        {notes.content}

        <MemoryNotices
          sessionId={settings || notes.space || dialogProject || notice || wb.archiveBusy ? undefined : wb.activeSession?.id}
          onManage={() => openSettings("memory")}
        />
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
