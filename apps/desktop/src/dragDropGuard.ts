const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

interface TargetNode {
  tagName?: string;
  type?: string;
  disabled?: boolean;
  readOnly?: boolean;
  isContentEditable?: boolean;
  parentElement?: TargetNode | null;
}

export interface DragLikeEvent {
  type: string;
  defaultPrevented: boolean;
  target: EventTarget | null;
  dataTransfer: {
    files?: { length: number } | null;
    types?: Iterable<string> | null;
    items?: Iterable<{ kind?: string }> | null;
    dropEffect?: string;
  } | null;
  preventDefault(): void;
}

function asElement(target: EventTarget | null): TargetNode | null {
  if (!target || typeof target !== "object") return null;
  const node = target as TargetNode;
  if (typeof node.tagName === "string") return node;
  if (node.parentElement && typeof node.parentElement.tagName === "string") {
    return node.parentElement;
  }
  return null;
}

export function hasDraggedFiles(
  dataTransfer: DragLikeEvent["dataTransfer"],
): boolean {
  if (!dataTransfer) return false;
  if ((dataTransfer.files?.length ?? 0) > 0) return true;
  if (dataTransfer.types) {
    for (const type of dataTransfer.types) {
      if (type === "Files") return true;
    }
  }
  if (dataTransfer.items) {
    for (const item of dataTransfer.items) {
      if (item.kind === "file") return true;
    }
  }
  return false;
}

export function isTextDropTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el?.tagName) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA") return !el.disabled && !el.readOnly;
  if (tag === "INPUT") {
    const type = (el.type ?? "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type) && !el.disabled && !el.readOnly;
  }
  return Boolean(el.isContentEditable);
}

/**
 * Prevent unhandled drops (especially external image/video files) from
 * navigating the desktop WebView away from the app, while leaving explicit
 * drop targets (PromptComposer, BlockNote) and native text drops intact.
 */
export function guardWindowDragDrop(event: DragLikeEvent): boolean {
  if (event.defaultPrevented) return false;
  if (!hasDraggedFiles(event.dataTransfer) && isTextDropTarget(event.target)) {
    return false;
  }
  event.preventDefault();
  if (event.type === "dragover" && event.dataTransfer) {
    try {
      event.dataTransfer.dropEffect = "none";
    } catch {
      // Ignore read-only DataTransfer implementations.
    }
  }
  return true;
}

export function installDragDropGuard(
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
) {
  const listener = (event: Event) => {
    guardWindowDragDrop(event as DragEvent);
  };
  target.addEventListener("dragover", listener);
  target.addEventListener("drop", listener);
  return () => {
    target.removeEventListener("dragover", listener);
    target.removeEventListener("drop", listener);
  };
}
