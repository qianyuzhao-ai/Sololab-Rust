import { invoke } from "@tauri-apps/api/core";
import { flushSync } from "react-dom";
import { bindCanvas } from "../../bridge/canvas";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon, WorkflowIcon, CodeXmlIcon, ComponentIcon, CopyIcon, FileUpIcon, FrameIcon, ImportIcon, MessageSquarePlusIcon,
  MousePointer2Icon, PlayIcon, PlusIcon, Redo2Icon, SquareIcon, Trash2Icon, Undo2Icon, type LucideIcon,
} from "lucide-react";
import { Button } from "@sololab/ui";
import type { TimelineEntry } from "../../stores/workbenchStore";
import { LibraryControl, useLibrary } from "./CanvasLibrary";
import { shareChanges } from "./prototype";
import { CanvasStage } from "./CanvasStage";
import { PageDialog } from "./PageDialog";
import {
  type CanvasElement, CanvasTools, appendPages, chatPrompt, defaultPage, needsPreviewChoice,
  readFrames, replyPages, shareState, writeFrames, type Connection, type Frame, type Page,
} from "./model";
import "./canvas.css";

const PrototypeDialog = lazy(() => import("./PrototypeDialog"));
const DesignView = lazy(() => import("./DesignView"));
const ReactDesignView = lazy(() => import("./ReactDesignView"));
const ReactReview = lazy(() => import("./ReactReview"));
const ReactDialog = lazy(() => import("./ReactDialog").then((m) => ({ default: m.ReactDialog })));
type Snapshot = { frames: Frame[]; selection?: string };

function Tool({ icon: Icon, label, onClick, disabled }: {
  icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled} className="canvas-action" onClick={onClick}>
      <Icon />
    </button>
  );
}

function load(key: string) {
  try {
    return { frames: readFrames(localStorage.getItem(key)), failed: false };
  } catch {
    return { frames: [], failed: true };
  }
}

type PaneProps = {
  sessionId?: string;
  workspaceId: string | null;
  timeline?: TimelineEntry[];
  active: boolean;
  onInsertIntoChat: (payload: { text: string }) => void;
};

export default function CanvasPane(props: PaneProps) {
  const library = useLibrary(props.workspaceId);
  return <BoardPane key={library.storageKey} library={library} {...props} />;
}

