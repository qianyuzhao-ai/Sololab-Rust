import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@sololab/ui";
import { framePreview, previewDocument, type Frame, type Connection } from "./model";
import { prototypeScript } from "./prototype";
import stillPreview from "./stillPreview.js?raw";

const capture = `<script>${stillPreview}</script>`;
// Let page controls and shortcuts handle Space first. Only forward an
// unclaimed background press, never keyboard input from a form control.
const playbackKeys = `<script>
addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.defaultPrevented) parent.postMessage({type:"sololab-exit"}, "*");
});
addEventListener("DOMContentLoaded", () => {
  let held = false;
  function release() {
    if (held) parent.postMessage({type:"sololab-hand", held:false}, "*");
    held = false;
  }
  addEventListener("keydown", event => {
    if (event.code !== "Space" || event.defaultPrevented || event.repeat || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.target !== document.body ||
      document.body.isContentEditable) return;
    event.preventDefault();
    held = true;
    parent.postMessage({type:"sololab-hand", held:true}, "*");
  });
  addEventListener("keyup", event => { if (event.code === "Space") release(); });
  addEventListener("blur", release);
});
</script>`;

// Observe against the clipping canvas, not the browser window. One observer
// serves the entire board and keeps a small preload area on every side.
export function frameObserver(viewport: { current: HTMLElement | null }) {
  const listeners = new Map<Element, (near: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (element: HTMLElement, notify: (near: boolean) => void) => {
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root: viewport.current, rootMargin: "200px" });
    listeners.set(element, notify);
    observer.observe(element);
    return () => {
      listeners.delete(element);
      observer?.unobserve(element);
      if (!listeners.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}

export const FrameContent = memo(function FrameContent({ frame, observe, visible, play, themeCss, navigate, transition, onExit, onHand }: {
  frame: Frame; observe?: ReturnType<typeof frameObserver>; visible: boolean; play: boolean; themeCss: string;
  onExit?: () => void;
  onHand: (held: boolean) => void;
  navigate?: (link: Connection) => void; transition: Connection["transition"];
}) {
  const area = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [near, setNear] = useState(false);
  const mounted = visible && (play || !observe || near);
  const [snapshot, setSnapshot] = useState<{ key: string; html: string }>();
  const snapshotKey = useMemo(() => crypto.randomUUID(),
    [frame.html, frame.previewScripts, frame.route, frame.width, frame.height, themeCss]);
  useEffect(() => {
    if (visible && observe) return observe(area.current!, setNear);
    setNear(false);
  }, [observe, visible]);

  const frozen = !play && snapshot?.key === snapshotKey ? snapshot.html : undefined;
  const needsDocument = mounted && !frozen;
  const documentProps = useMemo(() => {
    if (!needsDocument) return null;
    const navigation = frame.route || (play && frame.links?.length)
      ? prototypeScript(play ? frame : { ...frame, links: [] }) : "";
    return framePreview(frame, visible, play, themeCss, (play ? playbackKeys : capture) + navigation);
  }, [frame.html, frame.previewScripts, frame.route, frame.links, themeCss, visible, play, needsDocument]);
  // A navigation already in flight may finish after a source update. Remount
  // so a late message from the previous document cannot replace the new one.
  const documentKey = useMemo(() => crypto.randomUUID(), [documentProps?.srcDoc, play]);
  useLayoutEffect(() => {
    if (!documentProps?.sandbox) return;
    function receive(event: MessageEvent) {
      if (!iframe.current || event.source !== iframe.current.contentWindow || !event.data) return;
      const { type, index, html } = event.data;
      if (type === "sololab-hand" && play && typeof event.data.held === "boolean" &&
        (document.activeElement === iframe.current || !event.data.held)) onHand(event.data.held);
      if (type === "sololab-exit" && play) onExit?.();
      if (type === "sololab-prototype" && play && Number.isInteger(index) && frame.links?.[index]) navigate?.(frame.links[index]);
      if (type === "sololab-snapshot" && !play && typeof html === "string" && html.length <= 524288 &&
        !/<(?:meta|iframe|script|embed|object|base|link)\b/i.test(html)) {
        setSnapshot({ key: snapshotKey, html: previewDocument(html, false) });
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frame.links, snapshotKey, navigate, onExit, onHand, play, documentProps?.sandbox]);

  return (
    <div ref={area} className="size-full">
      {mounted && (
        <iframe
          key={frozen ? "frozen" : documentKey}
          ref={iframe} referrerPolicy="no-referrer" title={frame.name}
          sandbox={documentProps?.sandbox ?? ""}
          srcDoc={frozen ?? documentProps?.srcDoc}
          inert={!play} tabIndex={play ? 0 : -1}
          data-snapshot={!!frozen || undefined}
          className={cn("block origin-top-left border-0", !play && "pointer-events-none", play && "canvas-enter-" + transition)}
          style={{ width: frame.width, height: frame.height }}
        />
      )}
    </div>
  );
});
