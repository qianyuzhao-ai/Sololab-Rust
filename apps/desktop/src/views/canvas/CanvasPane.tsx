import { CanvasSwitcher } from "./CanvasSwitcher";
import { flushSync } from "react-dom";
import { bindCanvas } from "../../bridge/canvas";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@sololab/ui";
import { useLibrary } from "./CanvasLibrary";
import { LegacyImportError, openCanvasStorage, type CanvasStorage } from "./canvasStorage";
import { shareChanges } from "./prototype";
import { CanvasStage } from "./CanvasStage";
import { HtmlFrameDialog } from "./HtmlFrameDialog";
import { followTargets, type Scene } from "./drawing";
import { CanvasTools, appendPages, chatPrompt, needsPreviewChoice, type Connection, type Frame, type Page } from "./model";
import "./canvas.css";

type Snapshot = { scene: Scene; selection: string[] };

type PaneProps = {
  // Only an active conversation can call canvas tools. It never selects a library.
  session?: { sessionId: string; workspaceId: string | null };
  active: boolean;
  onInsertIntoChat: (payload: { text: string }) => void;
};

export default function CanvasPane(props: PaneProps) {
  const [attempt, setAttempt] = useState(0);
  const [skipUnreadable, setSkipUnreadable] = useState(false);
  return <CanvasSession key={attempt} {...props} skipUnreadable={skipUnreadable}
    reload={(skip = false) => { setSkipUnreadable(skip); setAttempt((n) => n + 1); }} />;
}

function CanvasSession({ reload, skipUnreadable, ...props }: PaneProps & {
  reload: (skip?: boolean) => void;
  skipUnreadable: boolean;
}) {
  const [storage, setStorage] = useState<CanvasStorage>();
  const [error, setError] = useState("");
  const [importFailed, setImportFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    function report(reason: unknown) {
      if (disposed) return;
      setImportFailed(reason instanceof LegacyImportError);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    // Avoid running legacy import twice during StrictMode's setup probe.
    void Promise.resolve().then(async () => {
      if (disposed) return;
      const result = await openCanvasStorage(report, skipUnreadable);
      if (!disposed) setStorage(result);
    }).catch(report);
    return () => { disposed = true; };
  }, [skipUnreadable]);

  return (
    <>
      {error && <div className="flex flex-wrap items-center gap-2 p-2 text-caption" role="alert">
        <span className="min-w-0 grow basis-44 wrap-anywhere text-status-error">
          {storage ? "画布未保存，重新加载将丢弃未保存的修改。" : "无法打开画布。"}{error}
        </span>
        {importFailed && <Button size="sm" variant="outline" onClick={() => reload(true)}>仅导入可用画布</Button>}
        <Button size="sm" variant="outline" onClick={() => reload()}>重新加载</Button>
      </div>}
      {storage ? <StoredCanvas storage={storage} {...props} /> : !error && <p className="p-3 text-caption">正在读取画布…</p>}
    </>
  );
}

function StoredCanvas({ storage, ...props }: PaneProps & { storage: CanvasStorage }) {
  const library = useLibrary(storage);
  const switcher = useRef<HTMLButtonElement>(null);
  return <BoardPane key={library.current.id} library={library} switcher={switcher} {...props} />;
}

