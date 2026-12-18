import { useEffect, useRef, useState, type PointerEvent } from "react";
import { GripHorizontalIcon } from "lucide-react";
import { box, type Box, type Pick } from "./designChannel";
import { canMove, changeStyles, styleDeclarations, type DropSide, type Layer } from "./designSource";
import { dragOffsets, snapAxis } from "./layout";

interface Target {
  rect: Box;
  edge?: "left" | "right" | "top" | "bottom";
  side: DropSide;
}

function indicator({ rect, side, edge }: Target, scale: number) {
  const area = { left: rect.x * scale, top: rect.y * scale, width: rect.width * scale, height: rect.height * scale };
  if (side === "inside") return { ...area, outline: "2px solid #2563eb", backgroundColor: "#2563eb20" };
  if (edge === "right") area.left += area.width;
  if (edge === "bottom") area.top += area.height;
  if (edge === "right" || edge === "left") area.width = 2;
  else area.height = 2;
  return { ...area, backgroundColor: "#2563eb" };
}

export function MoveHandle({ layer, layers, pick, port, scale, onMove, onStyle }: {
  layer: Layer;
  layers: Layer[];
  pick: Pick;
  port: MessagePort;
  scale: number;
  onMove: (source: Layer, target: Layer, side: DropSide) => void;
  onStyle: (style: string | null, preview: boolean) => void;
}) {
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<Target>();
  const drag = useRef<{ x: number; y: number; id: number; pick: Pick } | null>(null);
  const pending = useRef<{ request: string; final: boolean } | null>(null);
  const positioned = ["absolute", "fixed"].includes(pick.computed.position);
  useEffect(() => {
    function receive({ data }: MessageEvent) {
      if (!pending.current || data?.type !== "target" || data.request !== pending.current.request) return;
      const { final } = pending.current;
      pending.current = null;
      const drop = data.target;
      if (!box(drop?.rect, layers.length) || !["inside", "before", "after"].includes(drop.side) ||
        (drop.side !== "inside" && !["top", "bottom", "left", "right"].includes(drop.edge))) {
        setTarget(undefined);
        return;
      }
      if (final) {
        setTarget(undefined);
        onMove(layer, layers[drop.rect.id], drop.side);
      } else setTarget(drop);
    }
    port.addEventListener("message", receive);
    return () => port.removeEventListener("message", receive);
  }, [port, layer, layers, onMove]);

  function cancel() {
    if (drag.current && positioned) onStyle(layer.style, true);
    drag.current = null;
    setMoving(false);
    pending.current = null;
    setTarget(undefined);
  }

  function move(event: PointerEvent<HTMLButtonElement>, final = false) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = Math.round((event.clientX - start.x) / scale);
    const dy = Math.round((event.clientY - start.y) / scale);
    if (final) { drag.current = null; setMoving(false); }
    if (positioned) {
      const { fields } = styleDeclarations(layer.style);
      const inline = Object.fromEntries(Array.from(fields, ([name, node]) => [name, node.value]));
      const points = event.altKey ? undefined : start.pick.guides;
      const x = snapAxis(start.pick.x, start.pick.width, dx, points?.xs ?? [], scale);
      const y = snapAxis(start.pick.y, start.pick.height, dy, points?.ys ?? [], scale);
      setGuides({ x: x.line, y: y.line });
      const delta = dragOffsets(start.pick, inline, x.delta, y.delta);
      const style = x.delta || y.delta ? changeStyles(layer, delta) : layer.style;
      onStyle(style, !final || style === layer.style);
      return;
    }
    if (Math.abs(dx) + Math.abs(dy) < 4) {
      pending.current = null;
      setTarget(undefined);
      return;
    }
    const rect = event.currentTarget.parentElement!.getBoundingClientRect();
    const request = crypto.randomUUID();
    pending.current = { request, final };
    port.postMessage({ type: "hit", source: layer.id, request,
      x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale });
  }

  if (!canMove(layer) || !pick.width || !pick.height) return null;
  if (positioned) {
    try { styleDeclarations(layer.style); } catch { return null; }
  }
  const label = positioned ? "拖动调整位置" : "拖动调整层级";
  return (
    <>
      {moving && (
        <div className="absolute inset-0 cursor-grabbing">
          {guides.x !== undefined && <div className="absolute inset-y-0 border-l border-pink-500" style={{ left: guides.x * scale }} />}
          {guides.y !== undefined && <div className="absolute inset-x-0 border-t border-pink-500" style={{ top: guides.y * scale }} />}
        </div>
      )}
      {target && <div className="pointer-events-none absolute" style={indicator(target, scale)} />}
      <button
        type="button" title={label} aria-label={label}
        className="absolute flex h-5 w-7 touch-none cursor-grab items-center justify-center rounded bg-blue-600 text-white shadow-sm active:cursor-grabbing"
        style={{ top: Math.max(0, pick.y * scale - 21), left: Math.max(0, (pick.x + pick.width / 2) * scale - 14) }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          setGuides({});
          setMoving(true);
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, pick };
        }}
        onPointerMove={(event) => move(event)}
        onPointerUp={(event) => move(event, true)}
        onPointerCancel={cancel}
        onLostPointerCapture={() => { if (drag.current) cancel(); }}
        onKeyDown={(event) => { if (event.key === "Escape") cancel(); }}
      ><GripHorizontalIcon size={16} /></button>
    </>
  );
}
