import { useRef, useState, type CSSProperties } from "react";
import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";

type Point = { id: string; label: string; value: number };

export type SparklineProps = Omit<UiProps<"div">, "children" | "defaultValue"> & {
  "aria-label": string;
  points: readonly Point[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (id: string | null) => void;
};

// One native range covers the plot, including the gaps between narrow bars.
export function Sparkline({
  "aria-label": label,
  points,
  value,
  defaultValue = null,
  onValueChange,
  className,
  ...props
}: SparklineProps) {
  const [draft, setDraft] = useState(defaultValue);
  const [hovered, setHovered] = useState<number | null>(null);
  const changed = useRef(false);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const selected = value === undefined ? draft : value;
  const active = points.findIndex((point) => point.id === selected);
  if (!points.length) return null;
  const last = points.length - 1;
  const current = active >= 0 ? active : last;
  const peak = Math.max(1, ...points.map((point) => point.value));

  function select(id: string | null) {
    if (value === undefined) setDraft(id);
    onValueChange?.(id);
  }

  return (
    <div
      data-slot="sparkline"
      dir="ltr"
      className={cn(
        "relative flex h-11 w-full items-end gap-0.5 rounded-mark has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
        className,
      )}
      {...props}
    >
      {points.map((point, index) => (
        <span
          key={point.id}
          aria-hidden="true"
          className={cn(
            "min-w-0 flex-1 rounded-t-mark transition-colors duration-toggle",
            index === active ? "bg-highlight" : index === hovered ? "bg-highlight/80"
              : point.value > 0 ? "bg-highlight/55" : "bg-line-subtle",
          )}
          style={{ height: point.value > 0 ? `${Math.max(8, point.value / peak * 100)}%` : 2 }}
        />
      ))}
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={current}
        aria-label={label}
        aria-valuetext={points[current].label}
        title={points[hovered ?? current]?.label}
        className="absolute inset-0 size-full cursor-crosshair appearance-none opacity-0 [&::-webkit-slider-thumb]:w-(--spark-step) [&::-webkit-slider-thumb]:appearance-none"
        style={{ "--spark-step": `${100 / points.length}%` } as CSSProperties}
        onPointerEnter={(event) => {
          const { left, width } = event.currentTarget.getBoundingClientRect();
          rectRef.current = { left, width };
        }}
        onPointerMove={(event) => {
          const rect = rectRef.current ?? event.currentTarget.getBoundingClientRect();
          rectRef.current = rect;
          if (rect.width <= 0) return;
          const index = Math.floor((event.clientX - rect.left) * points.length / rect.width);
          setHovered(Math.max(0, Math.min(last, index)));
        }}
        onPointerLeave={() => {
          rectRef.current = null;
          setHovered(null);
        }}
        onPointerDown={() => { changed.current = false; }}
        onChange={(event) => {
          changed.current = true;
          select(points[event.currentTarget.valueAsNumber].id);
        }}
        onClick={() => {
          // Native ranges do not fire change on a second click at the same value.
          if (!changed.current) select(active < 0 ? points[current].id : null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && active >= 0) {
            event.preventDefault();
            event.stopPropagation();
            select(null);
          }
        }}
      />
    </div>
  );
}
