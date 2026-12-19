import { useRef } from "react";
import { Play } from "lucide-react";
import { Button } from "@sololab/ui";
import { design, jobs, useReadout } from "./readouts";

function MotionTile({ name }: { name: string }) {
  const towardEnd = useRef(true);
  const [marker, timing] = useReadout((element) => {
    const style = getComputedStyle(element);
    const read = (key: string) => style.getPropertyValue("--" + key).trim();
    return { duration: read("transition-duration-" + name), easing: read("ease-" + name) };
  });
  function play() {
    const el = marker.current;
    const track = el?.parentElement;
    if (!el || !track || !timing) return;
    const from = el.getBoundingClientRect().left - track.getBoundingClientRect().left;
    const to = towardEnd.current ? "calc(100cqw - 100%)" : "0%";
    towardEnd.current = !towardEnd.current;
    el.getAnimations().forEach((animation) => animation.cancel());
    // Explicit playback works even when automatic motion is reduced.
    el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to})` }], {
      duration: parseFloat(timing.duration), easing: timing.easing, fill: "forwards",
    });
  }
  return (
    <div className="min-w-0 space-y-3 border-r border-b border-line-subtle p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-caption">{name} · {timing?.duration}</span>
        <Button size="icon-sm" variant="ghost" aria-label={`播放 ${name}`} onClick={play}><Play /></Button>
      </div>
      <div className="@container h-2 rounded-pill bg-surface-muted">
        <div ref={marker} className="size-2 rounded-pill bg-highlight" />
      </div>
      <div className="text-caption text-content-secondary">{jobs[name]}</div>
      <div className="font-mono text-meta text-content-secondary">{timing?.easing}</div>
    </div>
  );
}

export function Motion() {
  return (
    <div className="grid border-t border-l border-line-subtle sm:grid-cols-2 xl:grid-cols-3">
      {Object.keys(design.motion).map((name) => <MotionTile key={name} name={name} />)}
    </div>
  );
}
