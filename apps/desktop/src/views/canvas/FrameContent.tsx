import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@sololab/ui";
import { framePreview, previewDocument, type Frame, type Connection } from "./model";
import { prototypeScript } from "./prototype";

// Capture only a display copy, never persist or send it to the agent. Components
// that depend on a canvas, media, or a shadow tree stay live.
const capture = `<script>
addEventListener("load", () => {
  let timer;
  const changes = new MutationObserver(schedule);
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(freeze, 600);
  }
  addEventListener("resize", schedule);
  changes.observe(document.body, {childList:true, subtree:true, characterData:true});
  schedule();
  setTimeout(() => { changes.disconnect(); removeEventListener("resize", schedule); clearTimeout(timer); }, 5000);
  function freeze() {
    if (!document.body.innerText.trim() && !document.querySelector("img,svg,input")) return;
    if (document.querySelector("canvas,video,iframe,object,embed") ||
      Array.from(document.querySelectorAll("*")).some(node => node.shadowRoot)) return;
    const clone = document.documentElement.cloneNode(true);
    clone.querySelectorAll("script,meta,base,link,template").forEach(node => node.remove());
    clone.querySelectorAll("input").forEach(node => node.removeAttribute("value"));
    clone.querySelectorAll("textarea").forEach(node => node.textContent = "");
    const html = clone.outerHTML;
    if (html.length <= 524288) parent.postMessage({type:"sololab-snapshot",html}, "*");
  }
}, {once:true});
</script>`;

export function FrameContent({ frame, zoom, visible, play, many, themeCss, navigate, transition }: {
  frame: Frame; zoom: number; visible: boolean; play: boolean; many: boolean; themeCss: string;
  navigate: (link: Connection) => void; transition: Connection["transition"];
}) {
  const area = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [near, setNear] = useState(true);
  const [snapshot, setSnapshot] = useState<{ key: string; html: string }>();
  const small = many && zoom < 0.4 && !play;
  useEffect(() => {
    if (!many) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "320px" });
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, [many]);

  const documentProps = useMemo(() => {
    const navigation = frame.route || (play && frame.links?.length)
      ? prototypeScript(play ? frame : { ...frame, links: [] }) : "";
    return framePreview(frame, visible, play, themeCss, navigation + (small ? capture : ""));
  }, [frame.html, frame.react, frame.previewScripts, frame.route, frame.links, themeCss, visible, play, small]);
  // A navigation already in flight may finish after a source update. Remount
  // so a late message from the previous document cannot replace the new one.
  const documentKey = useMemo(() => crypto.randomUUID(), [documentProps.srcDoc, play]);
  const snapshotKey = documentKey + ":" + frame.width + "x" + frame.height;
  const frozen = small && snapshot?.key === snapshotKey ? snapshot.html : undefined;
  useEffect(() => {
    if (!visible || frozen || (!play && !small)) return;
    function receive(event: MessageEvent) {
      if (!iframe.current || event.source !== iframe.current.contentWindow || !event.data) return;
      const { type, index, html } = event.data;
      if (type === "sololab-prototype" && play && Number.isInteger(index) && frame.links?.[index]) navigate(frame.links[index]);
      if (type === "sololab-snapshot" && small && typeof html === "string" && html.length <= 524288 &&
        !/<(?:meta|iframe|script|embed|object|base|link)\b/i.test(html)) {
        setSnapshot({ key: snapshotKey, html: previewDocument(html, false) });
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frame.links, snapshotKey, navigate, play, visible, frozen, small]);

  return (
    <div ref={area} className="size-full">
      {visible && (play || !many || near) && (
        <iframe
          key={frozen ? "frozen" : documentKey}
          ref={iframe} referrerPolicy="no-referrer" title={frame.name}
          {...documentProps}
          sandbox={frozen ? "" : documentProps.sandbox}
          srcDoc={frozen ?? documentProps.srcDoc}
          data-snapshot={!!frozen || undefined}
          className={cn("block origin-top-left border-0", !play && "pointer-events-none", play && "canvas-enter-" + transition)}
          style={{ width: frame.width, height: frame.height, transform: `scale(${zoom})` }}
        />
      )}
    </div>
  );
}
