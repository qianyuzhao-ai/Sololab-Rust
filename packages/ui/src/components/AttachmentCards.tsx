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
import { Button } from "../ui/button";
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
      <DialogContent showCloseButton={false} size="preview">
        <div className="flex h-10 items-center justify-between gap-3 border-b border-line-subtle bg-surface-raised px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <ImageIcon
              className="size-3.5 shrink-0 text-content-secondary"
              aria-hidden="true"
            />
            <DialogTitle compact>
              {filename}
            </DialogTitle>
            {meta && (
              <span className="shrink-0 font-mono text-meta text-content-tertiary tabular-nums">
                {meta}
              </span>
            )}
          </div>
          <DialogDescription visuallyHidden>
            放大查看图片附件 {filename}
          </DialogDescription>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label="缩小"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => adjustZoom(-ZOOM_STEP)}
            >
              <Minus className="size-3" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="xs"
              type="button"
              aria-label="重置缩放为 100%"
              onClick={() => setZoom(1)}
              className="min-w-11"
            >
              {zoomPercent}%
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label="放大"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => adjustZoom(ZOOM_STEP)}
            >
              <Plus className="size-3" aria-hidden="true" />
            </Button>
            {item?.src && (
              <Button asChild size="icon-xs" variant="secondary" className="ml-1">
                <a href={item.src} download={filename} aria-label={`下载 ${filename}`} title="下载图片">
                  <Download aria-hidden="true" />
                </a>
              </Button>
            )}
            <DialogClose asChild>
              <Button aria-label="关闭预览" variant="secondary" size="icon-xs">
                <X aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
        </div>

        <div
          className="sl-attachment-preview flex min-h-60 items-center justify-center overflow-auto bg-surface-panel p-4"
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
                "block rounded-card border border-line-subtle object-contain select-none",
                zoom === 1
                  ? "cursor-zoom-in"
                  : "cursor-zoom-out",
              )}
            />
          )}
        </div>

        <div className="flex h-7 items-center justify-center border-t border-line-subtle bg-surface-raised px-3 text-meta text-content-tertiary">
          点击遮罩或按 Esc 关闭预览 · 双击或顶部按钮缩放
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface ImageAttachmentTileProps {
  src: string;
  name: string;
  title?: string;
  onPreview?: () => void;
  onRemove?: () => void;
  onError?: () => void;
  className?: string;
}

export function ImageAttachmentTile({
  src,
  name,
  title,
  onPreview,
  onRemove,
  onError,
  className,
}: ImageAttachmentTileProps) {
  return (
    <div className={cn("group/img relative size-14 shrink-0", className)}>
      <Button
        size="preview"
        variant="outline"
        type="button"
        title={title ?? name}
        aria-label={`放大预览 ${name}`}
        onClick={onPreview}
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
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-overlay opacity-0 transition-opacity duration-toggle group-hover/img:opacity-100 group-focus-within/img:opacity-100"
        >
          <span className="grid size-6 place-items-center rounded-pill bg-overlay-strong text-on-overlay ring-1 ring-inset ring-on-overlay/25">
            <ZoomIn className="size-3.25" strokeWidth={2} />
          </span>
        </span>
      </Button>
      {onRemove && (
        <span className="absolute -top-1 -right-1 z-10 flex">
          <Button
            size="dismiss"
            variant="default"
            type="button"
            aria-label={`移除 ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <X className="size-2.5" strokeWidth={2.5} aria-hidden="true" />
          </Button>
        </span>
      )}
    </div>
  );
}

export interface FileAttachmentCardProps {
  name: string;
  title?: string;
  sizeBytes?: number;
  onRemove?: () => void;
  className?: string;
}

export function FileAttachmentCard({
  name,
  title,
  sizeBytes,
  onRemove,
  className,
}: FileAttachmentCardProps) {
  const Icon = isCodeFilename(name) ? FileCode2 : FileText;
  const meta = formatFileAttachmentMeta(name, sizeBytes);

  return (
    <div
      title={title ?? name}
      className={cn(
        "group/file relative flex h-14 max-w-55 shrink-0 items-center gap-2.5 rounded-card border border-line bg-surface-raised pr-3.5 pl-2.5",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-nav-row shrink-0 place-items-center rounded-control bg-surface-muted text-content-secondary"
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="flex min-w-0 flex-col justify-center gap-0.5 text-left">
        <span className="truncate text-caption leading-4 font-semibold text-content-primary">
          {name}
        </span>
        <span className="truncate font-mono text-meta leading-3.5 text-content-tertiary tabular-nums">
          {meta}
        </span>
      </div>
      {onRemove && (
        <span className="absolute -top-1 -right-1 z-10 flex">
          <Button
            size="dismiss"
            variant="default"
            type="button"
            aria-label={`移除 ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <X className="size-2.5" strokeWidth={2.5} aria-hidden="true" />
          </Button>
        </span>
      )}
    </div>
  );
}
