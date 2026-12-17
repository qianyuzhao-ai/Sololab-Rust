import { useEffect, useState } from "react";
import {
  Download,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Minus,
  Plus,
  X,
  ZoomIn,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { cn } from "../lib/utils";
import {
  formatFileAttachmentMeta,
  formatImageLightboxMeta,
  isCodeFilename,
} from "./attachmentMeta";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

export interface ImageLightboxItem {
  src: string;
  name: string;
  sizeBytes?: number;
}

export interface ImageLightboxProps {
  item: ImageLightboxItem | null;
  onClose: () => void;
}

export function ImageLightbox({ item, onClose }: ImageLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    setZoom(1);
    setDimensions(null);
  }, [item?.src]);

  const zoomPercent = Math.round(zoom * 100);
  const meta = formatImageLightboxMeta(dimensions, item?.sizeBytes);
  const filename = item?.name || "图片预览";

  function adjustZoom(delta: number) {
    setZoom((prev) =>
      Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((prev + delta) * 100) / 100)),
    );
  }

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="w-fit max-w-[min(92vw,960px)] min-w-[min(92vw,420px)] gap-0 overflow-hidden rounded-oreo-card-md border border-oreo-border-subtle bg-oreo-surface p-0 shadow-oreo-overlay"
      >
        <div className="flex h-10 items-center justify-between gap-3 border-b border-oreo-border-subtle bg-oreo-surface px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <ImageIcon
              className="size-3.5 shrink-0 text-oreo-secondary"
              aria-hidden="true"
            />
            <DialogTitle className="truncate text-xs leading-4 font-medium text-foreground">
              {filename}
            </DialogTitle>
            {meta && (
              <span className="shrink-0 font-mono text-[11px] text-oreo-tertiary tabular-nums">
                {meta}
              </span>
            )}
          </div>
          <DialogDescription className="sr-only">
            放大查看图片附件 {filename}
          </DialogDescription>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="缩小"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => adjustZoom(-ZOOM_STEP)}
              className="grid size-6 cursor-pointer place-items-center rounded-full text-oreo-secondary transition-colors hover:bg-oreo-subtle hover:text-foreground disabled:cursor-default disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              <Minus className="size-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="重置缩放为 100%"
              onClick={() => setZoom(1)}
              className="inline-flex h-6 min-w-11 cursor-pointer items-center justify-center rounded-oreo-tiny bg-oreo-subtle px-1.5 font-mono text-[11px] text-oreo-secondary tabular-nums transition-colors hover:bg-oreo-press hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              aria-label="放大"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => adjustZoom(ZOOM_STEP)}
              className="grid size-6 cursor-pointer place-items-center rounded-full text-oreo-secondary transition-colors hover:bg-oreo-subtle hover:text-foreground disabled:cursor-default disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              <Plus className="size-3" aria-hidden="true" />
            </button>
            {item?.src && (
              <a
                href={item.src}
                download={filename}
                aria-label={`下载 ${filename}`}
                title="下载图片"
                className="ml-1 grid size-6 place-items-center rounded-full bg-oreo-subtle text-oreo-secondary transition-colors hover:bg-oreo-press hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                <Download className="size-3" aria-hidden="true" />
              </a>
            )}
            <DialogClose
              aria-label="关闭预览"
              className="grid size-6 cursor-pointer place-items-center rounded-full bg-oreo-subtle text-foreground transition-colors hover:bg-oreo-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              <X className="size-3" aria-hidden="true" />
            </DialogClose>
          </div>
        </div>

        <div
          className="flex max-h-[75vh] min-h-[240px] items-center justify-center overflow-auto bg-oreo-elevated p-4"
          onWheel={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            adjustZoom(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
          }}
        >
          {item?.src && (
            <img
              src={item.src}
              alt={filename}
              onDoubleClick={() => setZoom((prev) => (prev === 1 ? 2 : 1))}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setDimensions({
                    width: img.naturalWidth,
                    height: img.naturalHeight,
                  });
                }
              }}
              style={
                zoom === 1
                  ? undefined
                  : {
                      width: dimensions
                        ? `${Math.round(dimensions.width * zoom)}px`
                        : `${zoomPercent}%`,
                      maxWidth: "none",
                      maxHeight: "none",
                    }
              }
              className={cn(
                "block rounded-lg border border-oreo-border-subtle object-contain select-none",
                zoom === 1
                  ? "max-h-[70vh] max-w-[84vw] cursor-zoom-in"
                  : "cursor-zoom-out",
              )}
            />
          )}
        </div>

        <div className="flex h-7 items-center justify-center border-t border-oreo-border-subtle bg-oreo-surface px-3 text-[11px] text-oreo-tertiary">
          点击遮罩或按 Esc 关闭预览 · 双击或顶部按钮缩放
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface ImageAttachmentTileProps {
  src: string;
  name: string;
  onPreview?: () => void;
  onRemove?: () => void;
  onError?: () => void;
  className?: string;
}

