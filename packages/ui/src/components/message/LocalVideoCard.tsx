import { useEffect, useRef, useState } from "react";
import { Play, VideoOff } from "lucide-react";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../ui/dialog";
import { useLocalMedia } from "./MessageImage";

export function LocalVideoCard({ path, loadVideo }: {
  path: string;
  loadVideo: (path: string) => Promise<Blob>;
}) {
  const card = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = path.split("/").pop() || "视频";
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    if (card.current) observer.observe(card.current);
    return () => observer.disconnect();
  }, []);
  const result = useLocalMedia(visible ? path : undefined, loadVideo);
  const src = result?.url;
  const error = failed || (result && !src);

  return (
    <span ref={card} className="inline-flex w-80 max-w-full flex-col align-top">
      {error ? (
        <span className="flex items-center gap-2 rounded-card border border-line-subtle p-3 text-caption text-content-secondary" title={path}>
          <VideoOff className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{name}</span>
          <span className="max-w-full whitespace-normal">{result?.error || "无法播放视频"}</span>
        </span>
      ) : (
        <Button type="button" size="preview" variant="outline" disabled={!src}
          aria-label={`放大播放 ${name}`} title={path} onClick={() => setOpen(true)}>
          <span className="relative grid min-h-24 w-full place-items-center bg-surface-panel">
            {src && (
              <video muted playsInline preload="auto" src={src + "#t=0.1"}
                aria-hidden="true" className="max-h-60 w-full object-contain"
                onError={() => setFailed(true)} />
            )}
            <span className="absolute grid size-10 place-items-center rounded-pill bg-overlay-strong text-on-overlay">
              <Play className="size-5 fill-current" aria-hidden="true" />
            </span>
          </span>
          <span className="block truncate border-t border-line-subtle bg-surface-raised px-3 py-2 text-left text-caption text-content-primary">
            {name}
          </span>
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="preview" aria-describedby={undefined}>
          <div className="mx-auto flex h-full w-full flex-col gap-3 p-6">
            <div className="mx-auto max-w-3/4 rounded-control bg-surface-raised px-3 py-1">
              <DialogTitle compact>{name}</DialogTitle>
            </div>
            {open && src && (
              <video src={src} controls autoPlay playsInline aria-label={name}
                className="min-h-0 w-full flex-1 object-contain"
                onError={() => { setOpen(false); setFailed(true); }} />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </span>
  );
}