function BoardPane({ library, switcher, session, active, onInsertIntoChat }: PaneProps & {
  library: ReturnType<typeof useLibrary>;
  switcher: React.RefObject<HTMLButtonElement | null>;
}) {
  const { storage } = library;
  const [tools] = useState(() => new CanvasTools());
  const pane = useRef<HTMLElement>(null);
  const [scene, setScene] = useState(() => storage.scene(library.current.id));
  const { frames, drawings } = scene;
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
  const [trail, setTrail] = useState<string[]>([]);
  const [transition, setTransition] = useState<Connection["transition"]>("instant");
  const [showFlow, setShowFlow] = useState(false);
  const [playback, setPlayback] = useState<"inline" | "focus">();
  const playing = playback !== undefined;
  const [managing, setManaging] = useState(false);
  const [editor, setEditor] = useState<Frame | "new">();
  const [fitKey, setFitKey] = useState(0);
  const [warning, setWarning] = useState("");
  const selected = frames.find((frame) => selection.length === 1 && frame.id === selection[0]);
  const pending = useMemo(() => frames.filter(needsPreviewChoice), [frames]);

  useEffect(() => {
    if (!active) setPlayback(undefined);
  }, [active]);

  function select(ids: string[]) {
    setSelection(ids);
    setPlayback(undefined);
  }

  function activate(frame: Frame) {
    select([frame.id]);
    setTransition("instant");
    setTrail([]);
    // A canvas click must not grant script permission to an untrusted import.
    if (frame.previewScripts === true) setPlayback("inline");
  }

  function apply(next: Scene, ids: string[], requireSave = false) {
    try {
      storage.saveScene(library.current.id, next);
      setWarning("");
    } catch (reason) {
      if (requireSave) throw reason;
      if (!storage.failed) setWarning("画布未保存。" + String(reason));
    }
    tools.changed();
    setScene(next);
    select(ids);
  }

  function commit(next: Scene, ids: string[], requireSave = false) {
    const merged = next.frames === frames ? next : { ...next, frames: shareChanges(frames, next.frames) };
    apply(followTargets(merged), ids, requireSave);
    setPast([...past.slice(-29), { scene, selection }]);
    setFuture([]);
  }

  useLayoutEffect(() => { tools.changed(); }, [tools, library.current]);

  useLayoutEffect(() => {
    if (!active) return;
    return bindCanvas(async (request) => {
      const result = tools.run(request, {
        board: library.current, sessionId: session?.sessionId, workspaceId: session?.workspaceId ?? null,
        frames, drawings, selected,
        busy: !!(storage.failed || warning || managing || editor || playing ||
          pane.current?.querySelector("button:active, [data-canvas-editing]")),
        commit: (next, id) => {
          // Publish the next revision before another call can see the old React snapshot.
          flushSync(() => {
            commit({ frames: next, drawings }, [id], true);
            if (next.length > frames.length) setFitKey((n) => n + 1);
          });
        },
      });
      await storage.flush();
      return result;
    });
  });

  function deleteSelection() {
    const ids = new Set(selection);
    commit({
      frames: frames.filter((frame) => !ids.has(frame.id)),
      drawings: drawings.filter((item) => !ids.has(item.id)),
    }, []);
  }

  function history(redo: boolean) {
    const stack = redo ? future : past;
    const next = stack.at(-1);
    if (!next) return;
    setPast(redo ? [...past, { scene, selection }] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, { scene, selection }]);
    apply(next.scene, next.selection);
  }

  function choosePreview(previewScripts: boolean) {
    commit({ drawings, frames: frames.map((frame) =>
      pending.includes(frame) ? { ...frame, previewScripts } : frame) }, selection);
  }

  function savePage(page: Page) {
    if (!editor) return;
    if (editor === "new") {
      const next = appendPages(frames, [page], drawings);
      commit({ frames: next, drawings }, [next.at(-1)!.id]);
      setFitKey((n) => n + 1);
    } else {
      const next = frames.map((frame) => {
        if (frame.id === editor.id) return { ...frame, ...page };
        if (editor.shareId && frame.shareId === editor.shareId && page.html !== editor.html) {
          return { ...frame, previewScripts: page.previewScripts };
        }
        return frame;
      });
      commit({ frames: next, drawings }, [editor.id]);
    }
    setEditor(undefined);
  }

  function navigate(link: Connection) {
    if (!playing || !selected || !frames.some((f) => f.id === link.target)) return;
    setTransition(link.transition);
    setTrail((prev) => [...prev.slice(-63), selected.id]);
    setPlayback("focus");
    setSelection([link.target]);
  }

  const blocked = !!warning || playback === "focus" || !!library.disabled;
  return (
    <section
      ref={pane}
      className="canvas-pane flex min-h-0 min-w-0 flex-1 flex-col text-caption"
    >
      {playing && !!trail.length && <div className="flex items-center gap-2 border-b border-line-subtle px-2">
        <Button
          variant="ghost"
          size="sm" onClick={() => {
          setTransition("instant");
          setSelection(trail.slice(-1));
          setTrail(trail.slice(0, -1));
        }}><ArrowLeftIcon />返回上一页</Button>
        <span className="truncate text-content-secondary">{selected?.name}</span>
      </div>}
      {!playing && pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line-subtle px-3 py-1.5">
          <span className="mr-auto text-content-secondary">{pending.length} 个画板的内嵌脚本尚未运行</span>
          <Button variant="ghost" size="sm" type="button" onClick={() => choosePreview(false)}>保持静态</Button>
          <Button size="sm" variant="outline"
            title={pending.map((frame) => frame.name).join("、")}
            onClick={() => choosePreview(true)}>信任并预览全部</Button>
        </div>
      )}
      {warning && <p className="px-3 py-2 text-status-error" role="alert">{warning}</p>}
      <div className="canvas-workspace">
        <CanvasStage
          onAsk={() => onInsertIntoChat({ text: chatPrompt(selected, drawings.filter((d) => selection.includes(d.id))) })}
          onEditHtml={(frame) => setEditor(frame ?? "new")}
          onPlay={() => {
            setTransition("instant");
            setTrail([]);
            setPlayback(playing ? undefined : "focus");
          }}
          viewKey={library.current.id}
          themeCss={library.css} transition={transition} navigate={navigate}
          showFlow={showFlow} toggleFlow={() => setShowFlow(!showFlow)}
          scene={scene} fitKey={fitKey} selected={selected} visible={active} playing={playing && active}
          focused={playback === "focus" && active} onActivate={activate}
          selection={selection} onSelect={select} onChange={commit}
          onDelete={selection.length ? deleteSelection : undefined}
          onUndo={past.length ? () => history(false) : undefined}
          onRedo={future.length ? () => history(true) : undefined}
        />
        <CanvasSwitcher trigger={switcher} library={library} blocked={blocked}
          open={managing} onOpenChange={setManaging} />
      </div>
      {editor && <HtmlFrameDialog frame={editor === "new" ? undefined : editor}
        onSave={savePage} onClose={() => setEditor(undefined)} />}
    </section>
  );
}
