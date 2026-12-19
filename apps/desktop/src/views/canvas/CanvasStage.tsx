import { useMemo } from "react";
import {
  CodeXmlIcon, GripVerticalIcon, MaximizeIcon, MessageSquarePlusIcon, MinusIcon, PlayIcon,
  PlusIcon, Redo2Icon, SquareIcon, Undo2Icon, WorkflowIcon,
} from "lucide-react";
import { Button, Kbd, cn } from "@sololab/ui";
import type { Connection, Frame } from "./model";
import { FrameContent, frameObserver } from "./FrameContent";
import { useCanvasGestures, type StageInput } from "./useCanvasGestures";
import { DrawingLayer, Handles } from "./DrawingLayer";
import { CanvasToolbar, DrawingStyle } from "./CanvasToolbar";

export function CanvasStage(props: StageInput & {
  onAsk: () => void;
  onPlay: () => void;
  onEditHtml: (frame?: Frame) => void;
  themeCss: string;
  transition: Connection["transition"];
  navigate: (link: Connection) => void;
  showFlow: boolean;
  toggleFlow: () => void;
}) {
  const {
    themeCss, transition, navigate, showFlow, toggleFlow, selected, visible, playing, focused, onActivate,
    selection, onSelect, onDelete, onUndo, onRedo, onAsk, onPlay, onEditHtml,
  } = props;
  const {
    world, percentage, zoom, fitAll, viewport, draft, editAt, tool, choose, style, restyle, editing, setEditing, finishText,
    focus, pan, panning, setPageSpace, box, start, move, cancel, runEdit, duplicate, selectedDrawings, guides,
    frames, drawings, targets,
  } = useCanvasGestures(props);
  const observe = useMemo(() => frameObserver(viewport), []);
  const selectable = !pan && !playing && !editing && tool === "select";
  const single = selectable && selection.length === 1
    ? frames.find((f) => f.id === selection[0]) ?? drawings.find((d) => d.id === selection[0]) : undefined;
  const askLabel = selected ? "将画板源码插入对话草稿" : selectedDrawings.length
    ? "将选中草图插入对话草稿" : "将设计需求模板插入对话草稿";
  const fitLabel = focused ? "适应当前画板" : drawings.length ? "展示全部内容" : "展示全部画板";
  const byId = showFlow && !playing ? new Map(frames.map(f => [f.id, f])) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-muted">
      <div className="canvas-viewport relative min-h-0 flex-1 overflow-hidden">
        <div
          role="region" aria-label="设计画布" tabIndex={0} ref={viewport}
          className={cn("canvas-surface absolute inset-0 touch-none overflow-clip outline-none select-none",
            panning ? "cursor-grabbing" : pan ? "cursor-grab" : tool === "text" ? "cursor-text"
              : tool === "select" ? "cursor-default" : "cursor-crosshair")}
          style={{
            backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 15%, transparent) 0.85px, transparent 1px)",
          }}
          onDoubleClick={editAt}
          onPointerDown={(e) => start(e)}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onLostPointerCapture={(e) => cancel(true, e.pointerId)}
          onPointerCancel={(e) => cancel(true, e.pointerId)}
        >
          {selectable && !frames.length && !drawings.length && !box && (
            <div className="pointer-events-none absolute inset-0 flex flex-wrap content-center items-center justify-center gap-x-4 gap-y-2 pr-10 text-caption text-content-tertiary">
              <span className="flex items-center gap-1.5"><Kbd>P</Kbd>自由绘制</span>
              <span className="flex items-center gap-1.5"><Kbd>T</Kbd>添加文字</span>
            </div>
          )}
          <div ref={world} className="canvas-world absolute inset-0 origin-top-left">
            {byId && (
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible text-focus">
                <defs>
                  <marker id="canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0 0L10 5L0 10Z" fill="currentColor" />
                  </marker>
                </defs>
                {frames.map((from) => from.links?.map((link, i) => {
                  const to = byId.get(link.target);
                  if (!to) return null;
                  const forward = to.x >= from.x;
                  const ax = from.x + (forward ? from.width : 0);
                  const bx = to.x + (forward ? 0 : to.width);
                  const ay = from.y + from.height * (i + 1) / (from.links!.length + 1);
                  const by = to.y + to.height / 2;
                  const mid = (ax + bx) / 2;
                  return <path key={from.id + i} d={`M${ax} ${ay} C${mid} ${ay} ${mid} ${by} ${bx} ${by}`} stroke="currentColor"
                    strokeWidth="calc(1.5px / var(--canvas-scale))" fill="none" markerEnd="url(#canvas-arrow)" />;
                }))}
              </svg>
            )}
            {!!guides?.length && (
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible" stroke="var(--color-canvas-guide)" strokeWidth="calc(1px / var(--canvas-scale))">
                {guides.map((line, i) => (
                  <line key={i} {...line} shapeRendering="crispEdges" />
                ))}
              </svg>
            )}
            {frames.map((frame) => {
              const active = selection.includes(frame.id);
              const play = active && playing;
              return (
                <div
                  key={frame.id}
                  className={cn("canvas-frame absolute", active && "z-10", play && "canvas-playing")}
                  onDoubleClick={() => { if (selectable) onActivate(frame); }}
                  data-selectable={selectable && !box && !guides || undefined}
                  data-selected={active || undefined}
                  style={{
                    left: frame.x, top: frame.y, width: frame.width, height: frame.height,
                  }}
                  onPointerDown={(e) => start(e, frame)}
                >
                  <div className="canvas-frame-heading">
                    <span className="canvas-frame-name" title={frame.previewScripts && !play ? frame.name + " · 双击或按 Enter 进入交互" : frame.name}>
                      {active && <GripVerticalIcon size={14} className="shrink-0" />}
                      <span className="truncate">{frame.name}</span>
                    </span>
                    <span className="canvas-dimensions ml-auto shrink-0 tabular-nums">{frame.width} × {frame.height}</span>
                  </div>
                  <div className={cn("size-full overflow-hidden bg-surface-frame shadow-control ring-1 ring-overlay/40", pan && "pointer-events-none")}>
                    <FrameContent frame={active && selected ? selected : frame} visible={visible} play={play}
                      observe={frames.length > 8 ? observe : undefined}
                      themeCss={themeCss} transition={transition} navigate={play ? navigate : undefined} onHand={setPageSpace} onExit={play ? () => {
                        onSelect(selection);
                        focus();
                      } : undefined} />
                  </div>
                  {active && (
                    <div aria-hidden="true" className="canvas-frame-outline">
                      {!single && <><i /><i /><i /><i /></>}
                    </div>
                  )}
                </div>
              );
            })}
            {!focused && <DrawingLayer targets={targets} frames={frames} drawings={drawings} selection={selection} editing={editing} draft={draft}
              mode={selectable ? "select" : !pan && !playing && tool === "eraser" ? "eraser" : "inactive"}
              onStart={start} onEdit={setEditing} onFinish={finishText} />}
            {single && <Handles item={single} onStart={start} />}
          </div>
          {box && <div aria-hidden className="pointer-events-none absolute z-20 border border-canvas-selection bg-canvas-selection/10"
            style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />}
        </div>
      </div>
      {!playing && <CanvasToolbar tool={pan ? "hand" : tool} choose={choose}
        onDuplicate={onDelete ? () => runEdit(duplicate) : undefined}
        onDelete={onDelete ? () => runEdit(onDelete) : undefined} />}
      <div className="canvas-actions" role="group" aria-label="原型与对话">
        {playing ? (
          <Button size="sm" aria-label="停止" title="停止并重置页面 (Esc)" onClick={() => { onPlay(); focus(); }}>
            <SquareIcon />停止
          </Button>
        ) : <>
          <Button variant="ghost" size="sm" aria-label="添加 HTML 原型" title="粘贴或导入 HTML 原型"
            onClick={() => { choose("select", false); onEditHtml(); }}>
            <PlusIcon />HTML
          </Button>
          {frames.some((frame) => frame.links?.length) && (
            <Button variant="tool" size="icon-sm" aria-pressed={showFlow} title="显示原型连线"
              aria-label="显示原型连线" onClick={toggleFlow}><WorkflowIcon /></Button>
          )}
        </>}
        <span className="mx-0.5 h-4 border-l border-line" />
        <Button variant="ghost" size="icon-sm" title={askLabel} aria-label={askLabel} onClick={onAsk}>
          <MessageSquarePlusIcon />
        </Button>
      </div>
      {!playing && !editing && (selected ? (
        <div className="canvas-options" role="group" aria-label="画板操作">
          <Button size="sm" onClick={() => { choose("select"); onPlay(); }}
            title="聚焦画板并启用交互，仅播放可信内容"><PlayIcon />播放</Button>
          <Button variant="ghost" size="sm" onClick={() => onEditHtml(selected)}>
            <CodeXmlIcon />编辑 HTML
          </Button>
        </div>
      ) : (
        <DrawingStyle tool={tool} style={style} selected={selectedDrawings} onChange={restyle} />
      ))}
      <div className="canvas-bottom">
        {!playing && <div role="group" aria-label="撤销和重做">
          <Button
            variant="ghost"
            size="icon" title="撤销 (⌘/Ctrl Z)" aria-label="撤销"
            disabled={!onUndo} onClick={() => runEdit(onUndo)}><Undo2Icon /></Button>
          <Button
            variant="ghost"
            size="icon" title="重做 (⌘/Ctrl Shift Z)" aria-label="重做"
            disabled={!onRedo} onClick={() => runEdit(onRedo)}><Redo2Icon /></Button>
        </div>}
        <div className="canvas-zoom" role="group" aria-label="画布缩放">
          <Button variant="ghost" size="icon" title="缩小" aria-label="缩小" onClick={() => zoom(0.8)}><MinusIcon /></Button>
          <Button variant="ghost" aria-label="恢复 100%" className="min-w-12" title="恢复 100%" ref={percentage} onClick={() => zoom()} />
          <Button variant="ghost" size="icon" title="放大" aria-label="放大" onClick={() => zoom(1.25)}><PlusIcon /></Button>
          <div className="mx-1 h-4 border-l border-line" />
          <Button
            variant="ghost"
            size="icon" title={fitLabel}
            aria-label={fitLabel} onClick={() => fitAll()}><MaximizeIcon /></Button>
        </div>
      </div>
    </div>
  );
}
