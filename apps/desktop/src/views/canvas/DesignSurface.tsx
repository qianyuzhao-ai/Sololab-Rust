import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FocusIcon, MinusIcon, PlusIcon } from "lucide-react";
import { cn } from "@sololab/ui";
import type { Bounds, Box } from "./designChannel";
import type { Frame } from "./model";

function Outline({ box, scale, selected }: { box: Box; scale: number; selected?: boolean }) {
  if (!box.width && !box.height) return null;
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute border border-blue-500", selected ? "ring-1 ring-blue-500" : "bg-blue-500/10")}
      style={{ left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale }}
    />
  );
}

export function DesignSurface({ frame, srcDoc, documentId, connect, bounds, notice, onDismiss, actions, children }: {
  frame: Frame;
  srcDoc: string;
  documentId?: string;
  connect: (target: Window | null) => void;
  bounds: Bounds;
  notice?: string;
  onDismiss?: () => void;
  actions?: ReactNode;
  children?: (scale: number) => ReactNode;
}) {
  const { selection, hover } = bounds;
  const area = useRef<HTMLDivElement>(null);
  const [auto, setAuto] = useState(1);
  const [zoom, setZoom] = useState<number>();
  const scale = zoom ?? auto;
  useLayoutEffect(() => {
    const el = area.current!;
    const observer = new ResizeObserver(() => {
      setAuto(Math.max(0.02, Math.min(1, (el.clientWidth - 32) / frame.width, (el.clientHeight - 32) / frame.height)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [frame.width, frame.height]);

  return (
    <div className="flex min-h-0 min-w-0 flex-col bg-oreo-subtle">
      <div ref={area} className="flex min-h-0 flex-1 overflow-auto p-4">
        <div className="relative m-auto shrink-0 overflow-hidden bg-white shadow-sm" style={{ width: frame.width * scale, height: frame.height * scale }}>
          <iframe
            key={documentId}
            title={`设计 · ${frame.name}`} sandbox="allow-scripts" referrerPolicy="no-referrer"
            srcDoc={srcDoc} onLoad={(e) => connect(e.currentTarget.contentWindow)}
            className="block origin-top-left border-0"
            style={{ width: frame.width, height: frame.height, transform: `scale(${scale})` }}
          />
          {hover && hover.id !== selection?.id && <Outline box={hover} scale={scale} />}
          {selection && <Outline box={selection} scale={scale} selected />}
          {children?.(scale)}
        </div>
      </div>
      {notice && <button role="alert" className="max-h-24 cursor-pointer overflow-auto break-all p-2 text-xs text-destructive" onClick={onDismiss}>{notice}</button>}
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-1 border-t border-oreo-border-subtle bg-oreo-base py-1">
        <button className="canvas-action" aria-label="缩小" onClick={() => setZoom(Math.max(0.02, scale / 1.25))}><MinusIcon /></button>
        <button className="canvas-action tabular-nums" title="恢复 100%" onClick={() => setZoom(1)}>{Math.round(scale * 100)}%</button>
        <button className="canvas-action" aria-label="放大" onClick={() => setZoom(Math.min(4, scale * 1.25))}><PlusIcon /></button>
        <button className="canvas-action" aria-label="适应画板" onClick={() => setZoom(undefined)}><FocusIcon /></button>
        {actions}
      </div>
    </div>
  );
}
