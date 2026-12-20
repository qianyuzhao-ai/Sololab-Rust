import { lazy, memo, Suspense, useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  ChevronDownIcon,
  GitBranchIcon,
  GlobeIcon,
  Maximize2Icon,
  Minimize2Icon,
  NotebookPenIcon,
  PlusIcon,
  ShapesIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import { Button, NativeSelect, SearchField, cn, providerDisplayName } from "@sololab/ui";
import type { PromptAttachment } from "@sololab/shared-types";
import type {
  InspectorTab,
  InspectorView,
  RemoteBrowserTab,
} from "../stores/workbenchStore";
import { readSearchEngine } from "../bridge/browserAddress";
import type { BrowserChat, BrowserProps } from "./useBrowser";
import { BrowserPane } from "./BrowserPane";
import type { GitFocusRequest } from "./git/GitPane";
import { usePaneWidth } from "./usePaneWidth";

const TerminalPane = lazy(() => import("./TerminalPane"));
const CanvasPane = lazy(() => import("./canvas/CanvasPane"));
const GitPane = lazy(() => import("./git/GitPane"));

const views = {
  launcher: { label: "新标签页", icon: null },
  terminal: { label: "终端", icon: TerminalSquareIcon },
  browser: { label: "浏览器", icon: GlobeIcon },
  canvas: { label: "画布", icon: ShapesIcon },
  git: { label: "Git", icon: GitBranchIcon },
  notes: { label: "笔记", icon: NotebookPenIcon },
};

const tools = (["terminal", "browser", "canvas", "git", "notes"] as const).map((id) => ({
  id, ...views[id],
}));

interface ContentProps {
  browserChat: BrowserChat;
  notesHost: (element: HTMLDivElement | null) => void;
  canvasSessionId?: string;
  activeWorkspaceId: string | null;
  workspaces: { id: string; name: string }[];
  browserOwners?: Map<string | null, Record<string, string>>;
  onSyncBrowserOwners: (workspaceId: string | null, owners: Record<string, string>) => void;
  gitFocusRequest?: GitFocusRequest | null;
  gitRefreshSignal?: number;
  onSyncBrowserTabs: (
    workspaceId: string | null,
    tabs: RemoteBrowserTab[],
    options?: { resetBindings?: boolean; focusActive?: boolean; isolated?: boolean },
  ) => void;
  onNewBrowserTab: BrowserProps["onNewBrowserTab"];
  onInsertIntoChat: (payload: { text?: string; attachments?: PromptAttachment[] }) => void;
  onSelectView: (view: InspectorView, browserUrl?: string) => void;
}

export interface InspectorProps extends ContentProps {
  open: boolean;
  tabs: InspectorTab[];
  activeTabId: number;
  onSelectTab: (id: number) => void;
  onNewTab: () => void;
  onCloseTab: (id: number) => void;
}

export const Inspector = memo(function Inspector({
  open,
  tabs,
  activeTabId,
  onSelectTab,
  onNewTab,
  onCloseTab,
  ...content
}: InspectorProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(() =>
    typeof window !== "undefined" ? Math.max(468, window.innerWidth - 380) : 468,
  );
  const { width, handle } = usePaneWidth("right", available);

  useLayoutEffect(() => {
    if (!open) setFullscreen(false);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const area = pane.current?.parentElement;
    if (!area) return;
    const measure = () => {
      // Full-space notes hide the workbench. Keep its last real width so
      // returning to the inspector doesn't reflow the document twice.
      if (area.clientWidth) setAvailable(area.clientWidth - 380);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [open]);

  const tabStrip = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const strip = tabStrip.current;
    if (!open || !strip) return;
    const measure = () => setOverflow(strip.scrollWidth > strip.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    measure();
    return () => observer.disconnect();
  }, [open, tabs]);

  const activeRef = useRef<HTMLDivElement>(null);
  const closeHandlers = useRef(new Map<string | null, (id: string) => void>());
  const browserGroups = new Map<string | null, InspectorTab[]>();
  for (const tab of tabs) {
    if (tab.view !== "browser") continue;
    const key = tab.workspaceId ?? null;
    const group = browserGroups.get(key);
    if (group) group.push(tab);
    else browserGroups.set(key, [tab]);
  }

  function handleCloseTab(id: number) {
    const target = tabs.find((t) => t.id === id);
    if (
      target?.view === "browser" &&
      target.browserTabId &&
      (browserGroups.get(target.workspaceId ?? null)?.length ?? 0) > 1
    ) {
      closeHandlers.current.get(target.workspaceId ?? null)?.(target.browserTabId);
    }
    onCloseTab(id);
  }

  useLayoutEffect(() => {
    if (open) activeRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeTabId, open, fullscreen, tabs, width]);

  return (
    <aside
      ref={pane}
      inert={!open}
      data-open={open}
      data-fullscreen={fullscreen}
      style={{ "--inspector-width": `${width}px` } as CSSProperties}
      className={cn(
        "sl-inspector relative flex h-full shrink-0 flex-col bg-surface-base",
        !fullscreen && "border-l border-line-subtle",
      )}
    >
      {!fullscreen && handle}
      {/* Extension Tab Bar (Figma: 02 · 基础框架 三栏扩展工作台) */}
      <div
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line-subtle px-3 pb-1"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-1">
          <div
            ref={tabStrip}
            className="flex min-w-0 items-center gap-1 overflow-x-auto"
            onWheel={(event) => {
              if (overflow && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
            }}
          >
            {tabs.map(({ id, view, terminalNumber, browserTitle, browserTabId, workspaceId, browserSessionId }) => {
              const ownerId = browserTabId && content.browserOwners?.get(workspaceId ?? null)?.[browserTabId];
              const session = ownerId ? content.browserChat.sessions[ownerId] : undefined;
              const chatTitle = browserSessionId && content.browserChat.sessions[browserSessionId]?.title;
              const owner = session?.live ? providerDisplayName(session.provider) : null;
              const active = id === activeTabId;
              const { label: title, icon: Icon } = views[view];
              const label = terminalNumber ? `${title} ${terminalNumber}` : browserTitle || title;
              return (
                <div
                  key={id}
                  ref={active ? activeRef : null}
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center rounded-control border pr-1 text-caption font-medium transition-colors",
                    active
                      ? "border-focus/15 bg-selected text-selected-content"
                      : "border-transparent text-content-secondary hover:bg-hover hover:text-content-primary",
                  )}
                >
                  <Button
                    variant="ghost"
                    size="xs"
                    title={[label, owner, session?.title || chatTitle].filter(Boolean).join(" · ")}
                    aria-pressed={active}
                    onClick={() => onSelectTab(id)}
                    type="button"
                  >
                    {Icon && (
                      <Icon
                        className="size-3.25"
                        strokeWidth={1.75}
                      />
                    )}
                    <span className="max-w-36 truncate">{label}</span>
                    {owner && <span className="max-w-20 truncate text-meta text-content-tertiary">{owner}</span>}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`关闭${label}`}
                    onClick={() => handleCloseTab(id)}
                    type="button"
                  >
                    <XIcon className="size-3" />
                  </Button>
                </div>
              );
            })}
          </div>
          {overflow && (
            <label title="所有标签页" className="relative grid has-focus-visible:outline-2 has-focus-visible:outline-focus size-7 shrink-0 place-items-center rounded-control text-content-secondary hover:bg-surface-muted">
              <ChevronDownIcon className="size-4" />
              <NativeSelect
                variant="overlay"
                aria-label="所有标签页"
                value={activeTabId}
                onChange={(event) => onSelectTab(Number(event.target.value))}
              >
                {tabs.map((tab, index) => (
                  <option key={tab.id} value={tab.id}>
                    {index + 1}. {tab.browserTitle || views[tab.view].label}
                    {tab.browserUrl ? ` · ${tab.browserUrl}` : ""}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <Button
            aria-label="打开新标签页"
            onClick={onNewTab}
            size="icon-sm"
            title="新标签页"
            type="button"
            variant="ghost"
          >
            <PlusIcon className="size-3.5" strokeWidth={1.75} />
          </Button>
        </div>

        <Button
          aria-label={fullscreen ? "退出右栏全屏" : "右栏全屏"}
          onClick={() => setFullscreen((v) => !v)}
          size="icon-xs"
          title={fullscreen ? "退出右栏全屏" : "右栏全屏"}
          type="button"
          variant="ghost"
        >
          {fullscreen ? (
            <Minimize2Icon className="size-3.25" strokeWidth={1.75} />
          ) : (
            <Maximize2Icon className="size-3.25" strokeWidth={1.75} />
          )}
        </Button>
      </div>

      {tabs
        .filter((tab) => tab.view !== "browser")
        .map((tab) => (
          <InspectorContent
            key={tab.id}
            visible={tab.id === activeTabId}
            active={open && tab.id === activeTabId}
            item={tab}
            {...content}
            onInsertIntoChat={tab.view === "canvas" ? (payload) => {
              setFullscreen(false);
              content.onInsertIntoChat(payload);
            } : content.onInsertIntoChat}
          />
        ))}

      {Array.from(browserGroups, ([workspaceId, group]) => {
        const selected = group.find((tab) => tab.id === activeTabId);
        return (
          <div key={JSON.stringify(workspaceId)} className={cn("min-h-0 flex-1 flex-col", selected ? "flex" : "hidden")}>
            <WorkspaceBrowser
              chat={content.browserChat}
              active={open && !!selected}
              activeTab={selected ?? null}
              browserTabCount={group.length}
              workspaceId={workspaceId}
              workspaceName={content.workspaces.find((w) => w.id === workspaceId)?.name ?? null}
              syncTabs={content.onSyncBrowserTabs}
              syncOwners={content.onSyncBrowserOwners}
              onNewBrowserTab={content.onNewBrowserTab}
              onInsertIntoChat={content.onInsertIntoChat}
              closeHandlers={closeHandlers.current}
            />
          </div>
        );
      })}
    </aside>
  );
});

// Each stream has its own tab IDs. Keep callbacks stable so switching chats
// doesn't restart the stream or reset local bindings.
function WorkspaceBrowser({ syncTabs, syncOwners, closeHandlers, ...props }:
  Omit<BrowserProps, "onSyncTabs" | "onOwners" | "registerCloseTab"> & {
    syncTabs: ContentProps["onSyncBrowserTabs"];
    syncOwners: ContentProps["onSyncBrowserOwners"];
    closeHandlers: Map<string | null, (id: string) => void>;
  }) {
  const { workspaceId } = props;
  const onSyncTabs = useCallback<BrowserProps["onSyncTabs"]>(
    (tabs, options) => syncTabs(workspaceId, tabs, options), [workspaceId, syncTabs],
  );
  const onOwners = useCallback<BrowserProps["onOwners"]>(
    (owners) => syncOwners(workspaceId, owners), [workspaceId, syncOwners],
  );
  const registerCloseTab = useCallback<BrowserProps["registerCloseTab"]>((handler) => {
    if (handler) closeHandlers.set(workspaceId, handler);
    else closeHandlers.delete(workspaceId);
  }, [workspaceId, closeHandlers]);
  return <BrowserPane {...props} onSyncTabs={onSyncTabs} onOwners={onOwners} registerCloseTab={registerCloseTab} />;
}

function InspectorContent({
  notesHost,
  visible,
  active,
  activeWorkspaceId,
  canvasSessionId,
  gitFocusRequest,
  gitRefreshSignal,
  onInsertIntoChat,
  item,
  onSelectView,
}: ContentProps & { visible: boolean; active: boolean; item: InspectorTab }) {
  const { view: tab } = item;
  const [launcherQuery, setLauncherQuery] = useState("");

  const handleOmniboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    const raw = launcherQuery.trim();
    if (!raw) return;

    setLauncherQuery("");
    onSelectView("browser", raw);
  };

  return (
    <div className={cn("sl-code-scroll min-h-0 flex-1 flex-col overflow-y-auto", visible ? "flex" : "hidden")}>
      {tab === "launcher" ? (
        <div className="flex flex-1 flex-col gap-7 px-9 pt-28 pb-12">
          <form onSubmit={handleOmniboxSubmit}>
            <SearchField
              aria-label={`在 ${readSearchEngine()} 中搜索或输入网址`}
              fieldSize="lg"
              placeholder={`在 ${readSearchEngine()} 中搜索或输入网址`}
              value={launcherQuery}
              onValueChange={setLauncherQuery}
            />
          </form>

          <div className="flex flex-wrap items-start gap-3" role="group" aria-label="打开工具">
            {tools.map(({ id, label, icon: Icon }) => (
              <Button
                variant="secondary"
                size="tile"
                key={id}
                onClick={() => onSelectView(id)}
                type="button"
              >
                <Icon aria-hidden="true" strokeWidth={1.75} />
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : tab === "notes" ? (
        <div ref={notesHost} className="flex min-h-0 flex-1" />
      ) : tab === "canvas" ? (
        <Suspense fallback={<div className="p-4 text-caption text-content-secondary">正在打开画布…</div>}>
          <CanvasPane
            active={active}
            session={canvasSessionId ? { sessionId: canvasSessionId, workspaceId: activeWorkspaceId } : undefined}
            onInsertIntoChat={onInsertIntoChat}
          />
        </Suspense>
      ) : tab === "git" ? (
        <Suspense fallback={<div className="p-4 text-caption text-content-secondary">正在加载 Git 面板…</div>}>
          <GitPane
            active={active}
            workspaceId={activeWorkspaceId}
            focusRequest={gitFocusRequest}
            refreshSignal={gitRefreshSignal}
            onInsertIntoChat={onInsertIntoChat}
          />
        </Suspense>
      ) : (
        <Suspense fallback={<div className="p-4 text-caption text-content-secondary">正在加载终端…</div>}>
          <TerminalPane active={active} workspaceId={item.workspaceId ?? null} />
        </Suspense>
      )}
    </div>
  );
}
