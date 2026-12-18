import { CanvasSwitcher, type ProjectPickerProps } from "./CanvasSwitcher";
import { flushSync } from "react-dom";
import { bindCanvas } from "../../bridge/canvas";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@sololab/ui";
import { CreateCanvasDialog, useLibrary } from "./CanvasLibrary";
import { openCanvasStorage, type CanvasStorage } from "./canvasStorage";
import { shareChanges } from "./prototype";
import { CanvasStage } from "./CanvasStage";
import { CanvasTools, chatPrompt, needsPreviewChoice, type Connection, type Frame } from "./model";
import "./canvas.css";

type Snapshot = { frames: Frame[]; selection: string[] };

type PaneProps = ProjectPickerProps & {
  sessionId?: string;
  active: boolean;
  onInsertIntoChat: (payload: { text: string }) => void;
};

export default function CanvasPane(props: PaneProps) {
  const [attempt, setAttempt] = useState(0);
  return <CanvasSession key={JSON.stringify([props.workspaceId, attempt])} {...props}
    reload={() => setAttempt((n) => n + 1)} />;
}

function CanvasSession({ reload, ...props }: PaneProps & { reload: () => void }) {
  const [storage, setStorage] = useState<CanvasStorage>();
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    function report(reason: unknown) {
      if (!disposed) setError(String(reason));
    }
    // Avoid running legacy import twice during StrictMode's setup probe.
    void Promise.resolve().then(async () => {
      if (disposed) return;
      const result = await openCanvasStorage(props.workspaceId, report);
      if (!disposed) setStorage(result);
    }).catch(report);
    return () => { disposed = true; };
  }, [props.workspaceId]);

  return (
    <>
      {error && <div className="flex items-center gap-2 p-2 text-xs" role="alert">
        <span className="min-w-0 flex-1 break-words text-destructive">
          {storage ? "画布未保存，重新加载将丢弃未保存的修改。" : "无法打开画布。"}{error}
        </span>
        <Button size="sm" variant="outline" onClick={reload}>重新加载</Button>
      </div>}
      {storage ? <StoredCanvas storage={storage} {...props} /> : !error && <p className="p-3 text-xs">正在读取画布…</p>}
    </>
  );
}

function StoredCanvas({ storage, ...props }: PaneProps & { storage: CanvasStorage }) {
  const library = useLibrary(storage);
  return <BoardPane key={library.current.id} library={library} {...props} />;
}

function BoardPane({ library, projects, onProject, workspaceId, sessionId, active, onInsertIntoChat }: PaneProps & {
  library: ReturnType<typeof useLibrary>;
}) {
  const { storage } = library;
  const [tools] = useState(() => new CanvasTools());
  const pane = useRef<HTMLElement>(null);
  const [frames, setFrames] = useState(() => storage.frames(library.current.id));
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
  const [trail, setTrail] = useState<string[]>([]);
  const [transition, setTransition] = useState<Connection["transition"]>("instant");
  const [showFlow, setShowFlow] = useState(false);
  const [playback, setPlayback] = useState<"inline" | "focus">();
  const playing = playback !== undefined;
  const [managing, setManaging] = useState(false);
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

  function apply(next: Frame[], ids: string[], requireSave = false) {
    try {
      storage.saveFrames(library.current.id, next);
      setWarning("");
    } catch (reason) {
      if (requireSave) throw reason;
      setWarning("画布未保存。" + String(reason));
    }
    tools.changed();
    setFrames(next);
    select(ids);
  }

  function commit(next: Frame[], ids: string[], requireSave = false) {
    apply(shareChanges(frames, next), ids, requireSave);
    setPast([...past.slice(-29), { frames, selection }]);
    setFuture([]);
  }

  useLayoutEffect(() => { tools.changed(); }, [tools, library.current]);

  useLayoutEffect(() => {
    if (!active) return;
    return bindCanvas(async (request) => {
      const result = tools.run(request, {
        board: library.current, sessionId, workspaceId, frames, selected,
        busy: !!(storage.failed || warning || managing || playback === "focus" ||
          pane.current?.querySelector("button:active, :active[aria-label='设计画布']")),
        commit: (next, id) => {
          // Publish the next revision before another call can see the old React snapshot.
          flushSync(() => {
            commit(next, [id], true);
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
    const remaining = frames.filter(frame => !ids.has(frame.id));
    if (remaining.length !== frames.length) commit(remaining, []);
  }

  function history(redo: boolean) {
    const stack = redo ? future : past;
    const next = stack.at(-1);
    if (!next) return;
    setPast(redo ? [...past, { frames, selection }] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, { frames, selection }]);
    apply(next.frames, next.selection);
  }

  function choosePreview(previewScripts: boolean) {
    commit(frames.map((frame) => pending.includes(frame) ? { ...frame, previewScripts } : frame), selection);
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
      className="canvas-pane flex min-h-0 min-w-0 flex-1 flex-col text-xs"
    >
      {library.error && <p className="p-2 text-destructive" role="alert">{library.error}</p>}
      {playing && !!trail.length && <div className="flex items-center gap-2 border-b border-oreo-border-subtle px-2">
        <button className="canvas-action gap-1" onClick={() => {
          setTransition("instant");
          setSelection(trail.slice(-1));
          setTrail(trail.slice(0, -1));
        }}><ArrowLeftIcon />返回上一页</button>
        <span className="truncate text-oreo-secondary">{selected?.name}</span>
      </div>}
      {!playing && pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-oreo-border-subtle px-3 py-1.5">
          <span className="mr-auto text-oreo-secondary">{pending.length} 个画板的内嵌脚本尚未运行</span>
          <button type="button" className="canvas-action px-1" onClick={() => choosePreview(false)}>保持静态</button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs"
            title={pending.map((frame) => frame.name).join("、")}
            onClick={() => choosePreview(true)}>信任并预览全部</Button>
        </div>
      )}
      {warning && <p className="px-3 py-2 text-destructive" role="alert">{warning}</p>}
      <div className="canvas-workspace">
        <CanvasStage
          onAsk={() => onInsertIntoChat({ text: chatPrompt(selected) })}
          onPlay={() => {
            setTransition("instant");
            setTrail([]);
            setPlayback(playing ? undefined : "focus");
          }}
          viewKey={JSON.stringify([workspaceId, library.current.id])}
          themeCss={library.css} transition={transition} navigate={navigate}
          showFlow={showFlow} toggleFlow={() => setShowFlow(!showFlow)}
          frames={frames} fitKey={fitKey} selected={selected} visible={active} playing={playing && active}
          focused={playback === "focus" && active} onActivate={activate}
          selection={selection} onSelect={select} onChange={commit}
          onDelete={selection.length ? deleteSelection : undefined}
          onUndo={past.length ? () => history(false) : undefined}
          onRedo={future.length ? () => history(true) : undefined}
        />
        <CanvasSwitcher projects={projects} onProject={onProject} workspaceId={workspaceId}
          library={library} blocked={blocked} onCreate={() => setManaging(true)} />
      </div>
      {managing && <CreateCanvasDialog library={library} onClose={() => setManaging(false)} />}
    </section>
  );
}