export function ImageAttachmentTile({
  src,
  name,
  onPreview,
  onRemove,
  onError,
  className,
}: ImageAttachmentTileProps) {
  return (
    <div className={cn("group/img relative size-14 shrink-0", className)}>
      <button
        type="button"
        title={name}
        aria-label={`放大预览 ${name}`}
        onClick={onPreview}
        className="relative block size-full cursor-zoom-in overflow-hidden rounded-oreo-card-sm border border-oreo-border bg-oreo-surface transition-[border-color,transform] duration-150 hover:border-oreo-border-focus focus-visible:border-oreo-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 active:scale-[0.98]"
      >
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={onError}
          className="size-full object-cover"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity duration-150 group-hover/img:opacity-100 group-focus-within/img:opacity-100"
        >
          <span className="grid size-6 place-items-center rounded-full bg-black/60 text-white ring-1 ring-inset ring-white/25">
            <ZoomIn className="size-[13px]" strokeWidth={2} />
          </span>
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label={`移除 ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute -top-[5px] -right-[5px] z-10 grid size-[18px] cursor-pointer place-items-center rounded-full bg-oreo-inverse text-oreo-on-inverse opacity-90 ring-[1.5px] ring-oreo-base transition-[opacity,transform] duration-150 hover:opacity-100 active:scale-90 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-2.5" strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export interface FileAttachmentCardProps {
  name: string;
  sizeBytes?: number;
  onRemove?: () => void;
  className?: string;
}

export function FileAttachmentCard({
  name,
  sizeBytes,
  onRemove,
  className,
}: FileAttachmentCardProps) {
  const Icon = isCodeFilename(name) ? FileCode2 : FileText;
  const meta = formatFileAttachmentMeta(name, sizeBytes);

  return (
    <div
      title={name}
      className={cn(
        "group/file relative flex h-14 max-w-[220px] shrink-0 items-center gap-2.5 rounded-oreo-card-sm border border-oreo-border bg-oreo-surface pr-3.5 pl-2.5",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-[34px] shrink-0 place-items-center rounded-oreo-control bg-oreo-subtle text-oreo-secondary"
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="flex min-w-0 flex-col justify-center gap-0.5 text-left">
        <span className="truncate text-xs leading-4 font-semibold text-foreground">
          {name}
        </span>
        <span className="truncate font-mono text-[10.5px] leading-[14px] text-oreo-tertiary tabular-nums">
          {meta}
        </span>
      </div>
      {onRemove && (
        <button
          type="button"
          aria-label={`移除 ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute -top-[5px] -right-[5px] z-10 grid size-[18px] cursor-pointer place-items-center rounded-full bg-oreo-inverse text-oreo-on-inverse opacity-90 ring-[1.5px] ring-oreo-base transition-[opacity,transform] duration-150 hover:opacity-100 active:scale-90 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-2.5" strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
