import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Download,
  FileCode2,
  FileText,
  Image as ImageIcon,
  ImageOff,
  Maximize2,
  Minimize2,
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
import {
  clamp,
  clampPan,
  computeFitScale,
  computeMinScale,
  computePanBounds,
  doubleClickZoomTarget,
  LIGHTBOX_MAX_ZOOM,
  stepLightboxZoom,
  zoomAroundPoint,
  type Point2D,
  type Size2D,
} from "./lightboxMath";

const FIT_EPSILON = 0.015;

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
  const [renderedItem, setRenderedItem] = useState<ImageLightboxItem | null>(item);
  const [dimensions, setDimensions] = useState<Size2D | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<Size2D>({ width: 0, height: 0 });
  const [customScale, setCustomScale] = useState<number | null>(null);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPan: Point2D;
  } | null>(null);
  const didDragRef = useRef(false);

  if (item && item !== renderedItem) {
    setRenderedItem(item);
  }

  const activeItem = item ?? renderedItem;
  const open = Boolean(item);

  useEffect(() => {
    setDimensions(null);
    setLoadError(false);
    setCustomScale(null);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragRef.current = null;
    didDragRef.current = false;
  }, [activeItem?.src]);

  useEffect(() => {
    const img = imgRef.current;
    if (!img || !activeItem?.src || !img.complete) return;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    }
  }, [activeItem?.src, open]);

  useEffect(() => {
    if (!stageEl) return;
    const measure = () => {
      setStageSize({
        width: stageEl.clientWidth,
        height: stageEl.clientHeight,
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(stageEl);
    return () => observer.disconnect();
  }, [stageEl]);

  const fitScale = computeFitScale(dimensions, stageSize);
  const minScale = computeMinScale(fitScale);
  const effectiveScale = customScale ?? fitScale;
  const isFit = customScale === null || Math.abs(effectiveScale - fitScale) < FIT_EPSILON;
  const panBounds = computePanBounds(dimensions, effectiveScale, stageSize);
  const canPan = panBounds.x > 0.5 || panBounds.y > 0.5;
  const clampedPan = canPan ? clampPan(pan, dimensions, effectiveScale, stageSize) : { x: 0, y: 0 };

  const stateRef = useRef({
    dimensions,
    stageSize,
    fitScale,
    minScale,
    effectiveScale,
    pan: clampedPan,
    canPan,
    loadError,
  });
  stateRef.current = {
    dimensions,
    stageSize,
    fitScale,
    minScale,
    effectiveScale,
    pan: clampedPan,
    canPan,
    loadError,
  };

  const resetToFit = useCallback(() => {
    setCustomScale(null);
    setPan({ x: 0, y: 0 });
  }, []);

  const applyScale = useCallback(
    (nextScale: number, anchor?: Point2D) => {
      const current = stateRef.current;
      const clamped = clamp(nextScale, current.minScale, LIGHTBOX_MAX_ZOOM);
      if (Math.abs(clamped - current.fitScale) < FIT_EPSILON) {
        setCustomScale(null);
        setPan({ x: 0, y: 0 });
        return;
      }
      setCustomScale(clamped);
      setPan(
        anchor
          ? zoomAroundPoint(
              current.pan,
              current.effectiveScale,
              clamped,
              anchor,
              current.dimensions,
              current.stageSize,
            )
          : clampPan(current.pan, current.dimensions, clamped, current.stageSize),
      );
    },
    [],
  );

  const stepZoom = useCallback(
    (direction: 1 | -1) => {
      const current = stateRef.current;
      if (current.loadError) return;
      const next = stepLightboxZoom(current.effectiveScale, direction, current.fitScale);
      applyScale(next);
    },
    [applyScale],
  );

  const toggleFitOrActual = useCallback(() => {
    const current = stateRef.current;
    if (current.loadError) return;
    if (!isFit || Math.abs(current.pan.x) > 0.5 || Math.abs(current.pan.y) > 0.5) {
      resetToFit();
      return;
    }
    if (current.fitScale < 1 - FIT_EPSILON) {
      setCustomScale(1);
      setPan({ x: 0, y: 0 });
    }
  }, [isFit, resetToFit]);

  useEffect(() => {
    if (!stageEl) return;
    const handleWheel = (e: WheelEvent) => {
      const current = stateRef.current;
      if (current.loadError) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = stageEl.getBoundingClientRect();
        const pointerOffset: Point2D = {
          x: e.clientX - (rect.left + rect.width / 2),
          y: e.clientY - (rect.top + rect.height / 2),
        };
        const factor = Math.exp(-e.deltaY * 0.008);
        applyScale(current.effectiveScale * factor, pointerOffset);
        return;
      }
      if (current.canPan) {
        e.preventDefault();
        setPan((prev) =>
          clampPan(
            { x: prev.x - e.deltaX, y: prev.y - e.deltaY },
            current.dimensions,
            current.effectiveScale,
            current.stageSize,
          ),
        );
      }
    };
    stageEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => stageEl.removeEventListener("wheel", handleWheel);
  }, [stageEl, applyScale]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey) return;
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stepZoom(1);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        stepZoom(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        resetToFit();
      } else if (e.key === "1") {
        e.preventDefault();
        applyScale(1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, stepZoom, resetToFit, applyScale]);

  function handleBackdropClick(e: ReactMouseEvent<HTMLElement>) {
    if (e.target !== e.currentTarget) return;
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    onClose();
  }

  function handleImageDoubleClick(e: ReactMouseEvent<HTMLImageElement>) {
    if (loadError) return;
    e.stopPropagation();
    if (!isFit) {
      resetToFit();
      return;
    }
    const targetScale = doubleClickZoomTarget(fitScale);
    if (stageEl) {
      const rect = stageEl.getBoundingClientRect();
      const pointerOffset: Point2D = {
        x: e.clientX - (rect.left + rect.width / 2),
        y: e.clientY - (rect.top + rect.height / 2),
      };
      applyScale(targetScale, pointerOffset);
    } else {
      applyScale(targetScale);
    }
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLImageElement>) {
    if (e.button !== 0 || !canPan) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originPan: clampedPan,
    };
    didDragRef.current = false;
    setIsDragging(true);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLImageElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      didDragRef.current = true;
    }
    setPan(
      clampPan(
        { x: drag.originPan.x + dx, y: drag.originPan.y + dy },
        dimensions,
        effectiveScale,
        stageSize,
      ),
    );
  }

  function handlePointerEnd(e: ReactPointerEvent<HTMLImageElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  }

  const zoomPercent = Math.round(effectiveScale * 100);
  const meta = formatImageLightboxMeta(dimensions, activeItem?.sizeBytes);
  const filename = activeItem?.name || "图片预览";
  const hasMeasured = Boolean(dimensions && stageSize.width > 0 && stageSize.height > 0);
  const renderedWidth = hasMeasured && dimensions ? Math.max(1, Math.round(dimensions.width * effectiveScale)) : undefined;
  const renderedHeight = hasMeasured && dimensions ? Math.max(1, Math.round(dimensions.height * effectiveScale)) : undefined;
  const canSwitchToActual = isFit && fitScale < 1 - FIT_EPSILON;
  const canResetView = !isFit || Math.abs(clampedPan.x) > 0.5 || Math.abs(clampedPan.y) > 0.5;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent showCloseButton={false} size="preview">
        <DialogDescription visuallyHidden>
          放大查看图片附件 {filename}
        </DialogDescription>

        <div
          data-slot="lightbox-header"
          onClick={handleBackdropClick}
          className="z-10 flex shrink-0 items-center justify-between gap-3 px-4 pt-3.5 pb-1.5 sm:px-5 sm:pt-4"
        >
          <div className="flex h-control-lg min-w-0 max-w-full items-center gap-2 rounded-card border border-line-subtle bg-surface-raised/95 px-3 shadow-floating backdrop-blur-md">
            <ImageIcon
              className="size-3.5 shrink-0 text-content-secondary"
              aria-hidden="true"
            />
            <DialogTitle compact>
              {filename}
            </DialogTitle>
            {meta && (
              <>
                <span aria-hidden="true" className="h-3 w-px shrink-0 bg-line-subtle" />
                <span className="shrink-0 font-mono text-meta text-content-tertiary tabular-nums">
                  {meta}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-0.5 rounded-card border border-line-subtle bg-surface-raised/95 p-1 shadow-floating backdrop-blur-md">
            {activeItem?.src && !loadError && (
              <>
                <Button asChild size="icon-sm" variant="ghost">
                  <a
                    href={activeItem.src}
                    download={filename}
                    aria-label={`下载 ${filename}`}
                    title="下载图片"
                  >
                    <Download aria-hidden="true" />
                  </a>
                </Button>
                <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-line-subtle" />
              </>
            )}
            <DialogClose asChild>
              <Button
                aria-label="关闭预览"
                title="关闭预览 (Esc)"
                variant="ghost"
                size="icon-sm"
              >
                <X aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
        </div>

        <div
          onClick={handleBackdropClick}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 select-none sm:p-6"
        >
          <div
            ref={setStageEl}
            data-slot="lightbox-stage"
            onClick={handleBackdropClick}
            className="relative flex size-full items-center justify-center"
          >
            {loadError ? (
              <div
                role="alert"
                className="flex max-w-sm flex-col items-center gap-2 rounded-panel border border-line-subtle bg-surface-raised px-6 py-5 text-center shadow-overlay"
              >
                <ImageOff className="size-5 text-content-tertiary" aria-hidden="true" />
                <p className="text-ui font-medium text-content-primary">无法加载图片</p>
                <p className="max-w-full truncate text-caption text-content-secondary">
                  {filename}
                </p>
              </div>
            ) : (
              activeItem?.src && (
                <img
                  ref={imgRef}
                  src={activeItem.src}
                  alt={filename}
                  draggable={false}
                  onDoubleClick={handleImageDoubleClick}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  onError={() => setLoadError(true)}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setLoadError(false);
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setDimensions({
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                      });
                    }
                  }}
                  style={
                    renderedWidth && renderedHeight
                      ? {
                          width: `${renderedWidth}px`,
                          height: `${renderedHeight}px`,
                          maxWidth: "none",
                          maxHeight: "none",
                          transform:
                            clampedPan.x !== 0 || clampedPan.y !== 0
                              ? `translate3d(${Math.round(clampedPan.x)}px, ${Math.round(clampedPan.y)}px, 0)`
                              : undefined,
                        }
                      : undefined
                  }
                  className={cn(
                    "block shrink-0 rounded-control shadow-overlay ring-1 ring-on-overlay/15 select-none motion-safe:animate-in fade-in-0 zoom-in-98 duration-disclose ease-disclose",
                    !hasMeasured && "max-h-full max-w-full object-contain",
                    isDragging
                      ? "cursor-grabbing"
                      : canPan
                        ? "cursor-grab"
                        : isFit
                          ? "cursor-zoom-in"
                          : "cursor-zoom-out",
                  )}
                />
              )
            )}
          </div>
        </div>

        <div
          data-slot="lightbox-controls"
          onClick={handleBackdropClick}
          className="z-10 flex shrink-0 items-center justify-center px-4 pt-1.5 pb-4 sm:pb-5"
        >
          <div className="flex items-center gap-0.5 rounded-card border border-line-subtle bg-surface-raised/95 p-1 shadow-floating backdrop-blur-md">
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="缩小"
              title="缩小 (-)"
              disabled={loadError || effectiveScale <= minScale + 0.005}
              onClick={() => stepZoom(-1)}
            >
              <Minus aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={
                canSwitchToActual
                  ? `当前缩放 ${zoomPercent}%，切换到原始大小 100%`
                  : `当前缩放 ${zoomPercent}%，重置为适应窗口`
              }
              title={canSwitchToActual ? "点击查看原始大小 (1)" : "重置为适应窗口 (0)"}
              disabled={loadError}
              onClick={toggleFitOrActual}
              className="min-w-14"
            >
              <span className="font-mono tabular-nums">{zoomPercent}%</span>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="放大"
              title="放大 (+)"
              disabled={loadError || effectiveScale >= LIGHTBOX_MAX_ZOOM - 0.005}
              onClick={() => stepZoom(1)}
            >
              <Plus aria-hidden="true" />
            </Button>
            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-line-subtle" />
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={
                canResetView
                  ? "适应窗口"
                  : canSwitchToActual
                    ? "原始大小"
                    : "已适应窗口"
              }
              title={
                canResetView
                  ? "适应窗口 (0)"
                  : canSwitchToActual
                    ? "原始大小 100% (1)"
                    : "已适应窗口"
              }
              disabled={loadError || (!canResetView && !canSwitchToActual)}
              onClick={toggleFitOrActual}
            >
              {canResetView ? (
                <Minimize2 aria-hidden="true" />
              ) : (
                <Maximize2 aria-hidden="true" />
              )}
            </Button>
          </div>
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
