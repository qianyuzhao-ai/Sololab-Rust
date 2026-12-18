import { listen } from "@tauri-apps/api/event";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import { matchesKey, NativeMenuContext } from "@sololab/ui";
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
  startScreenshot,
  supportsScreenshot,
  type ScreenshotEvent,
} from "./bridge/screenshot";
import { Startup } from "./views/Startup";
import { useNotes } from "./stores/useNotes";
import { NotesSidebar } from "./views/NotesSidebar";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

const NotesView = lazy(() => import("./views/NotesView"));

export function App() {
  const [notesOpen, setNotesOpen] = useState(false);

  const wb = useWorkbenchController(tauriBridge);
  const [menuStyle, setMenuStyle] = useState(readMenuStyle);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [renaming, setRenaming] = useState<SessionViewModel>();
  const [projectDialog, setProjectDialog] = useState<{
    mode: "remove" | "archive";
    workspaceId: string;
  }>();
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [composerInsert, setComposerInsert] = useState<{
    seq: number;
    text?: string;
    attachments?: PromptAttachment[];
  } | null>(null);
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
  const notes = useNotes(notesOpen && !settings);
  const toggleInspectorRef = useRef<() => void>(() => {});
  toggleInspectorRef.current = () => wb.setInspectorOpen(!wb.inspectorOpen);
  useEffect(() => {
    if (wb.startup || settings || notesOpen) return;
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
  }, [wb.startup, settings, notesOpen]);
  const [settingsNavTick, setSettingsNavTick] = useState(0);
  function openSettings(tab: SettingsTab) {
    setSettings(tab);
    setSettingsNavTick((n) => n + 1);
  }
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
    if (ws) {
      setNotesOpen(false);
      wb.newChat(ws.id);
    }
    return ws;
  }

  if (wb.startup) return <Startup status={wb.startup} />;

  return (
    <NativeMenuContext.Provider
      value={menuStyle === "system" && isTauriRuntime() ? showNativeMenu : undefined}
    >
      <div
        className="sl-workbench flex h-full w-full overflow-hidden text-foreground"
        data-sidebar-open={sidebarOpen || !!settings || notesOpen}
      >
        <Sidebar
          inspectorOpen={wb.inspectorOpen}
          activeSessionId={wb.activeSessionId}
          onOpenNotes={() => setNotesOpen(true)}
          onAddWorkspacePath={openProject}
          onCreateSession={(id) => { setNotesOpen(false); wb.newChat(id); }}
          onRefresh={wb.refreshSessions}
          syncing={wb.syncing}
          syncError={wb.syncError}
          onSettings={() => openSettings("appearance")}
          onScreenshot={supportsScreenshot ? handleScreenshot : undefined}
          panelNav={
            settings ? (
              <SettingsSidebar
                tab={settings}
                onSelectTab={openSettings}
                onBack={() => setSettings(null)}
                agents={wb.agents}
              />
            ) : notesOpen ? (
              <NotesSidebar notes={notes} onBack={() => setNotesOpen(false)} />
            ) : undefined
          }
          onPickWorkspace={() => void openProject()}
          onRequestArchiveWorkspace={(ws) =>
            setProjectDialog({ mode: "archive", workspaceId: ws.id })
          }
          onRequestRemoveWorkspace={(ws) =>
            setProjectDialog({ mode: "remove", workspaceId: ws.id })
          }
          onSelectSession={(id) => { setNotesOpen(false); wb.selectSession(id); }}
          onRenameSession={setRenaming}
          onStartNewChat={() => { setNotesOpen(false); wb.newChat(null); }}
          onOpenBrowser={() => { setNotesOpen(false); wb.openBrowserInInspector(); }}
          onToggleOpen={() => setSidebarOpen((v) => !v)}
          open={sidebarOpen || !!settings || notesOpen}
          sessions={wb.orderedSessions}
          archivedSessions={wb.archivedSessions}
          archiveBusy={wb.archiveBusy}
          onArchive={archive}
          workspaces={wb.workspaces}
        />

        {notesOpen && (
          <div hidden={!!settings} className="min-w-0 flex-1 bg-oreo-base">
            <Suspense fallback={<p className="p-12 text-sm text-oreo-secondary">正在打开笔记…</p>}>
              <NotesView
                notes={notes}
                theme={wb.theme}
                onSearch={() => document.getElementById("note-search")?.focus()}
              />
            </Suspense>
          </div>
        )}
        <div
          hidden={!!settings || notesOpen}
          inert={!!settings || notesOpen}
          className={
            settings || notesOpen
              ? "sl-workarea hidden min-w-0 flex-1"
              : "sl-workarea flex min-w-0 flex-1"
          }
        >
          <SessionStage
            loading={wb.loading}
            projects={wb.workspaces}
            onProject={(id) =>
              id === undefined ? void openProject() : wb.selectDraftWorkspace(id)
            }
            activeSession={wb.activeSession}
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
            onJumpToDiff={wb.jumpToDiff}
            onOpenDoctor={() => openSettings("health")}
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
            composerInsert={composerInsert}
          />

          <Inspector
            activeWorkspaceId={wb.activeWorkspaceId}
            activeWorkspaceName={wb.activeWorkspace?.name ?? null}
            onSyncBrowserTabs={wb.syncBrowserTabs}
            onNewBrowserTab={() => wb.openBrowserTab("")}
            onInsertIntoChat={handleInsertIntoChat}
            fileChanges={wb.activeSession?.fileChanges ?? []}
            activeTabId={wb.activeInspectorTabId}
            tabs={wb.inspectorTabs}
            onNewTab={wb.newInspectorTab}
            onCloseTab={wb.closeInspectorTab}
            onSelectView={wb.setInspectorView}
            onResolvePermission={wb.resolvePermission}
            onRollbackChange={(sessionId, changeId) =>
              void wb.rollbackChange(sessionId, changeId)
            }
            onSelectTab={wb.selectInspectorTab}
            open={wb.inspectorOpen}
            pendingPermissions={wb.allPendingPermissions}
            rollingBackIds={wb.rollingBackIds}
            terminals={wb.activeSession?.terminals ?? {}}
          />
        </div>

        {settings && (
          <SettingsContent
            tab={settings}
            onSelectTab={openSettings}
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
            className="fixed bottom-5 left-1/2 z-50 flex max-w-[70vw] -translate-x-1/2 items-center gap-3 rounded-xl border border-oreo-border bg-oreo-surface px-4 py-2.5 text-[13px] shadow-lg"
          >
            <span className="line-clamp-3 break-all" title={notice?.text}>
              {notice?.text ?? "正在处理归档…"}
            </span>
            {!!notice?.undo.length && (
              <button
                className="shrink-0 cursor-pointer font-medium underline"
                onClick={() => void archive(notice.undo, false)}
              >
                撤销
              </button>
            )}
            {notice && (
              <button
                className="cursor-pointer text-oreo-secondary"
                aria-label="关闭提示"
                onClick={() => setNotice(undefined)}
              >
                ×
              </button>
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