function BoardPane({ library, workspaceId, sessionId, timeline, active, onInsertIntoChat }: PaneProps & {
  library: ReturnType<typeof useLibrary>;
}) {
  const key = library.storageKey;
  const [tools] = useState(() => new CanvasTools());
  const element = useRef<CanvasElement | undefined>(undefined);
  const pane = useRef<HTMLElement>(null);
  const [initial] = useState(() => load(key));
  const [frames, setFrames] = useState(initial.frames);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [selection, setSelection] = useState<string>();
  const [trail, setTrail] = useState<string[]>([]);
  const [transition, setTransition] = useState<Connection["transition"]>("instant");
  const [showFlow, setShowFlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [designId, setDesignId] = useState<string>();
  const [dialog, setDialog] = useState<"create" | "edit" | "react" | "review" | "prototype">();
  const [managing, setManaging] = useState(false);
  const [receipt, setReceipt] = useState<{ undo: string; before: Frame; after: Frame }>();
  const [reverting, setReverting] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [warning, setWarning] = useState("");
  const [fileError, setFileError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const selected = frames.find((frame) => frame.id === selection);
  const designing = selected && designId === selected.id;
  const canImportReact = workspaceId !== null && isTauriRuntime();
  const pending = useMemo(() => frames.filter(needsPreviewChoice), [frames]);
  const replies = useMemo(() => active && timeline ? replyPages(timeline) : [], [active, timeline]);

  useEffect(() => {
    if (!active) setPlaying(false);
  }, [active]);

  function select(id?: string) {
    if (id !== designId) setDesignId(undefined);
    setSelection(id);
    setPlaying(false);
  }

  function apply(next: Frame[], id?: string, requireSave = false) {
    if (!initial.failed) {
      try {
        localStorage.setItem(key, writeFrames(next));
        setWarning("");
      } catch {
        if (requireSave) throw new Error("Could not save canvas. Reduce the size of the HTML.");
        setWarning("本地存储空间不足或不可用。更改仅保留在当前标签页，请先复制源码。");
      }
    }
    tools.changed();
    setFrames(next);
    select(id);
  }

  function commit(next: Frame[], id?: string, requireSave = false) {
    apply(shareChanges(frames, next), id, requireSave);
    setPast([...past.slice(-29), { frames, selection }]);
    setFuture([]);
  }

  useLayoutEffect(() => { tools.changed(); }, [tools, library.current]);

  useLayoutEffect(() => {
    if (!active) return;
    return bindCanvas((request) => tools.run(request, {
      board: library.current, sessionId, workspaceId, frames, selected, element: designing ? element.current : undefined,
      busy: !!(initial.failed || warning || dialog || managing || reverting || playing ||
        pane.current?.querySelector("input:focus, textarea:focus, [draggable=true]:active, button:active, :active[aria-label='设计画布']")),
      commit: (next, id) => {
        // Publish the next revision before another call can see the old React snapshot.
        flushSync(() => {
          commit(next, id, true);
          setFitKey((n) => n + 1);
        });
      },
    }));
  });

  function history(redo: boolean) {
    const stack = redo ? future : past;
    const next = stack.at(-1);
    if (!next) return;
    setPast(redo ? [...past, { frames, selection }] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, { frames, selection }]);
    apply(next.frames, next.selection);
    setFitKey((n) => n + 1);
  }

  function add(pages: Page[]) {
    const next = appendPages(frames, pages);
    commit(next, next.at(-1)?.id);
    setFitKey((n) => n + 1);
  }

  function update(frame: Frame) {
    commit(frames.map((item) => item.id === frame.id ? frame : item), frame.id);
  }

  function choosePreview(previewScripts: boolean) {
    commit(frames.map((frame) => pending.includes(frame) ? { ...frame, previewScripts } : frame), selection);
  }

  const currentFrames = useRef(frames);
  currentFrames.current = frames;
  async function importFiles(files: File[]) {
    setFileError("");
    try {
      const pages = await Promise.all(files.map(async (file) => {
        if (!/\.html?$/i.test(file.name)) throw new Error();
        return { ...defaultPage, name: file.name.replace(/\.html?$/i, ""), html: await file.text() };
      }));
      if (currentFrames.current !== frames) {
        setFileError("读取期间画布已更改，请重新导入。");
      } else add(pages);
    } catch {
      setFileError("无法读取文件，请选择本地 .html 或 .htm 文件。");
    }
  }

  async function revert() {
    if (!receipt || reverting) return;
    setReverting(true);
    try {
      await invoke("revert_canvas_changes", { workspaceId, token: receipt.undo });
      setReceipt(undefined);
      if (currentFrames.current === frames && frames.includes(receipt.after)) {
        apply(shareChanges(frames, frames.map((f) => f === receipt.after ? receipt.before : f)), receipt.before.id);
        setPast([]);
        setFuture([]);
      }
    } catch (reason) { setFileError(String(reason)); }
    finally { setReverting(false); }
  }

  function configure(frame: Frame, action: "save" | "share" | "fork") {
    if (action === "share") {
      const all = shareState(frames, frame, { ...frame, name: frame.name.slice(0, 117) + " 状态", links: [] });
      commit(all, all.at(-1)?.id);
      setFitKey((n) => n + 1);
    } else update(action === "fork" ? { ...frame, shareId: undefined } : frame);
    if (frame.links?.length) setShowFlow(true);
    setDialog(undefined);
  }

  function navigate(link: Connection) {
    if (!playing || !selected || !frames.some((f) => f.id === link.target)) return;
    setTransition(link.transition);
    setTrail((prev) => [...prev.slice(-63), selected.id]);
    setSelection(link.target);
  }

  function ask() {
    onInsertIntoChat({ text: chatPrompt(selected) });
  }

  function savePage(page: Page) {
    if (dialog === "edit" && selected) {
      update({ ...selected, ...page });
      if (page.width !== selected.width || page.height !== selected.height) setFitKey((n) => n + 1);
    } else add([page]);
    setDialog(undefined);
  }

  return (
    <section
      ref={pane}
      className="flex min-h-0 flex-1 flex-col text-xs"
      onKeyDown={(event) => {
        if (dialog || managing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ||
          (!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== "z") return;
        event.preventDefault();
        history(event.shiftKey);
      }}
    >
      <div className="flex flex-wrap items-center gap-0.5 border-b border-oreo-border-subtle px-2 py-1.5">
        <LibraryControl library={library} onOpenChange={setManaging} blocked={!!warning || reverting || !!receipt || playing} />
        <Tool label="新建画板" icon={PlusIcon} onClick={() => setDialog("create")} />
        <Tool label="导入 HTML 文件" icon={FileUpIcon} onClick={() => input.current?.click()} />
        <Tool label={canImportReact ? "导入 React 组件" : "在桌面端打开项目后可导入 React 组件"}
          icon={ComponentIcon} disabled={!canImportReact} onClick={() => setDialog("react")} />
        <input
          ref={input} type="file" hidden multiple accept=".html,.htm"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void importFiles(files);
          }}
        />
        <Tool label={selected?.react ? "将组件配置插入对话草稿" : selected ? "将画板源码插入对话草稿" : "将设计需求模板插入对话草稿"} icon={MessageSquarePlusIcon} onClick={ask} />
        {replies.length > 0 && (
          <button type="button" className="canvas-action gap-1 px-2" title="导入最近一轮回复中的 HTML" onClick={() => add(replies)}>
            <ImportIcon />导入 {replies.length} 版
          </button>
        )}
        <div className="ml-auto flex">
          <Tool label="撤销" icon={Undo2Icon} disabled={!past.length} onClick={() => history(false)} />
          <Tool label="重做" icon={Redo2Icon} disabled={!future.length} onClick={() => history(true)} />
        </div>
      </div>
      {frames.length > 0 && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-oreo-border-subtle px-2 py-1">
          <select
            aria-label="选择画板" className="mr-auto min-w-20 flex-1 truncate rounded-md bg-transparent px-1 py-1.5"
            value={selected?.id ?? ""} onChange={(e) => select(e.target.value)}
          >
            <option value="">全部画板 ({frames.length})</option>
            {frames.map((frame) => <option key={frame.id} value={frame.id}>{frame.name}</option>)}
          </select>
          {selected?.react ? (
            <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs"
              onClick={() => { setPlaying(false); setDialog("edit"); }}>
              <ComponentIcon />Props
            </Button>
          ) : <Tool label="编辑画板" icon={CodeXmlIcon} disabled={!selected} onClick={() => setDialog("edit")} />}
          {!playing && <Tool label="原型连线与状态" icon={WorkflowIcon} disabled={!selected} onClick={() => setDialog("prototype")} />}
          <Tool label="复制画板" icon={CopyIcon} disabled={!selected} onClick={() => selected && add([{ ...selected, shareId: undefined, name: selected.name + " 副本" }])} />
          <Tool label="删除画板" icon={Trash2Icon} disabled={!selected} onClick={() => commit(frames.filter((f) => f !== selected))} />
          <Button
            size="sm" variant={designing ? "secondary" : "outline"} className="ml-1 h-7 gap-1 px-2 text-xs"
            disabled={!selected} aria-pressed={!!designing}
            onClick={() => { setPlaying(false); setDesignId(designing ? undefined : selected?.id); }}
          >
            <MousePointer2Icon />{designing ? "完成" : "设计"}
          </Button>
          <Button
            size="sm" className="ml-1 h-7 gap-1 px-2 text-xs" disabled={!selected}
            title={playing ? "停止并重置页面" : "聚焦画板并启用交互，仅播放可信内容"}
            onClick={() => { setDesignId(undefined); setTransition("instant"); setTrail([]); setPlaying(!playing); }}
          >
            {playing ? <SquareIcon /> : <PlayIcon />}{playing ? "停止" : "播放"}
          </Button>
        </div>
      )}
      {library.error && <p className="p-2 text-destructive" role="alert">{library.error}</p>}
      {playing && !!trail.length && <div className="flex items-center gap-2 border-b border-oreo-border-subtle px-2">
        <button className="canvas-action gap-1" onClick={() => {
          setTransition("instant");
          setSelection(trail.at(-1));
          setTrail(trail.slice(0, -1));
        }}><ArrowLeftIcon />返回上一页</button>
        <span className="truncate text-oreo-secondary">{selected?.name}</span>
      </div>}
      {!!selected?.react?.edits?.length && !playing && (
        <div className="flex flex-wrap items-center gap-2 border-b border-oreo-border-subtle px-3 py-1.5">
          <span className="mr-auto text-oreo-secondary">{selected.react.edits.length} 处样式草稿</span>
          <button type="button" className="canvas-action px-1" onClick={() => update({ ...selected, react: { ...selected.react!, edits: [] } })}>清除草稿</button>
          <Button size="sm" className="h-7 px-2 text-xs" disabled={!!warning || initial.failed || reverting}
            onClick={() => setDialog("review")}>审查修改</Button>
        </div>
      )}
      {receipt && <div role="status" className="flex flex-wrap items-center gap-2 border-b border-oreo-border-subtle px-3 py-1">
        <span className="mr-auto truncate">已同步「{receipt.after.name}」到项目</span>
        <button className="canvas-action" disabled={reverting} onClick={() => void revert()}>撤回同步</button>
        <button className="canvas-action" disabled={reverting} onClick={() => setReceipt(undefined)}>关闭提示</button>
      </div>}
      {!designing && !playing && pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-oreo-border-subtle px-3 py-1.5">
          <span className="mr-auto text-oreo-secondary">{pending.length} 个画板的内嵌脚本尚未运行</span>
          <button type="button" className="canvas-action px-1" onClick={() => choosePreview(false)}>保持静态</button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs"
            title={pending.map((frame) => frame.name).join("、")}
            onClick={() => choosePreview(true)}>信任并预览全部</Button>
        </div>
      )}
      {(initial.failed || warning || fileError) && (
        <p className="px-3 py-2 text-destructive" role="alert">
          {initial.failed ? "无法读取已保存的画布，已保留原始数据。本次更改不会保存。" : warning} {fileError}
        </p>
      )}
      {designing ? (
        <Suspense fallback={<p className="p-3">正在解析图层…</p>}>
          {selected.react ? active && (
            <ReactDesignView element={element} key={selected.id} frame={selected} workspaceId={workspaceId}
              themeCss={library.css} paused={managing || !!dialog || !!warning || initial.failed} onChange={update} onInsertIntoChat={onInsertIntoChat} />
          ) : (
            <DesignView themeCss={library.css} element={element} key={selected.id} frame={selected} onChange={update} onInsertIntoChat={onInsertIntoChat} />
          )}
        </Suspense>
      ) : <CanvasStage
        themeCss={library.css} transition={transition} navigate={navigate}
        showFlow={showFlow} toggleFlow={() => setShowFlow(!showFlow)}
        frames={frames} fitKey={fitKey} selected={selected} visible={active} playing={playing && active}
        onSelect={select} onChange={update} onEdit={() => setDialog("edit")}
      >
        {!frames.length && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <FrameIcon className="mb-1 size-8 text-oreo-secondary" strokeWidth={1.4} />
            <h2 className="text-base font-medium">在画布上比较设计方案</h2>
            <p className="max-w-64 leading-5 text-oreo-secondary">
              {canImportReact ? "导入项目组件或 HTML，或让 Agent 在对话中创建画板。" : "导入单文件 HTML，或让 Agent 在对话中创建画板。"}
            </p>
            <div className="mt-1 flex gap-2">
              <Button size="sm" onClick={() => setDialog("create")}><PlusIcon />新建画板</Button>
              <Button size="sm" variant="outline" onClick={() => input.current?.click()}>导入 HTML</Button>
            </div>
            {canImportReact && <Button size="sm" variant="outline" onClick={() => setDialog("react")}>
              <ComponentIcon />导入 React 组件
            </Button>}
            <Button variant="ghost" size="sm" className="text-oreo-secondary" onClick={ask}>
              <MessageSquarePlusIcon />在对话中描述设计需求
            </Button>
          </div>
        )}
      </CanvasStage>}
      {dialog === "prototype" && selected ? (
        <Suspense fallback={null}>
          <PrototypeDialog frames={frames} frame={selected} onClose={() => setDialog(undefined)} onSave={configure} />
        </Suspense>
      ) : dialog === "review" && selected?.react && workspaceId ? (
        <Suspense fallback={<p className="p-3">正在准备审查…</p>}>
          <ReactReview workspaceId={workspaceId} preview={selected.react} onClose={() => setDialog(undefined)}
            onApply={({ undo, bundle }) => {
              const after = { ...selected, react: { ...selected.react!, bundle, edits: [] } };
              setReceipt({ undo, before: selected, after });
              apply(shareChanges(frames, frames.map((f) => f === selected ? after : f)), selected.id);
              setPast([]);
              setFuture([]);
              setDialog(undefined);
            }} />
        </Suspense>
      ) : dialog && (dialog === "react" || (dialog === "edit" && selected?.react)) && workspaceId !== null ? (
        <Suspense fallback={<p className="p-3">正在打开组件配置…</p>}>
          <ReactDialog workspaceId={workspaceId} frame={dialog === "edit" ? selected : undefined}
            onClose={() => setDialog(undefined)} onSave={savePage} />
        </Suspense>
      ) : dialog && (
        <PageDialog
          page={dialog === "edit" && selected ? selected : { ...defaultPage, name: `画板 ${frames.length + 1}` }}
          editing={dialog === "edit"}
          onClose={() => setDialog(undefined)}
          onSave={savePage}
        />
      )}
    </section>
  );
}
